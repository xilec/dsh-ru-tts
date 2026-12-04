/**
 * Profile-scoped rotating log for sidecar diagnostics and download lifecycle.
 *
 * A write failure must never fail a synthesis, a status read or a download,
 * so every filesystem operation here is contained.
 * @module dsh-ru-tts/log
 */
/** Maximum size of the active file before rotation. */
export declare const LOG_MAX_BYTES: number;
/** Number of archived files kept, oldest first. */
export declare const LOG_KEEP = 3;
/** One line-oriented logger. */
export interface ServiceLog {
    /** Append one timestamped line. */
    write(line: string): void;
    /** Path of the active file. */
    readonly path: string;
}
/** Resolve the log directory: profile-scoped, else legacy home-level. */
export declare function resolveLogDir(home?: string): string;
/**
 * Open (lazily) the rotating log.
 * @param dir - log directory; defaults to the profile-scoped one.
 * @returns a logger whose writes are best-effort.
 */
export declare function createServiceLog(dir?: string): ServiceLog;
/** A no-op logger used when diagnostics are deliberately disabled. */
export declare const silentLog: ServiceLog;
