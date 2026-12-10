/**
 * The plugin's configuration card in `plugins.bundle.config`: engine paths,
 * the model voice map, reading playback, the pronunciation dictionary, the
 * bundle download control and an audition sample. The platform's SettingsForm
 * provides the frame and the save semantics.
 * @module dsh-ru-tts/client/BundleConfigCard
 */
import type { BundleConfigCardProps } from './slots.ts';
/** Render the card's form and its audition block. */
export declare function BundleConfigCard({ view, useForm, edit, resetField, save, acceptedEngine, discard, synthesize, listModels, savedVoiceFor, clearCache, t, }: BundleConfigCardProps): import("react").JSX.Element | null;
