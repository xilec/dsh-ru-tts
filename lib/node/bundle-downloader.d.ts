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
import type { BundleComponent, BundleSnapshot } from './download.ts';
import type { TtsEngine } from './settings.ts';
/** How the downloader learns its inputs on every call. */
export interface BundleDownloaderOptions {
    /** Destination directory, resolved from the live settings. */
    destination: () => string;
    /** Diagnostic sink; failures of the log itself must not reach the caller. */
    log?: ((message: string) => void) | undefined;
    /** Selected engine, resolved from the live settings. */
    engine: () => TtsEngine;
    /** Configured bundle source URL, resolved from the live settings. */
    source: () => string;
    /** Configured accent source URL, resolved from the live settings. */
    accentSource: () => string;
    /** Configured accent variant, resolved from the live settings. */
    accentVariant: () => string;
    /**
     * Called after a component was installed, so the Host can drop a warmed
     * engine that still holds the previous bundle or accent variant.
     */
    onInstalled?: ((component: BundleComponent) => void) | undefined;
}
/** Which component a start request installs. */
export interface StartBundleOptions {
    /** Component to install; defaults to the TeraTTSv2 bundle. */
    component?: BundleComponent;
    /** Accent variant id; blank uses the configured variant. */
    variant?: string;
}
/** One download task, from the manifest fetch to the installed component. */
export declare class BundleDownloader {
    #private;
    private readonly options;
    /**
     * @param options - callbacks resolving the live destination, sources and
     *   accent variant.
     */
    constructor(options: BundleDownloaderOptions);
    /**
     * Snapshot for the status route.
     * @returns the current state plus the installed-component probes.
     */
    status(): Promise<BundleSnapshot>;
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
    start(options?: StartBundleOptions): Promise<BundleSnapshot>;
    /**
     * Abort the running task; the staging directory stays for the next attempt.
     * @throws DownloadError `bundle-busy` when no task is running.
     */
    cancel(): Promise<void>;
}
