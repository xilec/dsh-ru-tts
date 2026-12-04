/**
 * Transport row shared by the session dock: play/pause, a seekable progress
 * track with a buffered-ahead band, a played / buffered readout, pitch-safe
 * rate, volume and mute. The track spans the received audio while a take is
 * still growing and the final duration once it ends.
 * @module dsh-ru-tts/client/PlayerBar
 */
/** Copy shown next to the controls. */
export interface PlayerBarLabels {
    play: string;
    pause: string;
    progress: string;
    rate: string;
    volume: string;
    mute: string;
    unmute: string;
    buffered: string;
}
/** What the bar renders. */
export interface PlayerBarState {
    playing: boolean;
    currentTime: number;
    duration: number;
}
/** Props of the transport row. */
export interface PlayerBarProps {
    state: PlayerBarState;
    buffered?: number | undefined;
    buffering?: boolean | undefined;
    rate: number;
    volume: number;
    muted: boolean;
    onToggle(): void;
    onSeek(seconds: number): void;
    onRateChange(rate: number): void;
    onVolumeChange(volume: number): void;
    onMuteToggle(): void;
    labels: PlayerBarLabels;
}
/** Render the dock's transport controls. */
export declare function PlayerBar({ state, buffered, buffering, rate, volume, muted, onToggle, onSeek, onRateChange, onVolumeChange, onMuteToggle, labels, }: PlayerBarProps): import("react").JSX.Element;
