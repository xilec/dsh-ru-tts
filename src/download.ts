/**
 * Model-bundle acquisition: turn a release manifest into a verified bundle
 * directory without ever exposing a half-written bundle to the engine.
 *
 * The module is layered so the pure decisions can be tested without a network:
 * {@link parseManifest} validates a manifest, {@link planDownload} decides what
 * to skip, reuse and fetch, {@link transferFile} moves one file with a running
 * checksum, and {@link BundleDownloader} sequences the phases and reports
 * progress for the status route.
 * @module dsh-ru-tts/download
 */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, join, normalize, sep } from 'node:path'

import { ENGINE_RELEASES } from './settings.ts'
import type { TtsEngine } from './settings.ts'

/** Manifest file name, both at the release root and inside a bundle. */
export const MANIFEST_NAME = 'manifest.json'

/** Manifest `format_version` this downloader accepts (RuVox `teratts`). */
export const MANIFEST_FORMAT_VERSION = 1

/**
 * Default source of the TeraTTSv2 model release.
 *
 * A tag, not `latest`: the repository publishes several components, and
 * `latest` points at whichever release was published last (the accent
 * component today), so following it would hand this parser a foreign manifest.
 */
export const DEFAULT_BUNDLE_URL = `https://github.com/xilec/RuVox/releases/download/${ENGINE_RELEASES.teratts}`

/** Default source of the GigaEdge model release. */
export const DEFAULT_GIGAEDGE_BUNDLE_URL = `https://github.com/xilec/RuVox/releases/download/${ENGINE_RELEASES.gigaedge}`

/**
 * Default bundle source of one engine.
 * @param engine - selected engine.
 * @returns the release base the downloader fetches when the setting is blank.
 */
export function defaultBundleUrl(engine: TtsEngine): string {
  return engine === 'gigaedge' ? DEFAULT_GIGAEDGE_BUNDLE_URL : DEFAULT_BUNDLE_URL
}

/** Default source of the optional neural accentuation component. */
export const DEFAULT_ACCENT_URL = 'https://github.com/xilec/RuVox/releases/download/ruaccent-nn-v1'

/** Component id the accent manifest records. */
export const ACCENT_COMPONENT = 'ruaccent-nn'

/** Directory the accent component occupies next to the TeraTTS bundle. */
export const ACCENT_DIR = 'ruaccent-nn'

/** Variants the accent component publishes, recommended first. */
export const ACCENT_VARIANTS = ['int8', 'fp32'] as const

/** Accent variant id. */
export type AccentVariant = (typeof ACCENT_VARIANTS)[number]

/** Variant downloaded unless the settings ask for the other one. */
export const DEFAULT_ACCENT_VARIANT: AccentVariant = 'int8'

/** File the engine probes before it loads an accent variant. */
export const ACCENT_READY_FILE = 'nn_omograph/tokenizer.json'

/** Record naming the installed accent variant, read by the engine. */
export const INSTALLED_RECORD = 'installed.json'

/** Suffix of the staging directory next to the destination. */
export const STAGING_SUFFIX = '.partial'

/** Largest manifest the downloader will read, in bytes. */
const MANIFEST_MAX_BYTES = 1 << 20

/** Stable failure codes of the download routes. */
export type DownloadErrorCode =
  | 'bundle-source-invalid'
  | 'bundle-manifest-invalid'
  | 'bundle-download-failed'
  | 'bundle-integrity-failed'
  | 'bundle-disk-space'
  | 'bundle-busy'
  | 'bundle-component-mismatch'
  | 'bundle-variant-invalid'

/** A bundle-acquisition failure with a code the browser can map. */
export class DownloadError extends Error {
  /**
   * @param code - stable failure code.
   * @param message - human-readable detail; never contains secrets.
   * @param cause - underlying failure, when one raised this error.
   */
  constructor(
    readonly code: DownloadErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'DownloadError'
  }
}

/** One file of a bundle, as the manifest lists it. */
export interface ManifestFile {
  /** Bundle-relative location, always with forward slashes. */
  path: string
  /** Flat release asset name carrying this file. */
  asset: string
  /** Exact byte length. */
  size: number
  /** Lower-case hex sha256 of the bytes. */
  sha256: string
}

/** Voice advertised by the bundle manifest. */
export interface ManifestVoice {
  /** Voice id, as `--voice` accepts it. */
  id: string
  /** Language tag the export recorded. */
  language?: string
}

/** Parsed and validated bundle manifest. */
export interface BundleManifest {
  /** Manifest format version, equal to {@link MANIFEST_FORMAT_VERSION}. */
  formatVersion: number
  /** Bundle version recorded by the exporter. */
  bundleVersion: string
  /** Model identity recorded by the exporter. */
  modelId: string
  /** Voices the bundle offers. */
  voices: ManifestVoice[]
  /** Files that make up the bundle. */
  files: ManifestFile[]
}

/** Where the downloader takes a bundle from. */
export interface BundleSource {
  /** Base URL of the release assets, without a trailing slash. */
  base: URL
}

/** Inputs of one planning pass. */
export interface PlanOptions {
  /** Destination directory, as the engine will read it. */
  destination: string
  /** Staging directory for this run. */
  staging: string
}

/** One file that must be transferred. */
export interface PlanFetch {
  /** File to fetch. */
  file: ManifestFile
  /** Byte offset to resume from, or zero for a fresh transfer. */
  offset: number
}

/** Work the planner derived from the manifest and the disk state. */
export interface DownloadPlan {
  /** Files already valid in the destination; nothing to do. */
  skip: ManifestFile[]
  /** Files already valid in the staging directory; only promotion is needed. */
  reuse: ManifestFile[]
  /** Files to transfer, with their resume offsets. */
  fetch: PlanFetch[]
  /** Total bytes the transfer phase will request. */
  bytesToFetch: number
}

/** Progress counters reported while a file streams. */
export interface TransferProgress {
  /** Bytes appended to the file that is currently streaming. */
  delta: number
}

/** One transfer request. */
export interface TransferOptions {
  /** Absolute URL of the asset. */
  url: URL
  /** Final staged path of the file. */
  destination: string
  /** Expected byte length. */
  size: number
  /** Expected lower-case hex sha256. */
  sha256: string
  /** Byte offset to resume from. */
  offset: number
  /** Cancels the request; the partial file stays on disk. */
  signal?: AbortSignal | undefined
  /** Called after every chunk is written. */
  onProgress?: (progress: TransferProgress) => void
}

/** Phase the downloader is in. */
export type DownloadPhase = 'manifest' | 'download' | 'verify' | 'install'

/** Result of one installed-bundle probe. */
export interface InstalledBundle {
  /** Whether a manifest is readable at the destination. */
  present: boolean
  /** Whether the manifest parsed into the accepted format. */
  valid: boolean
  /** Destination the probe read. */
  path: string
  /** Bundle version from the manifest, when readable. */
  bundleVersion?: string
  /** Model identity from the manifest, when readable. */
  modelId?: string
  /** Voice ids from the manifest, when readable. */
  voices?: string[]
}

/** Component one download task installs. */
export type BundleComponent = 'teratts' | 'gigaedge' | 'accent'

/** Result of one installed-accent probe. */
export interface AccentInstalled {
  /** Whether the component directory exists at all. */
  present: boolean
  /** Whether a complete variant the engine can load is on disk. */
  valid: boolean
  /** Component directory the probe read. */
  path: string
  /** Installed variant id, when a complete variant was found. */
  variant?: AccentVariant
}

/** Snapshot the status route serves. */
export interface BundleSnapshot {
  /** Lifecycle position: no task, a live task, or the last failure. */
  state: 'idle' | 'running' | 'failed'
  /** Component the live task (or the last failure) belongs to. */
  component?: BundleComponent
  /** Accent variant the task installs, for accent tasks. */
  variant?: string
  /** Current phase, while a task is live. */
  phase?: DownloadPhase
  /** One-based index of the file being handled. */
  fileIndex?: number
  /** Number of files in the plan's transfer set. */
  fileCount?: number
  /** Bundle-relative path of the file being handled. */
  currentFile?: string
  /** Bytes transferred so far in the transfer phase. */
  bytesDone?: number
  /** Bytes the transfer phase will move in total. */
  bytesTotal?: number
  /** Recent throughput estimate, in bytes per second. */
  bytesPerSecond?: number
  /** State of the bundle already on disk. */
  installed: InstalledBundle
  /** State of the optional accent component already on disk. */
  accent: AccentInstalled
  /** Last failure, cleared when a new task starts. */
  error?: { code: DownloadErrorCode; message: string }
  /** Set when the requested component configuration is already installed. */
  alreadyInstalled?: boolean
}

/**
 * Resolve the bundle source URL.
 *
 * A blank value falls back to {@link DEFAULT_BUNDLE_URL}. Only `https:` is
 * accepted, plus `http:` for loopback hosts so a local fixture can stand in for
 * the release. Credentials, query strings and fragments are refused, because a
 * downloader that silently drops them would hide a configuration mistake.
 * @param configured - value of the source setting.
 * @param fallback - built-in default the blank value inherits.
 * @returns the normalized source with a trailing slash.
 */
export function resolveSource(configured: string, fallback: string = DEFAULT_BUNDLE_URL): BundleSource {
  const trimmed = configured.trim()
  const raw = trimmed === '' ? fallback : trimmed
  let url: URL
  try {
    url = new URL(raw)
  } catch (error) {
    throw new DownloadError('bundle-source-invalid', `bundleUrl is not a URL: ${raw}`, error)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new DownloadError('bundle-source-invalid', 'bundleUrl must use https (http is allowed on loopback only).')
  }
  if (url.protocol === 'http:' && !isLoopback(url.hostname)) {
    throw new DownloadError('bundle-source-invalid', `plain http is refused for non-loopback host ${url.hostname}`)
  }
  if (url.username !== '' || url.password !== '') {
    throw new DownloadError('bundle-source-invalid', 'bundleUrl must not carry credentials')
  }
  if (url.search !== '' || url.hash !== '') {
    throw new DownloadError('bundle-source-invalid', 'bundleUrl must not carry a query or fragment')
  }
  const base = url.href.endsWith('/') ? url.href : `${url.href}/`
  return { base: new URL(base) }
}

/**
 * Whether a host names this machine.
 * @param hostname - `URL.hostname`, without brackets for IPv6.
 * @returns true for loopback aliases and addresses.
 */
function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1'
}

/**
 * Validate and normalize a manifest payload.
 * @param raw - parsed JSON of `manifest.json`.
 * @param expectedTag - release tag the caller expected, named in the mismatch message.
 * @returns the manifest with normalized fields.
 * @throws DownloadError when the format version or a file entry is invalid.
 */
export function parseManifest(input: unknown, expectedTag: string = ENGINE_RELEASES.teratts): BundleManifest {
  let raw = input
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch (error) {
      throw new DownloadError('bundle-manifest-invalid', 'manifest is not valid JSON', error)
    }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new DownloadError('bundle-manifest-invalid', 'manifest is not a JSON object')
  }
  const record = raw as Record<string, unknown>
  // The repository publishes more than one component; a manifest that names a
  // component or lists variants is not this bundle, and the caller needs a
  // hint about the tag instead of "manifest invalid".
  if (record.component !== undefined || Array.isArray(record.variants)) {
    const component = typeof record.component === 'string' ? record.component : 'another component'
    throw new DownloadError(
      'bundle-component-mismatch',
      `this release carries ${component}, not the expected model bundle; point the source at the ${expectedTag} tag`,
    )
  }
  const formatVersion = record.format_version
  if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion)) {
    throw new DownloadError('bundle-manifest-invalid', 'manifest has no integer `format_version`')
  }
  if (formatVersion !== MANIFEST_FORMAT_VERSION) {
    throw new DownloadError(
      'bundle-manifest-invalid',
      `manifest format ${formatVersion} is not supported (expected ${MANIFEST_FORMAT_VERSION})`,
    )
  }
  // Release tags record the version as a number, older manifests as a string;
  // the installed-bundle view and the UI keep the string form.
  const rawVersion = record.bundle_version
  const bundleVersion = typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion > 0
    ? String(rawVersion)
    : typeof rawVersion === 'string' && rawVersion.trim() !== ''
      ? rawVersion.trim()
      : undefined
  if (bundleVersion === undefined) {
    throw new DownloadError('bundle-manifest-invalid', 'manifest has no usable `bundle_version` (number or string)')
  }
  const modelId = record.model_id
  if (typeof modelId !== 'string' || modelId.trim() === '') {
    throw new DownloadError('bundle-manifest-invalid', 'manifest has no `model_id`')
  }
  const voices = parseVoices(record.voices)
  const files = parseFiles(record.files)
  return { formatVersion, bundleVersion, modelId: modelId.trim(), voices, files }
}

/**
 * Read the optional `voices` array.
 * @param raw - value of the manifest's `voices` field.
 * @returns the voices, or an empty list when the field is absent.
 */
function parseVoices(raw: unknown): ManifestVoice[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    throw new DownloadError('bundle-manifest-invalid', 'manifest `voices` is not an array')
  }
  return raw.map((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new DownloadError('bundle-manifest-invalid', 'manifest voice is not an object')
    }
    const record = entry as Record<string, unknown>
    const id = record.id
    if (typeof id !== 'string' || id.trim() === '') {
      throw new DownloadError('bundle-manifest-invalid', 'manifest voice has no `id`')
    }
    const language = typeof record.language === 'string' ? record.language : undefined
    return language === undefined ? { id: id.trim() } : { id: id.trim(), language }
  })
}

/**
 * Validate the `files` array.
 * @param raw - value of the manifest's `files` field.
 * @returns the normalized files.
 */
export function parseFiles(raw: unknown, label = 'manifest'): ManifestFile[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new DownloadError('bundle-manifest-invalid', `${label} \`files\` is not a non-empty array`)
  }
  const seen = new Set<string>()
  const files = raw.map((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new DownloadError('bundle-manifest-invalid', 'manifest file entry is not an object')
    }
    const record = entry as Record<string, unknown>
    const path = typeof record.path === 'string' ? record.path.trim() : ''
    assertBundlePath(path)
    if (seen.has(path)) {
      throw new DownloadError('bundle-manifest-invalid', `duplicate manifest path ${path}`)
    }
    seen.add(path)
    const asset = typeof record.asset === 'string' ? record.asset.trim() : ''
    if (asset === '' || asset.includes('/') || asset.includes('\\') || asset === '.' || asset === '..') {
      throw new DownloadError('bundle-manifest-invalid', `manifest asset for ${path} is not a flat file name`)
    }
    const size = record.size
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
      throw new DownloadError('bundle-manifest-invalid', `manifest size for ${path} is not a positive integer`)
    }
    const sha256 = typeof record.sha256 === 'string' ? record.sha256.trim().toLowerCase() : ''
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new DownloadError('bundle-manifest-invalid', `manifest sha256 for ${path} is not a hex digest`)
    }
    return { path, asset, size, sha256 }
  })
  return files
}

/**
 * Refuse paths that would escape the bundle directory.
 * @param path - manifest `path` value.
 */
function assertBundlePath(path: string): void {
  if (path === '' || path === '.' || path === '..') {
    throw new DownloadError('bundle-manifest-invalid', `manifest path ${JSON.stringify(path)} is not a file`)
  }
  if (path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) {
    throw new DownloadError('bundle-manifest-invalid', `manifest path ${path} is absolute`)
  }
  const normalized = normalize(path)
  if (normalized === '..' || normalized.startsWith(`..${sep}`) || normalized.startsWith('../')) {
    throw new DownloadError('bundle-manifest-invalid', `manifest path ${path} escapes the bundle`)
  }
  if (path.includes('\\')) {
    throw new DownloadError('bundle-manifest-invalid', `manifest path ${path} uses a backslash`)
  }
}

/**
 * Fetch one manifest document without interpreting it.
 *
 * The two components have different schemas, so reading the bytes and naming
 * the release stays here; each parser decides what the document must contain.
 * @param source - resolved bundle source.
 * @param signal - cancels the request.
 * @returns the raw bytes and the parsed JSON document.
 */
export async function fetchManifestDocument(
  source: BundleSource,
  signal?: AbortSignal | undefined,
): Promise<{ bytes: Uint8Array; raw: unknown }> {
  const url = new URL(MANIFEST_NAME, source.base)
  let response: Response
  try {
    response = await fetch(url, { signal, redirect: 'follow' })
  } catch (error) {
    throw new DownloadError('bundle-download-failed', `cannot fetch ${url.href}`, error)
  }
  if (!response.ok) {
    throw new DownloadError('bundle-download-failed', `${url.href} answered ${response.status}`)
  }
  const length = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(length) && length > MANIFEST_MAX_BYTES) {
    throw new DownloadError('bundle-manifest-invalid', `manifest is larger than ${MANIFEST_MAX_BYTES} bytes`)
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength > MANIFEST_MAX_BYTES) {
    throw new DownloadError('bundle-manifest-invalid', `manifest is larger than ${MANIFEST_MAX_BYTES} bytes`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    throw new DownloadError('bundle-manifest-invalid', 'manifest is not valid JSON', error)
  }
  return { bytes, raw }
}

/**
 * Fetch and validate the TeraTTSv2 bundle manifest.
 * @param source - resolved bundle source.
 * @param signal - cancels the request.
 * @returns the raw bytes (promoted to the destination as-is) and the manifest.
 */
export async function fetchManifest(
  source: BundleSource,
  signal?: AbortSignal | undefined,
  expectedTag: string = ENGINE_RELEASES.teratts,
): Promise<{ bytes: Uint8Array; manifest: BundleManifest }> {
  const document = await fetchManifestDocument(source, signal)
  return { bytes: document.bytes, manifest: parseManifest(document.raw, expectedTag) }
}

/**
 * Decide what to skip, reuse and fetch.
 *
 * A file already in the destination is skipped only when its size and digest
 * match the manifest; the same holds for a file left in the staging directory.
 * A `.part` file resumes from its current length, provided it is shorter than
 * the target.
 * @param manifest - validated manifest, or one variant of one file list.
 * @param options - destination and staging directories.
 * @returns the plan.
 */
export async function planDownload(
  manifest: { files: ManifestFile[] },
  options: PlanOptions,
): Promise<DownloadPlan> {
  const plan: DownloadPlan = { skip: [], reuse: [], fetch: [], bytesToFetch: 0 }
  for (const file of manifest.files) {
    if (await matchesFile(join(options.destination, file.path), file)) {
      plan.skip.push(file)
      continue
    }
    if (await matchesFile(join(options.staging, file.path), file)) {
      plan.reuse.push(file)
      continue
    }
    const partial = await partialSize(join(options.staging, file.path))
    const offset = partial !== undefined && partial > 0 && partial < file.size ? partial : 0
    plan.fetch.push({ file, offset })
    plan.bytesToFetch += file.size - offset
  }
  return plan
}

/**
 * Whether a file exists with the recorded size and digest.
 * @param path - absolute file path.
 * @param file - manifest entry it must match.
 * @returns true when both checks pass.
 */
export async function matchesFile(path: string, file: ManifestFile): Promise<boolean> {
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size !== file.size) return false
    const digest = await hashFile(path)
    return digest === file.sha256
  } catch {
    return false
  }
}

/**
 * Hash a file with sha256.
 * @param path - absolute file path.
 * @returns lower-case hex digest.
 */
export async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer)
  }
  return hash.digest('hex')
}

/**
 * Size of a `.part` file, when present.
 * @param destination - final staged path.
 * @returns the byte length, or undefined when the partial does not exist.
 */
async function partialSize(destination: string): Promise<number | undefined> {
  try {
    const info = await stat(`${destination}.part`)
    return info.isFile() ? info.size : undefined
  } catch {
    return undefined
  }
}

/**
 * Move one file from the source into the staging directory, verifying it.
 *
 * Resumes from the given offset with a range request; a server that ignores
 * the range forces a restart of that file. The digest is computed over the
 * bytes on disk, including a resumed prefix, so a corrupted prefix is caught
 * before the file is accepted.
 * @param options - transfer request.
 */
export async function transferFile(options: TransferOptions): Promise<void> {
  const partial = `${options.destination}.part`
  await mkdir(dirname(options.destination), { recursive: true })
  let offset = options.offset
  const headers: Record<string, string> = {}
  if (offset > 0) {
    const existing = await partialSize(options.destination)
    if (existing === undefined || existing !== offset) offset = 0
    else headers.range = `bytes=${offset}-`
  }
  let response = await request(options.url, headers, options.signal)
  if (offset > 0 && response.status === 416) {
    // The server cannot satisfy the range (the partial is stale): start over.
    offset = 0
    delete headers.range
    response = await request(options.url, headers, options.signal)
  }
  if (offset > 0 && response.status !== 206) {
    if (response.status !== 200) {
      throw new DownloadError('bundle-download-failed', `${options.url.href} answered ${response.status}`)
    }
    // The server ignored the range and sent the whole file: rewrite from zero.
    offset = 0
  } else if (offset === 0 && !response.ok) {
    throw new DownloadError('bundle-download-failed', `${options.url.href} answered ${response.status}`)
  }
  const body = response.body
  if (body === null) {
    throw new DownloadError('bundle-download-failed', `${options.url.href} answered without a body`)
  }
  const hash = createHash('sha256')
  if (offset > 0) {
    for await (const chunk of createReadStream(partial)) {
      hash.update(chunk as Uint8Array)
    }
  }
  const handle = await open(partial, offset > 0 ? 'a' : 'w')
  let written = 0
  try {
    const reader = body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value === undefined) continue
      if (offset + written + value.byteLength > options.size) {
        throw new DownloadError('bundle-integrity-failed', `${options.url.href} is longer than the manifest says`)
      }
      await handle.write(value)
      hash.update(value)
      written += value.byteLength
      options.onProgress?.({ delta: value.byteLength })
    }
  } catch (error) {
    if (error instanceof DownloadError) {
      await rm(partial, { force: true })
      throw error
    }
    if (isAbort(error)) throw error
    throw new DownloadError('bundle-download-failed', `transfer of ${options.url.href} failed`, error)
  } finally {
    await handle.close()
  }
  if (offset + written !== options.size) {
    await rm(partial, { force: true })
    throw new DownloadError(
      'bundle-integrity-failed',
      `${options.url.href} produced ${offset + written} bytes, expected ${options.size}`,
    )
  }
  const digest = hash.digest('hex')
  if (digest !== options.sha256) {
    await rm(partial, { force: true })
    throw new DownloadError('bundle-integrity-failed', `${options.url.href} hashes to ${digest}`)
  }
  await rename(partial, options.destination)
}

/**
 * Send one request, mapping transport failures onto the download code.
 * @param url - asset URL.
 * @param headers - extra request headers.
 * @param signal - cancels the request.
 * @returns the response, which the caller still has to drain or discard.
 */
async function request(url: URL, headers: Record<string, string>, signal?: AbortSignal | undefined): Promise<Response> {
  try {
    return await fetch(url, { headers, signal, redirect: 'follow' })
  } catch (error) {
    if (isAbort(error)) throw error
    throw new DownloadError('bundle-download-failed', `cannot fetch ${url.href}`, error)
  }
}


/**
 * Whether an unknown error is an abort.
 * @param error - caught value.
 * @returns true for an `AbortError`.
 */
export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

/**
 * Promote a fully staged bundle into the destination.
 *
 * Files are renamed into place and `manifest.json` goes last, so a reader sees
 * either the previous bundle or the complete new one.
 * @param options - manifest, raw manifest bytes and the two directories.
 */
export async function promoteBundle(options: {
  manifest: BundleManifest
  manifestBytes: Uint8Array
  staging: string
  destination: string
}): Promise<void> {
  await mkdir(options.destination, { recursive: true })
  for (const file of options.manifest.files) {
    if (file.path === MANIFEST_NAME) continue
    const from = join(options.staging, file.path)
    const to = join(options.destination, file.path)
    try {
      await stat(from)
    } catch {
      continue
    }
    await mkdir(dirname(to), { recursive: true })
    await rename(from, to)
  }
  const temporary = join(options.destination, `${MANIFEST_NAME}.new`)
  await writeFile(temporary, options.manifestBytes)
  await rename(temporary, join(options.destination, MANIFEST_NAME))
  await rm(options.staging, { recursive: true, force: true })
}

/**
 * Read the installed bundle summary.
 * @param destination - bundle directory the engine uses.
 * @returns the probe result; never throws.
 */
export async function installedBundle(destination: string): Promise<InstalledBundle> {
  try {
    const bytes = await readFile(join(destination, MANIFEST_NAME))
    const manifest = parseManifest(JSON.parse(bytes.toString('utf8')))
    return {
      present: true,
      valid: true,
      path: destination,
      bundleVersion: manifest.bundleVersion,
      modelId: manifest.modelId,
      voices: manifest.voices.map(voice => voice.id),
    }
  } catch {
    const present = await pathExists(destination)
    return { present, valid: false, path: destination }
  }
}

/**
 * Whether a path exists.
 * @param path - absolute path.
 * @returns true when a stat succeeds.
 */
export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * Free bytes on the filesystem that holds a path.
 *
 * Walks up to the nearest existing ancestor so a not-yet-created destination
 * still gets a real answer.
 * @param path - absolute path.
 * @returns free bytes, or undefined when the platform cannot tell.
 */
export async function freeBytes(path: string): Promise<number | undefined> {
  let current = path
  for (let depth = 0; depth < 32; depth += 1) {
    try {
      const info = await statfs(current)
      return Number(info.bavail) * Number(info.bsize)
    } catch {
      const parent = dirname(current)
      if (parent === current) return undefined
      current = parent
    }
  }
  return undefined
}
