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
import type { AccentVariant, BundleSource, ManifestFile } from './download.ts';
/** One published variant of the accent component. */
export interface AccentVariantEntry {
    /** Variant id: `int8` or `fp32`. */
    id: string;
    /** Total payload size in bytes. */
    size: number;
    /** Files that make up the variant. */
    files: ManifestFile[];
}
/** Parsed and validated `ruaccent-nn` manifest. */
export interface AccentManifest {
    /** Manifest format version, equal to {@link MANIFEST_FORMAT_VERSION}. */
    formatVersion: number;
    /** Component id; always {@link ACCENT_COMPONENT}. */
    component: string;
    /** Variants the release publishes, in manifest order. */
    variants: AccentVariantEntry[];
}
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
/** Where one accent variant lives. */
export interface AccentPaths {
    /** Component directory (`<dirname(bundle)>/ruaccent-nn`). */
    root: string;
    /** Variant directory the engine loads. */
    destination: string;
    /** Staging directory for this variant. */
    staging: string;
}
/**
 * Resolve the accent release source.
 *
 * A blank `accentUrl` falls back to the `ruaccent-nn-v1` tag, not to the
 * bundle source: the two components live in different releases.
 * @param configured - value of the `accentUrl` setting.
 * @returns the normalized source with a trailing slash.
 */
export declare function resolveAccentSource(configured: string): BundleSource;
/**
 * Directory the engine probes for the accent component.
 * @param bundleDir - the TeraTTSv2 bundle directory from the settings.
 * @returns the sibling `ruaccent-nn` directory.
 */
export declare function accentRoot(bundleDir: string): string;
/**
 * Paths one accent variant occupies.
 * @param bundleDir - the TeraTTSv2 bundle directory from the settings.
 * @param variant - variant id to install.
 * @returns the component root plus the variant's destination and staging.
 */
export declare function accentPaths(bundleDir: string, variant: AccentVariant): AccentPaths;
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
export declare function parseAccentManifest(raw: unknown): AccentManifest;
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
export declare function selectAccentVariant(manifest: AccentManifest, requested: string): AccentVariantEntry;
/**
 * Read the installed accent component.
 * @param root - component directory (`<dirname(bundle)>/ruaccent-nn`).
 * @returns the probe result; never throws.
 */
export declare function installedAccent(root: string): Promise<AccentInstalled>;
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
export declare function promoteAccent(options: {
    root: string;
    variant: AccentVariant;
    staging: string;
}): Promise<void>;
