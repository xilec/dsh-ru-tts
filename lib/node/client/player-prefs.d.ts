/**
 * Browser-local playback preferences shared by every player on the page.
 *
 * Speed, volume and the current-word highlight are matters of taste, not engine
 * settings: one external store keeps them in step and best-effort `localStorage`
 * keeps them across reloads. A blocked storage only removes persistence, not the
 * controls.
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
    /** Whether the current-word highlight is on whenever a take is shown. */
    highlight: boolean;
}
/** The media-element knobs every player and the audition share. */
export interface PlaybackPrefsTarget {
    volume: number;
    defaultPlaybackRate: number;
    playbackRate: number;
}
/**
 * Apply the shared speed and gain to one media element.
 *
 * A media element resets `playbackRate` to `defaultPlaybackRate` whenever a
 * source is assigned, so both fields are written together.
 * @param target - a media element, or a test double with the same fields.
 * @param prefs - shared playback preferences.
 */
export declare function applyPlaybackPrefs(target: PlaybackPrefsTarget, prefs: Pick<PlayerPrefs, 'rate' | 'volume'>): void;
/** @returns a rate on the 0.1 grid within the accepted range. */
export declare function clampRate(value: number): number;
/** @returns a gain in [0, 1]. */
export declare function clampVolume(value: number): number;
/** Step of the volume control and its wheel adjustment. */
export declare const VOLUME_STEP = 0.05;
/** @param value - current setting; @param direction - wheel up (+1) or down (-1). */
export declare function stepRate(value: number, direction: -1 | 1): number;
/** @param value - current gain; @param direction - wheel up (+1) or down (-1). */
export declare function stepVolume(value: number, direction: -1 | 1): number;
/** The wheel target surface used by `bindWheelAdjust`; a real input satisfies it. */
export interface WheelTarget {
    addEventListener(type: 'wheel', listener: (event: WheelEvent) => void, options: {
        passive: false;
    }): void;
    removeEventListener(type: 'wheel', listener: (event: WheelEvent) => void): void;
}
/**
 * Wheel adjustment must be a non-passive native listener: React's delegated
 * `wheel` handler is passive, so `preventDefault()` there cannot stop the chat
 * from scrolling under the control the operator is adjusting.
 * @returns a disposer that detaches the exact same listener.
 */
export declare function bindWheelAdjust(target: WheelTarget, onStep: (direction: -1 | 1) => void): () => void;
/** @param value - requested rate; clamped to the accepted range. */
export declare function setRate(value: number): void;
/** @param value - requested volume; clamped to [0, 1]. */
export declare function setVolume(value: number): void;
/** @param value - whether the current-word highlight is on for every take. */
export declare function setHighlightPref(value: boolean): void;
/** @returns the shared preferences without a React subscription. */
export declare function readPlayerPrefs(): PlayerPrefs;
/** Read the shared preferences and their setters from a component. */
export declare function usePlayerPrefs(): PlayerPrefs & {
    setRate: (value: number) => void;
    setVolume: (value: number) => void;
    setHighlight: (value: boolean) => void;
};
