/**
 * Profile-aware data directories. The Host process knows the active profile
 * from the environment, its argv, or the plugin's install location.
 * @module dsh-ru-tts/profile-dir
 */
/** DSH home: the environment override or the legacy default. */
export declare function dshHome(): string;
/** The active profile name, or an empty string for a legacy global home. */
export declare function detectProfileName(): string;
/** Profile-scoped directory, or undefined when no profile is active. */
export declare function profileScopedDefault(dir: string): string | undefined;
