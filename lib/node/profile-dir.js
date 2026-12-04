/**
 * Profile-aware data directories. The Host process knows the active profile
 * from the environment, its argv, or the plugin's install location.
 * @module dsh-ru-tts/profile-dir
 */
import fs from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
/** DSH home: the environment override or the legacy default. */
export function dshHome() {
    return (process.env.DSH_HOME ?? '').trim() || join(homedir(), '.dsh');
}
function valid(name) {
    const value = String(name ?? '').trim();
    if (value === '' || value.startsWith('.') || value.includes('..'))
        return '';
    if (/[\\/:*?"<>|]/.test(value))
        return '';
    return fs.existsSync(join(dshHome(), 'profiles', value)) ? value : '';
}
function fromArgv(argv) {
    for (let index = 0; index < argv.length; index += 1) {
        const arg = String(argv[index] ?? '');
        if (arg === '--profile')
            return valid(argv[index + 1]);
        if (arg.startsWith('--profile='))
            return valid(arg.slice('--profile='.length));
        if (index === 0 && arg !== '' && !arg.startsWith('-') && arg !== 'plugin')
            return valid(arg);
    }
    return '';
}
function fromModule(moduleUrl) {
    try {
        const profiles = resolve(join(dshHome(), 'profiles'));
        let dir = dirname(fileURLToPath(moduleUrl));
        for (;;) {
            const parent = dirname(dir);
            if (parent === dir)
                return '';
            if (resolve(parent) === profiles)
                return valid(basename(dir));
            dir = parent;
        }
    }
    catch {
        return '';
    }
}
/** The active profile name, or an empty string for a legacy global home. */
export function detectProfileName() {
    return valid(process.env.DSH_PROFILE) || fromArgv(process.argv.slice(2)) || fromModule(import.meta.url);
}
/** Profile-scoped directory, or undefined when no profile is active. */
export function profileScopedDefault(dir) {
    const name = detectProfileName();
    return name === '' ? undefined : join(dshHome(), 'profiles', name, dir);
}
//# sourceMappingURL=profile-dir.js.map