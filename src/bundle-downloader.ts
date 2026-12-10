/**
 * The downloader as a Host service: one task at a time, with phases, progress
 * counters and a status snapshot the routes serve.
 *
 * Two components can be installed from here, one at a time: the TeraTTSv2
 * bundle the engine needs, and the optional RUAccent component that upgrades
 * its dictionary accentuation to a neural one. The module owns sequencing only —
 * parsing, planning, transfer and promotion live in
 * {@link module:dsh-ru-tts/download} and {@link module:dsh-ru-tts/accent} — so
 * the state machine stays small enough to reason about and the pieces stay
 * testable in isolation.
 * @module dsh-ru-tts/bundle-downloader
 */

import { join } from 'node:path'
import {
  ACCENT_VARIANTS, DEFAULT_ACCENT_VARIANT, DownloadError, defaultBundleUrl, fetchManifest,
  fetchManifestDocument, freeBytes, installedBundle, isAbort, planDownload, promoteBundle,
  resolveSource, STAGING_SUFFIX, transferFile,
} from './download.ts'
import type {
  AccentVariant, BundleComponent, BundleManifest, BundleSnapshot, DownloadErrorCode, DownloadPhase,
  DownloadPlan, InstalledBundle,
} from './download.ts'
import {
  accentPaths, accentRoot, installedAccent, parseAccentManifest, promoteAccent, resolveAccentSource,
  selectAccentVariant,
} from './accent.ts'
import { ENGINE_RELEASES, bundleBelongsToEngine } from './settings.ts'
import type { TtsEngine } from './settings.ts'

/** Room the promotion needs beyond the transfer itself, in bytes. */
const PROMOTION_MARGIN = 64 * 1024 * 1024

/**
 * Hide a bundle installed for the other engine from the card and the no-op
 * check, so it is never reported as the selected engine's installation.
 * @param installed - probe of the configured destination.
 * @param engine - selected engine.
 * @returns the probe, or an invalid one when the manifest names another engine.
 */
function compatibleBundle(installed: InstalledBundle, engine: TtsEngine): InstalledBundle {
  if (!installed.valid || bundleBelongsToEngine(engine, installed.modelId)) return installed
  return {
    present: installed.present,
    valid: false,
    path: installed.path,
    modelId: installed.modelId,
  }
}

/** How the downloader learns its inputs on every call. */
export interface BundleDownloaderOptions {
  /** Destination directory, resolved from the live settings. */
  destination: () => string
  /** Diagnostic sink; failures of the log itself must not reach the caller. */
  log?: ((message: string) => void) | undefined
  /** Selected engine, resolved from the live settings. */
  engine: () => TtsEngine
  /** Configured bundle source URL, resolved from the live settings. */
  source: () => string
  /** Configured accent source URL, resolved from the live settings. */
  accentSource: () => string
  /** Configured accent variant, resolved from the live settings. */
  accentVariant: () => string
  /**
   * Called after a component was installed, so the Host can drop a warmed
   * engine that still holds the previous bundle or accent variant.
   */
  onInstalled?: ((component: BundleComponent) => void) | undefined
}

/** Which component a start request installs. */
export interface StartBundleOptions {
  /** Component to install; defaults to the TeraTTSv2 bundle. */
  component?: BundleComponent
  /** Accent variant id; blank uses the configured variant. */
  variant?: string
}

/** One prepared download: everything the transfer phase needs. */
interface DownloadJob {
  /** Component being installed. */
  component: BundleComponent
  /** Accent variant, for accent jobs. */
  variant?: string
  /** Release base the files come from. */
  base: URL
  /** Directory the transfer is planned against (its `.partial` is the staging one). */
  destination: string
  /** Planned work. */
  plan: DownloadPlan
  /** TeraTTSv2 manifest, for the promotion step. */
  manifest?: BundleManifest
  /** Raw TeraTTSv2 manifest bytes, installed last. */
  manifestBytes?: Uint8Array
  /** Promotion step; defaults to the TeraTTSv2 promotion. */
  finish: () => Promise<void>
}

/** One download task, from the manifest fetch to the installed component. */
export class BundleDownloader {
  #state: 'idle' | 'running' | 'failed' = 'idle'
  #phase: DownloadPhase | undefined
  #component: BundleComponent | undefined
  #variant: string | undefined
  #controller: AbortController | null = null
  #task: Promise<void> | null = null
  #fileIndex = 0
  #fileCount = 0
  #currentFile: string | undefined
  #bytesDone = 0
  #bytesTotal = 0
  #bytesPerSecond = 0
  #error: { code: DownloadErrorCode; message: string } | undefined

  /**
   * @param options - callbacks resolving the live destination, sources and
   *   accent variant.
   */
  constructor(private readonly options: BundleDownloaderOptions) {}

  /**
   * Snapshot for the status route.
   * @returns the current state plus the installed-component probes.
   */
  async status(): Promise<BundleSnapshot> {
    const destination = this.options.destination()
    const installed = compatibleBundle(
      await installedBundle(destination), this.options.engine(),
    )
    const accent = await installedAccent(accentRoot(destination))
    const snapshot: BundleSnapshot = { state: this.#state, installed, accent }
    if (this.#component !== undefined) snapshot.component = this.#component
    if (this.#variant !== undefined) snapshot.variant = this.#variant
    if (this.#state === 'running') {
      snapshot.phase = this.#phase
      snapshot.fileIndex = this.#fileIndex
      snapshot.fileCount = this.#fileCount
      snapshot.bytesDone = this.#bytesDone
      snapshot.bytesTotal = this.#bytesTotal
      snapshot.bytesPerSecond = Math.round(this.#bytesPerSecond)
      if (this.#currentFile !== undefined) snapshot.currentFile = this.#currentFile
    }
    if (this.#error !== undefined) snapshot.error = this.#error
    return snapshot
  }

  /**
   * Start a download.
   *
   * The manifest fetch, the plan and the disk-space check run before the task
   * becomes visible, so a bad source, a bad manifest or a full disk is an
   * answer to this request instead of a later status failure. Only the transfer
   * and the promotion run in the background.
   * @param options - component and, for the accent component, the variant.
   * @returns the started snapshot.
   * @throws DownloadError `bundle-source-invalid`, `bundle-component-mismatch`,
   *   `bundle-manifest-invalid`, `bundle-variant-invalid`,
   *   `bundle-disk-space` or `bundle-busy`.
   */
  async start(options: StartBundleOptions = {}): Promise<BundleSnapshot> {
    if (this.#state === 'running') {
      throw new DownloadError('bundle-busy', 'a bundle download is already running')
    }
    const engine = this.options.engine()
    const component = options.component ?? engine
    if (component === 'accent' && engine !== 'teratts') {
      throw new DownloadError(
        'bundle-component-mismatch',
        `the neural accentuation belongs to TeraTTSv2; point the source at the ${ENGINE_RELEASES.teratts} tag`,
      )
    }
    if (component !== 'accent' && component !== engine) {
      throw new DownloadError(
        'bundle-component-mismatch',
        `the selected engine is ${engine}; point the source at the ${ENGINE_RELEASES[engine]} tag`,
      )
    }
    const requestedVariant = (options.variant ?? this.options.accentVariant()).trim()
    if (component === 'accent' && requestedVariant !== ''
      && !(ACCENT_VARIANTS as readonly string[]).includes(requestedVariant)) {
      throw new DownloadError(
        'bundle-variant-invalid',
        `unsupported accent variant "${requestedVariant}" (expected ${ACCENT_VARIANTS.join(' or ')})`,
      )
    }
    const destination = this.options.destination()
    const found = await installedBundle(destination)
    if (found.valid && !bundleBelongsToEngine(engine, found.modelId)) {
      throw new DownloadError(
        'bundle-component-mismatch',
        `the bundle at ${destination} belongs to another engine; clear the bundle path or select the matching engine`,
      )
    }
    const installed = compatibleBundle(found, engine)
    const accent = await installedAccent(accentRoot(destination))
    const requestedAccent = requestedVariant === '' ? DEFAULT_ACCENT_VARIANT : requestedVariant
    const done = component === 'accent'
      ? accent.valid && accent.variant === requestedAccent
      : installed.valid
    if (done) {
      // Asking for the configuration that is already on disk is a no-op: a
      // promotion here would rewrite the installation for nothing.
      this.#state = 'idle'
      this.#error = undefined
      this.options.log?.(`${component} is already installed`)
      return { state: 'idle', installed, accent, alreadyInstalled: true }
    }
    const controller = new AbortController()
    const job = component === 'accent'
      ? await this.#prepareAccent(destination, requestedVariant, controller.signal)
      : await this.#prepareBundle(destination, component, controller.signal)
    this.#state = 'running'
    this.#component = job.component
    this.#variant = job.variant
    this.#phase = job.plan.fetch.length === 0 ? 'install' : 'download'
    this.#fileIndex = 0
    this.#fileCount = job.plan.fetch.length
    this.#currentFile = undefined
    this.#bytesDone = 0
    this.#bytesTotal = job.plan.bytesToFetch
    this.#bytesPerSecond = 0
    this.#error = undefined
    this.options.log?.(`started download: ${job.component}${job.variant === undefined ? '' : ` (${job.variant})`}`)
    this.#controller = controller
    this.#task = this.#execute(job, controller.signal)
      .catch((error: unknown) => {
        if (isAbort(error)) {
          this.#state = 'idle'
          this.#phase = undefined
          this.#component = undefined
          this.#variant = undefined
          this.#currentFile = undefined
          return
        }
        const failure = error instanceof DownloadError
          ? { code: error.code, message: error.message }
          : { code: 'bundle-download-failed' as const, message: error instanceof Error ? error.message : String(error) }
        this.options.log?.(`failed: ${failure.code}: ${failure.message}`)
        this.#state = 'failed'
        this.#phase = undefined
        this.#error = failure
      })
      .finally(() => {
        this.#controller = null
        this.#task = null
      })
    return this.status()
  }

  /**
   * Abort the running task; the staging directory stays for the next attempt.
   * @throws DownloadError `bundle-busy` when no task is running.
   */
  async cancel(): Promise<void> {
    const controller = this.#controller
    if (this.#state !== 'running' || controller === null) {
      throw new DownloadError('bundle-busy', 'no bundle download is running')
    }
    this.options.log?.(`cancelled ${this.#component ?? 'download'}`)
    controller.abort()
    await this.#task?.catch(() => undefined)
  }

  /**
   * Fetch the selected engine's manifest and plan its transfer.
   * @param destination - bundle directory the engine reads.
   * @param component - bundle component the selected engine owns.
   * @param signal - cancels the manifest request.
   * @returns the prepared job.
   */
  async #prepareBundle(
    destination: string,
    component: 'teratts' | 'gigaedge',
    signal: AbortSignal,
  ): Promise<DownloadJob> {
    const engine = this.options.engine()
    const resolved = resolveSource(this.options.source(), defaultBundleUrl(engine))
    const fetched = await fetchManifest(resolved, signal, ENGINE_RELEASES[engine])
    const staging = `${destination}${STAGING_SUFFIX}`
    const plan = await planDownload(fetched.manifest, { destination, staging })
    await this.#checkSpace(destination, plan.bytesToFetch)
    return {
      component,
      base: resolved.base,
      destination,
      plan,
      manifest: fetched.manifest,
      manifestBytes: fetched.bytes,
      finish: () => promoteBundle({
        manifest: fetched.manifest,
        manifestBytes: fetched.bytes,
        staging,
        destination,
      }),
    }
  }

  /**
   * Fetch the accent manifest and pick the variant to install.
   * @param bundleDestination - TeraTTSv2 bundle directory from the settings.
   * @param requestedVariant - configured or explicitly requested variant id.
   * @param signal - cancels the manifest request.
   * @returns the prepared job.
   */
  async #prepareAccent(bundleDestination: string, requestedVariant: string, signal: AbortSignal): Promise<DownloadJob> {
    const resolved = resolveAccentSource(this.options.accentSource())
    const document = await fetchManifestDocument(resolved, signal)
    const manifest = parseAccentManifest(document.raw)
    const variant = selectAccentVariant(manifest, requestedVariant)
    const paths = accentPaths(bundleDestination, variant.id as AccentVariant)
    const plan = await planDownload(variant, { destination: paths.destination, staging: paths.staging })
    await this.#checkSpace(paths.root, plan.bytesToFetch)
    return {
      component: 'accent',
      variant: variant.id,
      base: resolved.base,
      destination: paths.destination,
      plan,
      finish: () => promoteAccent({
        root: paths.root,
        variant: variant.id as AccentVariant,
        staging: paths.staging,
      }),
    }
  }

  /**
   * Refuse a transfer the destination filesystem cannot hold.
   * @param destination - directory the promotion writes to.
   * @param bytes - bytes the transfer will move.
   * @throws DownloadError `bundle-disk-space` when the filesystem is too full.
   */
  async #checkSpace(destination: string, bytes: number): Promise<void> {
    const free = await freeBytes(destination)
    if (free !== undefined && free < bytes + PROMOTION_MARGIN) {
      throw new DownloadError(
        'bundle-disk-space',
        `needs ${bytes + PROMOTION_MARGIN} bytes on ${destination}, ${free} available`,
      )
    }
  }

  /**
   * Transfer the planned files and install the component.
   * @param job - prepared work.
   * @param signal - aborts the task.
   */
  async #execute(job: DownloadJob, signal: AbortSignal): Promise<void> {
    const staging = `${job.destination}${STAGING_SUFFIX}`
    const started = Date.now()
    for (const [index, entry] of job.plan.fetch.entries()) {
      this.#phase = 'download'
      this.#fileIndex = index + 1
      this.#currentFile = entry.file.path
      await transferFile({
        url: new URL(entry.file.asset, job.base),
        destination: join(staging, entry.file.path),
        size: entry.file.size,
        sha256: entry.file.sha256,
        offset: entry.offset,
        signal,
        onProgress: ({ delta }) => {
          this.#bytesDone += delta
          const elapsed = (Date.now() - started) / 1000
          if (elapsed > 0) this.#bytesPerSecond = this.#bytesDone / elapsed
        },
      })
    }
    this.#phase = 'install'
    await job.finish()
    this.options.onInstalled?.(job.component)
    this.options.log?.(`finished download: ${job.component}${job.variant === undefined ? '' : ` (${job.variant})`}`)
    this.#state = 'idle'
    this.#phase = undefined
    this.#component = undefined
    this.#variant = undefined
    this.#currentFile = undefined
  }
}
