/**
 * Model-bundle downloads. The Host fetches release assets, verifies every
 * file, and promotes the verified directory into place atomically; the page
 * only sees progress snapshots.
 * @module dsh-ru-tts/download
 */
import type { BundleSnapshot } from './settings.ts';
/** Stable failure codes of the downloader. */
export type BundleErrorCode = 'bundle-source-invalid' | 'bundle-manifest-invalid' | 'bundle-component-mismatch' | 'bundle-variant-invalid' | 'bundle-download-failed' | 'bundle-integrity-failed' | 'bundle-disk-space' | 'bundle-busy';
/** Failure carrying a stable code. */
export declare class BundleError extends Error {
    readonly code: BundleErrorCode;
    readonly cause?: unknown | undefined;
    constructor(code: BundleErrorCode, message: string, cause?: unknown | undefined);
}
/** One verified file entry of a bundle manifest. */
export interface ManifestFile {
    path: string;
    asset: string;
    size: number;
    sha256: string;
}
/** Parsed manifest. */
export interface BundleManifest {
    formatVersion: number;
    bundleVersion: string | null;
    voices: string[];
    files: ManifestFile[];
}
/** Downloader options. */
export interface DownloadOptions {
    destination: string;
    source: string;
    log?: ((message: string) => void) | undefined;
}
/** Resolve and validate a release base URL. */
export declare function resolveSource(configured: string): URL;
/**
 * Parse a release manifest, rejecting every unsafe entry before a file is
 * requested. A foreign component names the correct release tag in its message.
 */
export declare function parseManifest(text: string): BundleManifest;
/** One file's plan. */
interface FilePlan {
    entry: ManifestFile;
    action: 'skip' | 'reuse' | 'fetch';
}
/** Decide which files need transfer; valid files are never deleted. */
export declare function planFiles(manifest: BundleManifest, destination: string, staging: string): Promise<FilePlan[]>;
/** Read the installed manifest when present. */
export declare function installedBundle(destination: string): Promise<BundleSnapshot['installed']>;
/** One download task, owned by the bundle manager. */
export declare class BundleManager {
    private readonly destination;
    private readonly source;
    private readonly log;
    private controller;
    private state;
    private phase;
    private progress;
    private failure;
    private task;
    constructor(destination: string, source: string, log?: (message: string) => void);
    /** Snapshot for `GET /api/ru-tts/bundle`. */
    snapshot(): Promise<BundleSnapshot>;
    /** Start a download; throws `bundle-busy` when one is live. */
    start(): void;
    /** Abort the live download. */
    cancel(): boolean;
    private run;
}
/** Get the process-wide manager for a destination/source pair. */
export declare function getBundleManager(destination: string, source: string, log?: (message: string) => void): BundleManager;
export {};
