/**
 * Configuration card with a guaranteed translation function.
 *
 * The Plugins page owns its own locale wiring for the detail surface, so a
 * card slot cannot rely on the platform-provided `t` reaching our dictionary.
 * This wrapper uses the shipped English copy directly; the dock and speak
 * actions keep using the platform binding.
 * @module dsh-ru-tts/client/CardWithLocale
 */
import type { BundleConfigCardProps } from './slots.ts';
/** Render the card with copy from this plugin's dictionary. */
export declare function CardWithLocale(props: BundleConfigCardProps): import("react").JSX.Element;
