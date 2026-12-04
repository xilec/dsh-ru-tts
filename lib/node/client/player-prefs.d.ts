/**
 * Browser-local playback preferences shared by every player on the page.
 *
 * Speed and volume are matters of taste, not engine settings: one external
 * store keeps them in step and best-effort `localStorage` keeps them across
 * reloads. A blocked storage only removes persistence, not the controls.
 * @module dsh-ru-tts/client/player-prefs
 */
/** Slowest accepted playback rate. */
export declare const MIN_RATE = 0.2;
/** Fastest accepted playback rate. */
export declare const MAX_RATE = 3;
/** Step of the rate control and its wheel adjustment. */
export declare const RATE_STEP = 0.1;
/** Current shared preferences. */
export interface PlayerPrefs {
    rate: number;
    volume: number;
}
/** @returns a rate on the 0.1 grid within the accepted range. */
export declare function clampRate(value: number): number;
/** @returns a gain in [0, 1]. */
export declare function clampVolume(value: number): number;
/** @param value - requested rate; clamped to the accepted range. */
export declare function setRate(value: number): void;
/** @param value - requested volume; clamped to [0, 1]. */
export declare function setVolume(value: number): void;
/** Read the shared preferences and their setters from a component. */
export declare function usePlayerPrefs(): PlayerPrefs & {
    setRate: (value: number) => void;
    setVolume: (value: number) => void;
};
