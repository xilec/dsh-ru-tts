/**
 * Optional RUAccent neural accentuation component.
 *
 * TeraTTSv2 can stress Russian text with the RUAccent ONNX pipeline instead of
 * its built-in dictionary. The models are heavy and separately licensed, so
 * they ship as their own release and are installed next to the TeraTTS bundle
 * the way the engine looks for them:
 *
 * ```text
 * <dirname(bundle)>/ruaccent-nn/
 * ├── installed.json      {"variant":"int8"}
 * └── int8/ …             the variant directory the engine loads
 * ```
 *
 * Two variants are published, `int8` (recommended, ~138 MiB) and `fp32`
 * (~478 MiB), and only one is installed at a time. The manifest has a different
 * shape from the TeraTTS bundle — a component name and a list of variants — so
 * it gets its own parser, plan and promotion; the transfer, resume and
 * integrity machinery is the shared one.
 * @module dsh-ru-tts/accent
 */

import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  ACCENT_COMPONENT, ACCENT_DIR, ACCENT_READY_FILE, ACCENT_VARIANTS, DEFAULT_ACCENT_URL, DEFAULT_ACCENT_VARIANT,
  DownloadError, INSTALLED_RECORD, MANIFEST_FORMAT_VERSION, parseFiles, pathExists, resolveSource, STAGING_SUFFIX,
} from './download.ts'
import type { AccentVariant, BundleSource, ManifestFile } from './download.ts'

/** One published variant of the accent component. */
export interface AccentVariantEntry {
  /** Variant id: `int8` or `fp32`. */
  id: string
  /** Total payload size in bytes. */
  size: number
  /** Files that make up the variant. */
  files: ManifestFile[]
}

/** Parsed and validated `ruaccent-nn` manifest. */
export interface AccentManifest {
  /** Manifest format version, equal to {@link MANIFEST_FORMAT_VERSION}. */
  formatVersion: number
  /** Component id; always {@link ACCENT_COMPONENT}. */
  component: string
  /** Variants the release publishes, in manifest order. */
  variants: AccentVariantEntry[]
}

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

/** Where one accent variant lives. */
export interface AccentPaths {
  /** Component directory (`<dirname(bundle)>/ruaccent-nn`). */
  root: string
  /** Variant directory the engine loads. */
  destination: string
  /** Staging directory for this variant. */
  staging: string
}

/**
 * Resolve the accent release source.
 *
 * A blank `accentUrl` falls back to the `ruaccent-nn-v1` tag, not to the
 * bundle source: the two components live in different releases.
 * @param configured - value of the `accentUrl` setting.
 * @returns the normalized source with a trailing slash.
 */
export function resolveAccentSource(configured: string): BundleSource {
  return resolveSource(configured, DEFAULT_ACCENT_URL)
}

/**
 * Directory the engine probes for the accent component.
 * @param bundleDir - the TeraTTSv2 bundle directory from the settings.
 * @returns the sibling `ruaccent-nn` directory.
 */
export function accentRoot(bundleDir: string): string {
  return join(dirname(bundleDir), ACCENT_DIR)
}

/**
 * Paths one accent variant occupies.
 * @param bundleDir - the TeraTTSv2 bundle directory from the settings.
 * @param variant - variant id to install.
 * @returns the component root plus the variant's destination and staging.
 */
export function accentPaths(bundleDir: string, variant: AccentVariant): AccentPaths {
  const root = accentRoot(bundleDir)
  const destination = join(root, variant)
  return { root, destination, staging: `${destination}${STAGING_SUFFIX}` }
}

/**
 * Parse a `ruaccent-nn` manifest.
 *
 * A TeraTTSv2 manifest here is a component mismatch, not a malformed file: the
 * two releases share the repository, and the caller needs to be told which
 * component it actually fetched.
 * @param raw - parsed JSON document.
 * @returns the validated manifest.
 * @throws {DownloadError} `bundle-component-mismatch` when the document names
 *   another component, `bundle-manifest-invalid` for a malformed one.
 */
export function parseAccentManifest(raw: unknown): AccentManifest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new DownloadError('bundle-manifest-invalid', 'accent manifest is not a JSON object')
  }
  const record = raw as Record<string, unknown>
  if (record.component !== ACCENT_COMPONENT) {
    const component = typeof record.component === 'string' ? record.component : 'no component'
    throw new DownloadError(
      'bundle-component-mismatch',
      `this release carries ${component}, not the ${ACCENT_COMPONENT} component; point the accent source at the ruaccent-nn-v1 tag`,
    )
  }
  const formatVersion = record.format_version
  if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion)) {
    throw new DownloadError('bundle-manifest-invalid', 'accent manifest has no integer `format_version`')
  }
  if (formatVersion !== MANIFEST_FORMAT_VERSION) {
    throw new DownloadError(
      'bundle-manifest-invalid',
      `accent manifest format ${formatVersion} is not supported (expected ${MANIFEST_FORMAT_VERSION})`,
    )
  }
  const rawVariants = record.variants
  if (!Array.isArray(rawVariants) || rawVariants.length === 0) {
    throw new DownloadError('bundle-manifest-invalid', 'accent manifest `variants` is not a non-empty array')
  }
  const seen = new Set<string>()
  const variants = rawVariants.map((entry: unknown): AccentVariantEntry => {
    if (typeof entry !== 'object' || entry === null) {
      throw new DownloadError('bundle-manifest-invalid', 'accent variant is not an object')
    }
    const variant = entry as Record<string, unknown>
    const id = typeof variant.id === 'string' ? variant.id.trim() : ''
    if (id === '' || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      throw new DownloadError('bundle-manifest-invalid', 'accent variant has no safe `id`')
    }
    if (seen.has(id)) {
      throw new DownloadError('bundle-manifest-invalid', `duplicate accent variant ${id}`)
    }
    seen.add(id)
    const files = parseFiles(variant.files, `accent variant ${id}`)
    const size = files.reduce((total, file) => total + file.size, 0)
    if (variant.size !== undefined && variant.size !== size) {
      throw new DownloadError(
        'bundle-manifest-invalid',
        `accent variant ${id} declares ${String(variant.size)} bytes but its files add up to ${size}`,
      )
    }
    return { id, size, files }
  })
  return { formatVersion, component: ACCENT_COMPONENT, variants }
}

/**
 * Pick one variant from a manifest.
 *
 * An unknown or unpublished variant is refused instead of falling back to the
 * default: installing weights nobody asked for would replace a working
 * component.
 * @param manifest - parsed accent manifest.
 * @param requested - configured variant id; blank uses {@link DEFAULT_ACCENT_VARIANT}.
 * @returns the variant entry.
 * @throws {DownloadError} `bundle-variant-invalid` for an unsupported id.
 */
export function selectAccentVariant(manifest: AccentManifest, requested: string): AccentVariantEntry {
  const id = requested.trim() === '' ? DEFAULT_ACCENT_VARIANT : requested.trim()
  if (!(ACCENT_VARIANTS as readonly string[]).includes(id)) {
    throw new DownloadError(
      'bundle-variant-invalid',
      `unsupported accent variant "${id}" (expected ${ACCENT_VARIANTS.join(' or ')})`,
    )
  }
  const found = manifest.variants.find(variant => variant.id === id)
  if (found === undefined) {
    throw new DownloadError('bundle-variant-invalid', `the accent release publishes no ${id} variant`)
  }
  return found
}

/**
 * Read the installed accent component.
 * @param root - component directory (`<dirname(bundle)>/ruaccent-nn`).
 * @returns the probe result; never throws.
 */
export async function installedAccent(root: string): Promise<AccentInstalled> {
  const present = await pathExists(root)
  const recorded = await recordedVariant(root)
  const candidates: string[] = []
  if (recorded !== undefined) candidates.push(recorded)
  for (const id of ACCENT_VARIANTS) {
    if (!candidates.includes(id)) candidates.push(id)
  }
  for (const id of candidates) {
    if (!(ACCENT_VARIANTS as readonly string[]).includes(id)) continue
    if (await isReady(join(root, id))) {
      return { present, valid: true, path: root, variant: id as AccentVariant }
    }
  }
  return { present, valid: false, path: root }
}

/**
 * Move a finished variant into place and record it for the engine.
 *
 * The staging directory is renamed into the variant directory (same
 * filesystem), `installed.json` is replaced atomically, and only then are the
 * other variant and the retired copy removed. A failure between the renames
 * puts the previous variant back, so the engine keeps what it had.
 * @param options - component root, variant id and its staging directory.
 * @throws {DownloadError} `bundle-integrity-failed` when the staging copy is
 *   incomplete, `bundle-download-failed` when a rename fails.
 */
export async function promoteAccent(options: {
  root: string
  variant: AccentVariant
  staging: string
}): Promise<void> {
  await mkdir(options.root, { recursive: true })
  const destination = join(options.root, options.variant)
  const retired = `${destination}.retired`
  const stagingReady = await isReady(options.staging)
  if (!stagingReady) {
    // A re-download of an installed variant plans no files at all: the copy on
    // disk is already the one the record names, so only the record is ensured.
    if (await isReady(destination)) {
      await writeRecord(options.root, options.variant)
      await rm(retired, { recursive: true, force: true })
      await dropOtherVariants(options.root, options.variant)
      return
    }
    throw new DownloadError(
      'bundle-integrity-failed',
      `the ${options.variant} accent copy is incomplete (${ACCENT_READY_FILE} is missing)`,
    )
  }
  await rm(retired, { recursive: true, force: true })
  let replaced = false
  if (await pathExists(destination)) {
    await rename(destination, retired)
    replaced = true
  }
  try {
    await rename(options.staging, destination)
  } catch (error) {
    if (replaced) await rename(retired, destination).catch(() => undefined)
    throw new DownloadError('bundle-download-failed', `cannot install the ${options.variant} accent variant`, error)
  }
  await writeRecord(options.root, options.variant)
  await rm(retired, { recursive: true, force: true })
  await dropOtherVariants(options.root, options.variant)
}

/**
 * Write the `installed.json` record atomically.
 * @param root - component directory.
 * @param variant - installed variant id.
 */
async function writeRecord(root: string, variant: AccentVariant): Promise<void> {
  const record = join(root, INSTALLED_RECORD)
  try {
    await writeFile(`${record}.new`, `${JSON.stringify({ variant })}\n`)
    await rename(`${record}.new`, record)
  } catch (error) {
    throw new DownloadError('bundle-download-failed', 'cannot record the installed accent variant', error)
  }
}

/**
 * Drop the other variant and whatever it left behind.
 *
 * Runs only after the new variant and its record are in place, so a failure
 * here cannot take the engine's copy away.
 * @param root - component directory.
 * @param variant - variant that stays installed.
 */
async function dropOtherVariants(root: string, variant: AccentVariant): Promise<void> {
  for (const id of ACCENT_VARIANTS) {
    if (id === variant) continue
    await rm(join(root, id), { recursive: true, force: true })
    await rm(join(root, `${id}${STAGING_SUFFIX}`), { recursive: true, force: true })
    await rm(join(root, `${id}.retired`), { recursive: true, force: true })
  }
}

/**
 * Whether a directory holds a complete variant the engine will load.
 * @param directory - candidate variant directory.
 * @returns true when the engine's readiness marker exists.
 */
async function isReady(directory: string): Promise<boolean> {
  try {
    return (await stat(join(directory, ACCENT_READY_FILE))).isFile()
  } catch {
    return false
  }
}

/**
 * Variant recorded in `installed.json`, when that file is readable.
 * @param root - component directory.
 * @returns the recorded variant id, or undefined.
 */
async function recordedVariant(root: string): Promise<string | undefined> {
  try {
    const raw = JSON.parse(await readFile(join(root, INSTALLED_RECORD), 'utf8')) as unknown
    if (typeof raw !== 'object' || raw === null) return undefined
    const variant = (raw as Record<string, unknown>).variant
    return typeof variant === 'string' ? variant : undefined
  } catch {
    return undefined
  }
}
