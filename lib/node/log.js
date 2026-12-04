/**
 * Profile-scoped rotating log for sidecar diagnostics and download lifecycle.
 *
 * A write failure must never fail a synthesis, a status read or a download,
 * so every filesystem operation here is contained.
 * @module dsh-ru-tts/log
 */
import { appendFileSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { dshHome, profileScopedDefault } from "./profile-dir.js";
/** Maximum size of the active file before rotation. */
export const LOG_MAX_BYTES = 2 * 1024 * 1024;
/** Number of archived files kept, oldest first. */
export const LOG_KEEP = 3;
/** Resolve the log directory: profile-scoped, else legacy home-level. */
export function resolveLogDir(home = dshHome()) {
    return profileScopedDefault('ru-tts-logs') ?? join(home, 'ru-tts-logs');
}
/** Archive limit files and drop anything older. */
function rotate(path) {
    for (let index = LOG_KEEP - 1; index >= 1; index -= 1) {
        const source = index === 1 ? path : `${path}.${index - 1}`;
        try {
            renameSync(source, `${path}.${index}`);
        }
        catch {
            // A missing archive is nothing to rotate.
        }
    }
    // Remove the overflow copy directly; the loop above never creates it.
    try {
        unlinkSync(`${path}.${LOG_KEEP}`);
    }
    catch { }
}
/**
 * Open (lazily) the rotating log.
 * @param dir - log directory; defaults to the profile-scoped one.
 * @returns a logger whose writes are best-effort.
 */
export function createServiceLog(dir = resolveLogDir()) {
    const path = join(dir, 'service.log');
    return {
        path,
        write(line) {
            try {
                mkdirSync(dirname(path), { recursive: true });
                let size = 0;
                try {
                    size = statSync(path).size;
                }
                catch { }
                if (size + Buffer.byteLength(line, 'utf8') + 32 > LOG_MAX_BYTES)
                    rotate(path);
                const stamp = new Date().toISOString();
                appendFileSync(path, `${stamp} ${line.replace(/\r?\n$/, '')}\n`, 'utf8');
            }
            catch {
                // Diagnostics are optional: a broken target never breaks the caller.
            }
        },
    };
}
/** A no-op logger used when diagnostics are deliberately disabled. */
export const silentLog = { path: '', write: () => undefined };
//# sourceMappingURL=log.js.map