/**
 * Host-side disk cache for complete Opus/WebM takes.
 *
 * A key identifies one playable take: the SHA-256 of the raw UTF-8 request
 * text and the SHA-256 of a canonical settings fingerprint, joined by a hyphen
 * with a `.webm` suffix. Only hashes reach the filesystem, so spoken text is
 * never part of a path. The store lives under the active DSH profile (or the
 * DSH home when no profile is active) and is created on the first write.
 *
 * Writes land in a random temporary sibling and are renamed only once the
 * whole take is available, so a reader never sees a partial file. Reads,
 * deletes and cleanup all gate the filename with `isValidCacheKey`.
 * @module dsh-ru-tts/audio-cache
 */

import { createHash, randomBytes } from 'node:crypto'
import type { Dirent } from 'node:fs'
import { chmod, mkdir, open, readFile, readdir, rename, stat, unlink, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { serializeDictionary } from './dictionary.ts'
import type { DictionaryEntry } from './dictionary.ts'
import { dshHome, profileScopedDefault } from './profile-dir.ts'

/** Bump when a field of the fingerprint changes meaning or is added. */
export const CACHE_SCHEMA_VERSION = 3

/** Owner-only directory and file modes. */
const DIRECTORY_MODE = 0o700
const FILE_MODE = 0o600

/** Eviction stops once usage falls to this fraction of the byte budget. */
const EVICTION_TARGET_RATIO = 0.8

/** Strict cache filename: two lowercase SHA-256 digests joined by a hyphen. */
const KEY_PATTERN = /^[0-9a-f]{64}-[0-9a-f]{64}\.webm$/

/** Milliseconds in one day. */
const DAY_MS = 86_400_000

/** Identity fields of the verified bundle that affect the spoken take. */
export interface BundleIdentity {
  modelId: string
  modelVersion: string
  upstreamRevision: string
  sampleRate: number
}

/** Inputs to a take's settings fingerprint. */
export interface FingerprintInput {
  /** Selected engine identity; takes never cross engines. */
  engine: string
  /** Effective voice after model resolution and any request override. */
  voice: string
  /** Model id that produced the answer, or an empty string. */
  model: string
  /** Markup form the request declared; the same text speaks differently. */
  format: string
  /** Character budget the request was measured against. */
  budget: string
  codeBlockMode: string
  tableMode: string
  englishReading: string
  dictionary: readonly DictionaryEntry[]
  bundle: BundleIdentity
}

/** Canonical, hashable form of every setting that changes the audio. */
export interface CacheFingerprint {
  schemaVersion: number
  engine: string
  voice: string
  model: string
  format: string
  budget: string
  codeBlockMode: string
  tableMode: string
  englishReading: string
  dictionary: string
  modelId: string
  modelVersion: string
  upstreamRevision: string
  sampleRate: number
}

/** On-disk usage of valid cache files. */
export interface CacheStats {
  files: number
  bytes: number
}

/** Limits applied by retention. */
export interface CacheLimits {
  /** Byte budget; non-positive budgets evict everything. */
  maxBytes: number
  /** Maximum age since last access, in days. */
  maxAgeDays: number
}

/** One valid cache file and its retention metadata. */
interface CacheEntry {
  path: string
  size: number
  atimeMs: number
}

/** SHA-256 of UTF-8 bytes as lowercase hex. */
function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Whether an fs error means the target vanished underneath us. */
function isMissing(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false
  const code: unknown = (error as Error & { code?: unknown }).code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Read the identity fields from raw `manifest.json` text.
 * @param raw - manifest contents.
 * @returns the identity, or undefined when the text cannot supply one.
 */
export function parseBundleIdentity(raw: string): BundleIdentity | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const manifest = parsed as Record<string, unknown>
  const modelId = typeof manifest.model_id === 'string' ? manifest.model_id.trim() : ''
  const modelVersion = typeof manifest.model_version === 'string' ? manifest.model_version : ''
  const upstreamRevision = typeof manifest.upstream_revision === 'string'
    ? manifest.upstream_revision
    : ''
  const sampleRate = typeof manifest.sample_rate === 'number' ? manifest.sample_rate : 0
  if (modelId === '' || !Number.isFinite(sampleRate) || sampleRate <= 0) return undefined
  return { modelId, modelVersion, upstreamRevision, sampleRate }
}

/**
 * Read bundle identity from the installed manifest, without loading the engine.
 * @param bundlePath - resolved model bundle directory.
 * @returns the identity, or undefined when the manifest is absent or unusable.
 */
export async function readBundleIdentity(bundlePath: string): Promise<BundleIdentity | undefined> {
  try {
    return parseBundleIdentity(await readFile(join(bundlePath, 'manifest.json'), 'utf8'))
  } catch {
    return undefined
  }
}

/**
 * Freeze one configuration snapshot into a hashable fingerprint.
 * @param input - effective speech settings and bundle identity.
 * @returns a fixed-shape fingerprint; caller field order cannot change it.
 */
export function fingerprintFor(input: FingerprintInput): CacheFingerprint {
  return {
    schemaVersion: CACHE_SCHEMA_VERSION,
    engine: input.engine,
    voice: input.voice,
    model: input.model,
    format: input.format,
    budget: input.budget,
    codeBlockMode: input.codeBlockMode,
    tableMode: input.tableMode,
    englishReading: input.englishReading,
    dictionary: serializeDictionary([...input.dictionary]),
    modelId: input.bundle.modelId,
    modelVersion: input.bundle.modelVersion,
    upstreamRevision: input.bundle.upstreamRevision,
    sampleRate: input.bundle.sampleRate,
  }
}

/**
 * Derive a cache filename from raw text and a fingerprint.
 *
 * The text is hashed as raw UTF-8 bytes: two differently formatted texts are
 * different takes. The fingerprint is serialized in a fixed field order so
 * object insertion order at the call site cannot change the result.
 * @param text - exact request text.
 * @param fingerprint - settings that affect the resulting audio.
 * @returns `<textHash>-<settingsHash>.webm`, never the raw text.
 */
export function cacheKeyFor(text: string, fingerprint: CacheFingerprint): string {
  const canonical = JSON.stringify({
    schemaVersion: fingerprint.schemaVersion,
    engine: fingerprint.engine,
    voice: fingerprint.voice,
    model: fingerprint.model,
    format: fingerprint.format,
    budget: fingerprint.budget,
    codeBlockMode: fingerprint.codeBlockMode,
    tableMode: fingerprint.tableMode,
    englishReading: fingerprint.englishReading,
    dictionary: fingerprint.dictionary,
    modelId: fingerprint.modelId,
    modelVersion: fingerprint.modelVersion,
    upstreamRevision: fingerprint.upstreamRevision,
    sampleRate: fingerprint.sampleRate,
  })
  return `${sha256Hex(text)}-${sha256Hex(canonical)}.webm`
}

/** Whether a name is a cache filename this module will read or delete. */
export function isValidCacheKey(key: string): boolean {
  return KEY_PATTERN.test(key)
}

/** The profile-scoped cache directory, or the DSH home's cache when unscoped. */
export function cacheDirectory(): string {
  return profileScopedDefault('ru-tts-audio-cache') ?? join(dshHome(), 'ru-tts-audio-cache')
}

/** A disk cache of WebM takes under one directory. */
export class AudioCache {
  private readonly dir: string

  /** @param dir - cache directory; defaults to `cacheDirectory()`. */
  constructor(dir: string = cacheDirectory()) {
    this.dir = dir
  }

  /**
   * Read a take and advance its access time without changing its mtime.
   * @param key - validated cache filename.
   * @returns a fresh buffer, or null for an invalid key or a missing file.
   */
  async get(key: string): Promise<Buffer | null> {
    if (!isValidCacheKey(key)) return null
    const path = join(this.dir, key)
    let data: Buffer
    try {
      data = await readFile(path)
    } catch (error: unknown) {
      if (isMissing(error)) return null
      throw error
    }
    try {
      const info = await stat(path)
      await utimes(path, new Date(), info.mtime)
    } catch {
      // The entry may have been evicted between the read and the touch. The
      // bytes are complete, so the take is still safe to serve.
    }
    return Buffer.from(data)
  }

  /**
   * Commit a complete take atomically. Invalid keys write nothing.
   * @param key - validated cache filename.
   * @param data - complete WebM body.
   */
  async put(key: string, data: Uint8Array): Promise<void> {
    if (!isValidCacheKey(key)) return
    await mkdir(this.dir, { recursive: true, mode: DIRECTORY_MODE })
    await chmod(this.dir, DIRECTORY_MODE)
    const temp = join(this.dir, `${key}.${randomBytes(8).toString('hex')}.tmp`)
    try {
      const handle = await open(temp, 'wx', FILE_MODE)
      try {
        await handle.writeFile(data)
        await handle.chmod(FILE_MODE)
      } finally {
        await handle.close()
      }
      await rename(temp, join(this.dir, key))
    } catch (error: unknown) {
      await unlink(temp).catch(() => undefined)
      throw error
    }
  }

  /**
   * Delete one take, ignoring invalid keys and files that already went away.
   * @param key - validated cache filename.
   */
  async remove(key: string): Promise<void> {
    if (!isValidCacheKey(key)) return
    await this.unlinkIfPresent(join(this.dir, key))
  }

  /** @returns the count and byte total of valid cache files. */
  async stats(): Promise<CacheStats> {
    const entries = await this.entries()
    return {
      files: entries.length,
      bytes: entries.reduce((total, entry) => total + entry.size, 0),
    }
  }

  /**
   * Delete every valid cache file, leaving unrelated files untouched.
   * @returns the count and byte total actually removed.
   */
  async clear(): Promise<CacheStats> {
    let files = 0
    let bytes = 0
    for (const entry of await this.entries()) {
      if (await this.unlinkIfPresent(entry.path)) {
        files += 1
        bytes += entry.size
      }
    }
    return { files, bytes }
  }

  /**
   * Expire takes past their access age, then enforce the byte budget.
   * @param maxBytes - byte budget; non-positive budgets evict everything.
   * @param maxAgeDays - maximum age since last access, in days.
   */
  async applyRetention(maxBytes: number, maxAgeDays: number): Promise<void> {
    const cutoff = Date.now() - Math.max(0, maxAgeDays) * DAY_MS
    let remaining: CacheEntry[] = []
    for (const entry of await this.entries()) {
      if (entry.atimeMs < cutoff) await this.unlinkIfPresent(entry.path)
      else remaining.push(entry)
    }

    const limit = Math.max(0, maxBytes)
    let total = remaining.reduce((sum, entry) => sum + entry.size, 0)
    if (total <= limit) return
    const target = EVICTION_TARGET_RATIO * limit
    remaining.sort((a, b) => a.atimeMs - b.atimeMs)
    for (const entry of remaining) {
      if (total <= target) break
      if (await this.unlinkIfPresent(entry.path)) total -= entry.size
    }
  }

  /** List valid regular files with their sizes and access times. */
  private async entries(): Promise<CacheEntry[]> {
    let dirents: Dirent[]
    try {
      dirents = await readdir(this.dir, { withFileTypes: true })
    } catch (error: unknown) {
      if (isMissing(error)) return []
      throw error
    }
    const entries: CacheEntry[] = []
    for (const dirent of dirents) {
      const key = dirent.name
      if (!dirent.isFile() || !isValidCacheKey(key)) continue
      try {
        const info = await stat(join(this.dir, key))
        if (info.isFile()) entries.push({ path: join(this.dir, key), size: info.size, atimeMs: info.atimeMs })
      } catch (error: unknown) {
        if (!isMissing(error)) throw error
      }
    }
    return entries
  }

  /** Unlink one path, returning whether it existed; tolerate races. */
  private async unlinkIfPresent(path: string): Promise<boolean> {
    try {
      await unlink(path)
      return true
    } catch (error: unknown) {
      if (isMissing(error)) return false
      throw error
    }
  }
}
