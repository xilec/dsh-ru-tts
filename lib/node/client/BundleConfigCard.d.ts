/**
 * The plugin's configuration card in `plugins.bundle.config`: engine paths,
 * budgets, the bundle release URL, audition, Save/Discard, a status banner and
 * the model-bundle download control. The platform's SettingsForm provides the
 * frame and the save semantics.
 * @module dsh-ru-tts/client/BundleConfigCard
 */
import type { BundleConfigCardProps } from './slots.ts';
/** Render the card's form. */
export declare function BundleConfigCard({ view, useForm, edit, resetField, save, discard, synthesize, t, }: BundleConfigCardProps): import("react").JSX.Element | null;
