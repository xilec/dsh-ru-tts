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
import type { DictionaryEntry } from './dictionary.ts';
import type { TakeTimings } from './word-timings.ts';
/** Bump when a field of the fingerprint changes meaning or is added. */
export declare const CACHE_SCHEMA_VERSION = 4;
/** Identity fields of the verified bundle that affect the spoken take. */
export interface BundleIdentity {
    modelId: string;
    modelVersion: string;
    upstreamRevision: string;
    sampleRate: number;
}
/** Inputs to a take's settings fingerprint. */
export interface FingerprintInput {
    /** Selected engine identity; takes never cross engines. */
    engine: string;
    /** Effective voice after model resolution and any request override. */
    voice: string;
    /** Model id that produced the answer, or an empty string. */
    model: string;
    /** Markup form the request declared; the same text speaks differently. */
    format: string;
    /** Character budget the request was measured against. */
    budget: string;
    /** Configured clamp, which bounds the text a reply speaks. */
    maxChars: string;
    codeBlockMode: string;
    tableMode: string;
    englishReading: string;
    dictionary: readonly DictionaryEntry[];
    bundle: BundleIdentity;
}
/** Canonical, hashable form of every setting that changes the audio. */
export interface CacheFingerprint {
    schemaVersion: number;
    engine: string;
    voice: string;
    model: string;
    format: string;
    budget: string;
    maxChars: string;
    codeBlockMode: string;
    tableMode: string;
    englishReading: string;
    dictionary: string;
    modelId: string;
    modelVersion: string;
    upstreamRevision: string;
    sampleRate: number;
}
/** On-disk usage of valid cache files. */
export interface CacheStats {
    files: number;
    bytes: number;
}
/** Limits applied by retention. */
export interface CacheLimits {
    /** Byte budget; non-positive budgets evict everything. */
    maxBytes: number;
    /** Maximum age since last access, in days. */
    maxAgeDays: number;
}
/**
 * Read the identity fields from raw `manifest.json` text.
 * @param raw - manifest contents.
 * @returns the identity, or undefined when the text cannot supply one.
 */
export declare function parseBundleIdentity(raw: string): BundleIdentity | undefined;
/**
 * Read bundle identity from the installed manifest, without loading the engine.
 * @param bundlePath - resolved model bundle directory.
 * @returns the identity, or undefined when the manifest is absent or unusable.
 */
export declare function readBundleIdentity(bundlePath: string): Promise<BundleIdentity | undefined>;
/**
 * Freeze one configuration snapshot into a hashable fingerprint.
 * @param input - effective speech settings and bundle identity.
 * @returns a fixed-shape fingerprint; caller field order cannot change it.
 */
export declare function fingerprintFor(input: FingerprintInput): CacheFingerprint;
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
export declare function cacheKeyFor(text: string, fingerprint: CacheFingerprint): string;
/** Whether a name is a cache filename this module will read or delete. */
export declare function isValidCacheKey(key: string): boolean;
/** The profile-scoped cache directory, or the DSH home's cache when unscoped. */
export declare function cacheDirectory(): string;
/** A disk cache of WebM takes under one directory. */
export declare class AudioCache {
    private readonly dir;
    /** @param dir - cache directory; defaults to `cacheDirectory()`. */
    constructor(dir?: string);
    /**
     * Read a take and advance its access time without changing its mtime.
     * @param key - validated cache filename.
     * @returns a fresh buffer, or null for an invalid key or a missing file.
     */
    get(key: string): Promise<Buffer | null>;
    /**
     * Commit a complete take atomically. Invalid keys write nothing.
     * @param key - validated cache filename.
     * @param data - complete WebM body.
     */
    put(key: string, data: Uint8Array): Promise<void>;
    /**
     * Read a take's word timings.
     * @param key - validated cache filename.
     * @returns the timings, or null when the take has none or the file is unusable.
     */
    getTimings(key: string): Promise<TakeTimings | null>;
    /**
     * Store a take's word timings beside its audio, atomically.
     * @param key - validated cache filename.
     * @param timings - the take's synthesized text and word ranges.
     */
    putTimings(key: string, timings: TakeTimings): Promise<void>;
    /**
     * Delete one take, ignoring invalid keys and files that already went away.
     * @param key - validated cache filename.
     */
    remove(key: string): Promise<void>;
    /** @returns the count and byte total of valid cache files. */
    stats(): Promise<CacheStats>;
    /**
     * Delete every valid cache file, leaving unrelated files untouched.
     * @returns the count and byte total actually removed.
     */
    clear(): Promise<CacheStats>;
    /**
     * Expire takes past their access age, then enforce the byte budget.
     * @param maxBytes - byte budget; non-positive budgets evict everything.
     * @param maxAgeDays - maximum age since last access, in days.
     */
    applyRetention(maxBytes: number, maxAgeDays: number): Promise<void>;
    /** List valid regular files with their sizes and access times. */
    private entries;
    /** Delete one take and its timings; true when the audio file went away. */
    private removeKey;
    /** Delete timings files whose take no longer exists. */
    private removeOrphanTimings;
    /** @returns the size of one regular file, or zero when it is absent. */
    private fileSize;
    /** Unlink one path, returning whether it existed; tolerate races. */
    private unlinkIfPresent;
}
