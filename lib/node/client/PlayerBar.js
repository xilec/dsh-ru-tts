import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Transport row shared by the session dock: play/pause, a seekable progress
 * track with a buffered-ahead band, a played / buffered readout, pitch-safe
 * rate, volume and mute. The track spans the received audio while a take is
 * still growing and the final duration once it ends.
 * @module dsh-ru-tts/client/PlayerBar
 */
import { useEffect, useRef, useState } from 'react';
import { IconPauseOutlineRegular, IconPlayOutlineRegular, IconSpeakerOutlineRegular, } from '@deepseek-ai/dsh-client-ui-primitives';
import { MAX_RATE, MIN_RATE, RATE_STEP, bindWheelAdjust, clampRate, stepRate, stepVolume, } from "./player-prefs.js";
/** @returns seconds as `m:ss` for the readout. */
function time(seconds) {
    const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}
/** Render the dock's transport controls. */
export function PlayerBar({ state, buffered, rate, volume, muted, onToggle, onSeek, onRateChange, onVolumeChange, onMuteToggle, labels, }) {
    const [rateDraft, setRateDraft] = useState(rate.toFixed(1));
    const rateRef = useRef(null);
    const volumeRef = useRef(null);
    const typing = useRef(false);
    useEffect(() => { if (!typing.current)
        setRateDraft(rate.toFixed(1)); }, [rate]);
    const duration = Math.max(0, state.duration);
    const played = Math.min(duration, Math.max(0, state.currentTime));
    const received = Math.min(duration, Math.max(played, buffered ?? duration));
    const receivedRatio = duration > 0 ? received / duration : 0;
    const playedRatio = duration > 0 ? played / duration : 0;
    useEffect(() => {
        const onRateStep = (direction) => {
            const current = Number(rateRef.current?.value ?? rate);
            onRateChange(stepRate(Number.isFinite(current) ? current : rate, direction));
        };
        const onVolumeStep = (direction) => {
            const current = Number(volumeRef.current?.value ?? volume);
            onVolumeChange(stepVolume(Number.isFinite(current) ? current : volume, direction));
        };
        const rateInput = rateRef.current;
        const volumeInput = volumeRef.current;
        const offRate = rateInput === null ? () => undefined : bindWheelAdjust(rateInput, onRateStep);
        const offVolume = volumeInput === null ? () => undefined : bindWheelAdjust(volumeInput, onVolumeStep);
        return () => { offRate(); offVolume(); };
    }, [onRateChange, onVolumeChange, rate, volume]);
    const commitRate = () => {
        typing.current = false;
        const parsed = Number(rateDraft);
        onRateChange(rateDraft.trim() !== '' && Number.isFinite(parsed) ? parsed : rate);
    };
    return (_jsxs("div", { className: "ru-tts-playerBar", children: [_jsx("button", { type: "button", className: "ru-tts-barAction ru-tts-barPlay", "aria-label": state.playing ? labels.pause : labels.play, onClick: onToggle, children: state.playing
                    ? _jsx(IconPauseOutlineRegular, { size: 18 })
                    : _jsx(IconPlayOutlineRegular, { size: 18 }) }), _jsxs("div", { className: "ru-tts-trackWrap", children: [_jsx("input", { type: "range", className: "ru-tts-track", min: 0, max: duration || 1, step: 0.01, value: played, "aria-label": labels.progress, "data-ru-tts-played": played.toFixed(3), "data-ru-tts-buffered": received.toFixed(3), onChange: (event) => { onSeek(Number(event.currentTarget.value)); }, style: {
                            '--ru-tts-played': `${(playedRatio * 100).toFixed(2)}%`,
                            '--ru-tts-received': `${(receivedRatio * 100).toFixed(2)}%`,
                        } }), _jsxs("span", { className: "ru-tts-time", children: [time(played), " / ", time(received)] })] }), _jsx("label", { className: "ru-tts-option", title: labels.rate, children: _jsx("input", { ref: rateRef, className: "ru-tts-rate", type: "number", inputMode: "decimal", min: MIN_RATE, max: MAX_RATE, step: RATE_STEP, "aria-label": labels.rate, value: rateDraft, onFocus: () => { typing.current = true; }, onBlur: commitRate, onChange: (event) => {
                        const raw = event.currentTarget.value;
                        setRateDraft(raw);
                        const parsed = Number(raw);
                        // Intermediate out-of-range values ("0", "0.0") stay in the field
                        // until the user leaves it, so typing "0.5" never snaps to "0.2".
                        if (raw.trim() !== '' && Number.isFinite(parsed)
                            && parsed >= MIN_RATE && parsed <= MAX_RATE) {
                            onRateChange(clampRate(parsed));
                        }
                    }, onKeyDown: (event) => { if (event.key === 'Enter')
                        commitRate(); } }) }), _jsx("button", { type: "button", className: muted ? 'ru-tts-barAction ru-tts-muted' : 'ru-tts-barAction', "aria-label": muted ? labels.unmute : labels.mute, "aria-pressed": muted, onClick: onMuteToggle, children: _jsx(IconSpeakerOutlineRegular, { size: 14 }) }), _jsx("input", { ref: volumeRef, type: "range", className: "ru-tts-volume", min: 0, max: 1, step: 0.01, value: volume, "aria-label": labels.volume, onChange: (event) => { onVolumeChange(Number(event.currentTarget.value)); } })] }));
}
//# sourceMappingURL=PlayerBar.js.map