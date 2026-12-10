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
import type { TtsEngine } from './settings.ts';
/** Manifest file name, both at the release root and inside a bundle. */
export declare const MANIFEST_NAME = "manifest.json";
/** Manifest `format_version` this downloader accepts (RuVox `teratts`). */
export declare const MANIFEST_FORMAT_VERSION = 1;
/**
 * Default source of the TeraTTSv2 model release.
 *
 * A tag, not `latest`: the repository publishes several components, and
 * `latest` points at whichever release was published last (the accent
 * component today), so following it would hand this parser a foreign manifest.
 */
export declare const DEFAULT_BUNDLE_URL: string;
/** Default source of the GigaEdge model release. */
export declare const DEFAULT_GIGAEDGE_BUNDLE_URL: string;
/**
 * Default bundle source of one engine.
 * @param engine - selected engine.
 * @returns the release base the downloader fetches when the setting is blank.
 */
export declare function defaultBundleUrl(engine: TtsEngine): string;
/** Default source of the optional neural accentuation component. */
export declare const DEFAULT_ACCENT_URL = "https://github.com/xilec/RuVox/releases/download/ruaccent-nn-v1";
/** Component id the accent manifest records. */
export declare const ACCENT_COMPONENT = "ruaccent-nn";
/** Directory the accent component occupies next to the TeraTTS bundle. */
export declare const ACCENT_DIR = "ruaccent-nn";
/** Variants the accent component publishes, recommended first. */
export declare const ACCENT_VARIANTS: readonly ["int8", "fp32"];
/** Accent variant id. */
export type AccentVariant = (typeof ACCENT_VARIANTS)[number];
/** Variant downloaded unless the settings ask for the other one. */
export declare const DEFAULT_ACCENT_VARIANT: AccentVariant;
/** File the engine probes before it loads an accent variant. */
export declare const ACCENT_READY_FILE = "nn_omograph/tokenizer.json";
/** Record naming the installed accent variant, read by the engine. */
export declare const INSTALLED_RECORD = "installed.json";
/** Suffix of the staging directory next to the destination. */
export declare const STAGING_SUFFIX = ".partial";
/** Stable failure codes of the download routes. */
export type DownloadErrorCode = 'bundle-source-invalid' | 'bundle-manifest-invalid' | 'bundle-download-failed' | 'bundle-integrity-failed' | 'bundle-disk-space' | 'bundle-busy' | 'bundle-component-mismatch' | 'bundle-variant-invalid';
/** A bundle-acquisition failure with a code the browser can map. */
export declare class DownloadError extends Error {
    readonly code: DownloadErrorCode;
    readonly cause?: unknown | undefined;
    /**
     * @param code - stable failure code.
     * @param message - human-readable detail; never contains secrets.
     * @param cause - underlying failure, when one raised this error.
     */
    constructor(code: DownloadErrorCode, message: string, cause?: unknown | undefined);
}
/** One file of a bundle, as the manifest lists it. */
export interface ManifestFile {
    /** Bundle-relative location, always with forward slashes. */
    path: string;
    /** Flat release asset name carrying this file. */
    asset: string;
    /** Exact byte length. */
    size: number;
    /** Lower-case hex sha256 of the bytes. */
    sha256: string;
}
/** Voice advertised by the bundle manifest. */
export interface ManifestVoice {
    /** Voice id, as `--voice` accepts it. */
    id: string;
    /** Language tag the export recorded. */
    language?: string;
}
/** Parsed and validated bundle manifest. */
export interface BundleManifest {
    /** Manifest format version, equal to {@link MANIFEST_FORMAT_VERSION}. */
    formatVersion: number;
    /** Bundle version recorded by the exporter. */
    bundleVersion: string;
    /** Model identity recorded by the exporter. */
    modelId: string;
    /** Voices the bundle offers. */
    voices: ManifestVoice[];
    /** Files that make up the bundle. */
    files: ManifestFile[];
}
/** Where the downloader takes a bundle from. */
export interface BundleSource {
    /** Base URL of the release assets, without a trailing slash. */
    base: URL;
}
/** Inputs of one planning pass. */
export interface PlanOptions {
    /** Destination directory, as the engine will read it. */
    destination: string;
    /** Staging directory for this run. */
    staging: string;
}
/** One file that must be transferred. */
export interface PlanFetch {
    /** File to fetch. */
    file: ManifestFile;
    /** Byte offset to resume from, or zero for a fresh transfer. */
    offset: number;
}
/** Work the planner derived from the manifest and the disk state. */
export interface DownloadPlan {
    /** Files already valid in the destination; nothing to do. */
    skip: ManifestFile[];
    /** Files already valid in the staging directory; only promotion is needed. */
    reuse: ManifestFile[];
    /** Files to transfer, with their resume offsets. */
    fetch: PlanFetch[];
    /** Total bytes the transfer phase will request. */
    bytesToFetch: number;
}
/** Progress counters reported while a file streams. */
export interface TransferProgress {
    /** Bytes appended to the file that is currently streaming. */
    delta: number;
}
/** One transfer request. */
export interface TransferOptions {
    /** Absolute URL of the asset. */
    url: URL;
    /** Final staged path of the file. */
    destination: string;
    /** Expected byte length. */
    size: number;
    /** Expected lower-case hex sha256. */
    sha256: string;
    /** Byte offset to resume from. */
    offset: number;
    /** Cancels the request; the partial file stays on disk. */
    signal?: AbortSignal | undefined;
    /** Called after every chunk is written. */
    onProgress?: (progress: TransferProgress) => void;
}
/** Phase the downloader is in. */
export type DownloadPhase = 'manifest' | 'download' | 'verify' | 'install';
/** Result of one installed-bundle probe. */
export interface InstalledBundle {
    /** Whether a manifest is readable at the destination. */
    present: boolean;
    /** Whether the manifest parsed into the accepted format. */
    valid: boolean;
    /** Destination the probe read. */
    path: string;
    /** Bundle version from the manifest, when readable. */
    bundleVersion?: string;
    /** Model identity from the manifest, when readable. */
    modelId?: string;
    /** Voice ids from the manifest, when readable. */
    voices?: string[];
}
/** Component one download task installs. */
export type BundleComponent = 'teratts' | 'gigaedge' | 'accent';
/** Result of one installed-accent probe. */
export interface AccentInstalled {
    /** Whether the component directory exists at all. */
    present: boolean;
    /** Whether a complete variant the engine can load is on disk. */
    valid: boolean;
    /** Component directory the probe read. */
    path: string;
    /** Installed variant id, when a complete variant was found. */
    variant?: AccentVariant;
}
/** Snapshot the status route serves. */
export interface BundleSnapshot {
    /** Lifecycle position: no task, a live task, or the last failure. */
    state: 'idle' | 'running' | 'failed';
    /** Component the live task (or the last failure) belongs to. */
    component?: BundleComponent;
    /** Accent variant the task installs, for accent tasks. */
    variant?: string;
    /** Current phase, while a task is live. */
    phase?: DownloadPhase;
    /** One-based index of the file being handled. */
    fileIndex?: number;
    /** Number of files in the plan's transfer set. */
    fileCount?: number;
    /** Bundle-relative path of the file being handled. */
    currentFile?: string;
    /** Bytes transferred so far in the transfer phase. */
    bytesDone?: number;
    /** Bytes the transfer phase will move in total. */
    bytesTotal?: number;
    /** Recent throughput estimate, in bytes per second. */
    bytesPerSecond?: number;
    /** State of the bundle already on disk. */
    installed: InstalledBundle;
    /** State of the optional accent component already on disk. */
    accent: AccentInstalled;
    /** Last failure, cleared when a new task starts. */
    error?: {
        code: DownloadErrorCode;
        message: string;
    };
    /** Set when the requested component configuration is already installed. */
    alreadyInstalled?: boolean;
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
export declare function resolveSource(configured: string, fallback?: string): BundleSource;
/**
 * Validate and normalize a manifest payload.
 * @param raw - parsed JSON of `manifest.json`.
 * @param expectedTag - release tag the caller expected, named in the mismatch message.
 * @returns the manifest with normalized fields.
 * @throws DownloadError when the format version or a file entry is invalid.
 */
export declare function parseManifest(input: unknown, expectedTag?: string): BundleManifest;
/**
 * Validate the `files` array.
 * @param raw - value of the manifest's `files` field.
 * @returns the normalized files.
 */
export declare function parseFiles(raw: unknown, label?: string): ManifestFile[];
/**
 * Fetch one manifest document without interpreting it.
 *
 * The two components have different schemas, so reading the bytes and naming
 * the release stays here; each parser decides what the document must contain.
 * @param source - resolved bundle source.
 * @param signal - cancels the request.
 * @returns the raw bytes and the parsed JSON document.
 */
export declare function fetchManifestDocument(source: BundleSource, signal?: AbortSignal | undefined): Promise<{
    bytes: Uint8Array;
    raw: unknown;
}>;
/**
 * Fetch and validate the TeraTTSv2 bundle manifest.
 * @param source - resolved bundle source.
 * @param signal - cancels the request.
 * @returns the raw bytes (promoted to the destination as-is) and the manifest.
 */
export declare function fetchManifest(source: BundleSource, signal?: AbortSignal | undefined, expectedTag?: string): Promise<{
    bytes: Uint8Array;
    manifest: BundleManifest;
}>;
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
export declare function planDownload(manifest: {
    files: ManifestFile[];
}, options: PlanOptions): Promise<DownloadPlan>;
/**
 * Whether a file exists with the recorded size and digest.
 * @param path - absolute file path.
 * @param file - manifest entry it must match.
 * @returns true when both checks pass.
 */
export declare function matchesFile(path: string, file: ManifestFile): Promise<boolean>;
/**
 * Hash a file with sha256.
 * @param path - absolute file path.
 * @returns lower-case hex digest.
 */
export declare function hashFile(path: string): Promise<string>;
/**
 * Move one file from the source into the staging directory, verifying it.
 *
 * Resumes from the given offset with a range request; a server that ignores
 * the range forces a restart of that file. The digest is computed over the
 * bytes on disk, including a resumed prefix, so a corrupted prefix is caught
 * before the file is accepted.
 * @param options - transfer request.
 */
export declare function transferFile(options: TransferOptions): Promise<void>;
/**
 * Whether an unknown error is an abort.
 * @param error - caught value.
 * @returns true for an `AbortError`.
 */
export declare function isAbort(error: unknown): boolean;
/**
 * Promote a fully staged bundle into the destination.
 *
 * Files are renamed into place and `manifest.json` goes last, so a reader sees
 * either the previous bundle or the complete new one.
 * @param options - manifest, raw manifest bytes and the two directories.
 */
export declare function promoteBundle(options: {
    manifest: BundleManifest;
    manifestBytes: Uint8Array;
    staging: string;
    destination: string;
}): Promise<void>;
/**
 * Read the installed bundle summary.
 * @param destination - bundle directory the engine uses.
 * @returns the probe result; never throws.
 */
export declare function installedBundle(destination: string): Promise<InstalledBundle>;
/**
 * Whether a path exists.
 * @param path - absolute path.
 * @returns true when a stat succeeds.
 */
export declare function pathExists(path: string): Promise<boolean>;
/**
 * Free bytes on the filesystem that holds a path.
 *
 * Walks up to the nearest existing ancestor so a not-yet-created destination
 * still gets a real answer.
 * @param path - absolute path.
 * @returns free bytes, or undefined when the platform cannot tell.
 */
export declare function freeBytes(path: string): Promise<number | undefined>;
