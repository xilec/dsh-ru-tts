/**
 * Model-bundle downloads. The Host fetches release assets, verifies every
 * file, and promotes the verified directory into place atomically; the page
 * only sees progress snapshots.
 * @module dsh-ru-tts/download
 */

import { createHash } from 'node:crypto'
import {
  mkdir, open, readFile, rename, rm, stat, statfs, writeFile,
} from 'node:fs/promises'
import { dirname, isAbsolute, join, posix, resolve } from 'node:path'
import {
  BUNDLE_MANIFEST_NAME, DEFAULT_BUNDLE_URL,
} from './settings.ts'
import type { BundleSnapshot } from './settings.ts'

/** Stable failure codes of the downloader. */
export type BundleErrorCode =
  | 'bundle-source-invalid'
  | 'bundle-manifest-invalid'
  | 'bundle-component-mismatch'
  | 'bundle-variant-invalid'
  | 'bundle-download-failed'
  | 'bundle-integrity-failed'
  | 'bundle-disk-space'
  | 'bundle-busy'

/** Failure carrying a stable code. */
export class BundleError extends Error {
  constructor(readonly code: BundleErrorCode, message: string, readonly cause?: unknown) {
    super(message)
    this.name = 'BundleError'
  }
}

/** One verified file entry of a bundle manifest. */
export interface ManifestFile {
  path: string
  asset: string
  size: number
  sha256: string
}

/** Parsed manifest. */
export interface BundleManifest {
  formatVersion: number
  bundleVersion: string | null
  voices: string[]
  files: ManifestFile[]
}

/** Downloader options. */
export interface DownloadOptions {
  destination: string
  source: string
  log?: ((message: string) => void) | undefined
}

/** Resolve and validate a release base URL. */
export function resolveSource(configured: string): URL {
  const raw = configured.trim() || DEFAULT_BUNDLE_URL
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BundleError('bundle-source-invalid', `invalid bundle source: ${raw}`)
  }
  if (url.protocol === 'http:') {
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    if (!['localhost', '127.0.0.1', '::1', '0:0:0:0:0:0:0:1'].includes(host)) {
      throw new BundleError('bundle-source-invalid', 'plain HTTP is only allowed for loopback hosts')
    }
  } else if (url.protocol !== 'https:') {
    throw new BundleError('bundle-source-invalid', `unsupported bundle source protocol: ${url.protocol}`)
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return url
}

/**
 * Parse a release manifest, rejecting every unsafe entry before a file is
 * requested. A foreign component names the correct release tag in its message.
 */
export function parseManifest(text: string): BundleManifest {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new BundleError('bundle-manifest-invalid', 'the manifest is not valid JSON', error)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new BundleError('bundle-manifest-invalid', 'the manifest is not an object')
  }
  const record = value as Record<string, unknown>
  if (record.component !== undefined || record.variants !== undefined) {
    throw new BundleError(
      'bundle-component-mismatch',
      'this is not a TeraTTSv2 bundle; use the teratts-models-v1 release tag',
    )
  }
  if (record.format_version !== 1) {
    throw new BundleError('bundle-manifest-invalid', 'unsupported manifest format_version')
  }
  const version = record.bundle_version
  if (version !== undefined && !(
    (typeof version === 'number' && Number.isInteger(version) && version > 0)
    || (typeof version === 'string' && version.trim() !== '')
  )) {
    throw new BundleError('bundle-manifest-invalid', 'invalid bundle_version')
  }
  if (!Array.isArray(record.files)) {
    throw new BundleError('bundle-manifest-invalid', 'the manifest has no files list')
  }
  const seen = new Set<string>()
  const files = record.files.map((item): ManifestFile => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new BundleError('bundle-manifest-invalid', 'invalid file entry')
    }
    const entry = item as Record<string, unknown>
    const path = typeof entry.path === 'string' ? entry.path.trim() : ''
    const asset = typeof entry.asset === 'string' ? entry.asset.trim() : ''
    const size = typeof entry.size === 'number' ? entry.size : NaN
    const sha256 = typeof entry.sha256 === 'string' ? entry.sha256.toLowerCase() : ''
    if (path === '' || isAbsolute(path) || path.includes('\\') || path.split('/').includes('..')) {
      throw new BundleError('bundle-manifest-invalid', `unsafe file path: ${path}`)
    }
    if (posix.normalize(path) !== path) {
      throw new BundleError('bundle-manifest-invalid', `non-canonical file path: ${path}`)
    }
    if (seen.has(path)) {
      throw new BundleError('bundle-manifest-invalid', `duplicate file path: ${path}`)
    }
    if (asset === '' || asset.includes('/')) {
      throw new BundleError('bundle-manifest-invalid', `invalid asset name: ${asset}`)
    }
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new BundleError('bundle-manifest-invalid', `invalid file size: ${path}`)
    }
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new BundleError('bundle-manifest-invalid', `invalid sha256: ${path}`)
    }
    seen.add(path)
    return { path, asset, size, sha256 }
  })
  const voices = Array.isArray(record.voices)
    ? record.voices.flatMap(item => typeof item === 'string' ? [item] : [])
    : []
  return {
    formatVersion: 1,
    bundleVersion: version === undefined ? null : String(version),
    voices,
    files,
  }
}

/** One file's plan. */
interface FilePlan {
  entry: ManifestFile
  action: 'skip' | 'reuse' | 'fetch'
}

/** Decide which files need transfer; valid files are never deleted. */
export async function planFiles(
  manifest: BundleManifest,
  destination: string,
  staging: string,
): Promise<FilePlan[]> {
  return await Promise.all(manifest.files.map(async (entry) => {
    const target = join(destination, entry.path)
    const staged = join(staging, entry.path)
    if (await matches(target, entry)) return { entry, action: 'skip' as const }
    if (await matches(staged, entry)) return { entry, action: 'reuse' as const }
    return { entry, action: 'fetch' as const }
  }))
}

async function matches(path: string, entry: ManifestFile): Promise<boolean> {
  try {
    const info = await stat(path)
    if (info.size !== entry.size) return false
    const bytes = await readFile(path)
    return createHash('sha256').update(bytes).digest('hex') === entry.sha256
  } catch {
    return false
  }
}

/** Verify and promote one staged file into the destination. */
async function promote(path: string, staging: string, destination: string): Promise<void> {
  const target = join(destination, path)
  await mkdir(dirname(target), { recursive: true })
  await rename(join(staging, path), target)
}

/**
 * Fetch one file into staging, resuming a `.part` when the server honors the
 * range request, and verify its size and checksum.
 */
async function fetchFile(
  base: URL,
  entry: ManifestFile,
  staging: string,
  signal: AbortSignal,
): Promise<void> {
  const target = join(staging, entry.path)
  await mkdir(dirname(target), { recursive: true })
  const part = `${target}.part`
  let offset = 0
  try {
    offset = (await stat(part)).size
  } catch {}
  const url = new URL(entry.asset, base)
  const headers: Record<string, string> = offset > 0 ? { range: `bytes=${offset}-` } : {}
  const response = await fetch(url, { headers, signal })
  if (!response.ok && response.status !== 206) {
    throw new BundleError('bundle-download-failed', `download failed for ${entry.asset} (HTTP ${response.status})`)
  }
  const append = offset > 0 && response.status === 206
  const handle = await open(part, append ? 'a' : 'w')
  const hash = createHash('sha256')
  try {
    if (append) {
      const previous = await open(part, 'r')
      const buffer = Buffer.alloc(64 * 1024)
      while (true) {
        const result = await previous.read(buffer)
        if (result.bytesRead === 0) break
        hash.update(buffer.subarray(0, result.bytesRead))
      }
      await previous.close()
    }
    if (response.body === null) throw new BundleError('bundle-download-failed', 'empty download body')
    for await (const chunk of response.body) {
      const bytes = Buffer.from(chunk)
      hash.update(bytes)
      await handle.write(bytes)
    }
  } finally {
    await handle.close()
  }
  const info = await stat(part)
  if (info.size !== entry.size || hash.digest('hex') !== entry.sha256) {
    await rm(part, { force: true })
    throw new BundleError('bundle-integrity-failed', `verification failed for ${entry.path}`)
  }
  await rename(part, target)
}

/** Read the installed manifest when present. */
export async function installedBundle(destination: string): Promise<BundleSnapshot['installed']> {
  const result: BundleSnapshot['installed'] = {
    present: false, valid: false, path: destination, bundleVersion: null, voices: [],
  }
  try {
    const info = await stat(join(destination, BUNDLE_MANIFEST_NAME))
    result.present = info.isFile()
  } catch {
    return result
  }
  if (!result.present) return result
  try {
    const manifest = parseManifest(await readFile(join(destination, BUNDLE_MANIFEST_NAME), 'utf8'))
    result.valid = manifest.files.length > 0
    result.bundleVersion = manifest.bundleVersion
    result.voices = manifest.voices
  } catch {
    result.valid = false
  }
  return result
}

/** One download task, owned by the bundle manager. */
export class BundleManager {
  private controller: AbortController | null = null
  private state: BundleSnapshot['state'] = 'idle'
  private phase: BundleSnapshot['phase']
  private progress: { index: number; name: string; done: number; total: number; rate: number } | null = null
  private failure: { code: string; message: string } | null = null
  private task: Promise<void> | null = null

  constructor(
    private readonly destination: string,
    private readonly source: string,
    private readonly log: (message: string) => void = () => undefined,
  ) {}

  /** Snapshot for `GET /api/ru-tts/bundle`. */
  async snapshot(): Promise<BundleSnapshot> {
    const installed = await installedBundle(this.destination)
    const view: BundleSnapshot = { state: this.state, installed }
    if (this.state === 'running') {
      view.phase = this.phase
      view.component = 'teratts'
      if (this.progress !== null) {
        view.fileIndex = this.progress.index
        view.fileName = this.progress.name
        view.bytesDone = this.progress.done
        view.bytesTotal = this.progress.total
        view.bytesPerSecond = this.progress.rate
      }
    }
    if (this.failure !== null) {
      view.code = this.failure.code
      view.detail = this.failure.message
    }
    return view
  }

  /** Start a download; throws `bundle-busy` when one is live. */
  start(): void {
    if (this.task !== null && this.state === 'running') {
      throw new BundleError('bundle-busy', 'a bundle download is already running')
    }
    this.failure = null
    this.state = 'running'
    this.controller = new AbortController()
    this.task = this.run(this.controller.signal)
      .then(() => { this.state = 'idle' })
      .catch((error: unknown) => {
        this.state = 'failed'
        if (error instanceof BundleError) {
          this.failure = { code: error.code, message: error.message }
        } else {
          this.failure = {
            code: 'bundle-download-failed',
            message: error instanceof Error ? error.message : String(error),
          }
        }
        this.log(`bundle download failed: ${this.failure.code}: ${this.failure.message}`)
      })
      .finally(() => {
        this.controller = null
        this.task = null
      })
  }

  /** Abort the live download. */
  cancel(): boolean {
    if (this.controller === null) return false
    this.controller.abort()
    this.log('bundle download cancelled')
    return true
  }

  private async run(signal: AbortSignal): Promise<void> {
    const destination = resolve(this.destination)
    const staging = `${destination}.partial`
    this.log(`bundle download started: ${this.source} → ${destination}`)
    try {
      const base = resolveSource(this.source)
      this.phase = 'manifest'
      const url = new URL(BUNDLE_MANIFEST_NAME, base)
      const response = await fetch(url, { signal, cache: 'no-store' })
      if (!response.ok) {
        throw new BundleError('bundle-download-failed', `manifest request failed (HTTP ${response.status})`)
      }
      const manifest = parseManifest(await response.text())
      const plan = await planFiles(manifest, destination, staging)
      const planned = plan.filter(item => item.action !== 'skip')
      const total = planned.reduce((sum, item) => sum + item.entry.size, 0)
      try {
        const info = await statfs(destination)
        if (info.bavail * info.bsize < total) {
          throw new BundleError('bundle-disk-space', 'not enough disk space for the bundle')
        }
      } catch (error) {
        if (error instanceof BundleError) throw error
      }
      await mkdir(staging, { recursive: true })
      this.phase = 'download'
      const started = Date.now()
      let done = 0
      for (const [index, item] of planned.entries()) {
        this.progress = {
          index, name: item.entry.path, done, total, rate: 0,
        }
        if (item.action === 'reuse') {
          done += item.entry.size
          continue
        }
        await fetchFile(base, item.entry, staging, signal)
        done += item.entry.size
        this.progress.rate = Math.round(done / Math.max((Date.now() - started) / 1000, 0.001))
      }
      this.phase = 'verify'
      for (const item of manifest.files) {
        const staged = join(staging, item.path)
        const info = await stat(staged)
        if (info.size !== item.size) {
          throw new BundleError('bundle-integrity-failed', `size mismatch for ${item.path}`)
        }
      }
      this.phase = 'install'
      for (const item of plan) {
        if (item.action === 'skip') continue
        await promote(item.entry.path, staging, destination)
      }
      await writeFile(join(destination, BUNDLE_MANIFEST_NAME), JSON.stringify(manifest), 'utf8')
      await rm(staging, { recursive: true, force: true })
      this.progress = null
      this.log(`bundle download finished: ${manifest.bundleVersion ?? 'unknown'}`)
    } catch (error) {
      if (error instanceof BundleError && error.code === 'bundle-download-failed' && signal.aborted) {
        this.log('bundle download cancelled')
      }
      throw error
    }
  }
}

let manager: BundleManager | null = null
let managerKey = ''

/** Get the process-wide manager for a destination/source pair. */
export function getBundleManager(destination: string, source: string, log?: (message: string) => void): BundleManager {
  const key = `${destination}\u0000${source}`
  if (manager === null || key !== managerKey) {
    manager?.cancel()
    manager = new BundleManager(destination, source, log)
    managerKey = key
  }
  return manager
}
