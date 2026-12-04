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
import { RATE_STEP, clampRate } from "./player-prefs.js";
/** @returns seconds as `m:ss` for the readout. */
function time(seconds) {
    const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}
/** Render the dock's transport controls. */
export function PlayerBar({ state, buffered, buffering, rate, volume, muted, onToggle, onSeek, onRateChange, onVolumeChange, onMuteToggle, labels, }) {
    const [rateDraft, setRateDraft] = useState(rate.toFixed(1));
    const rateRef = useRef(null);
    const typing = useRef(false);
    useEffect(() => { if (!typing.current)
        setRateDraft(rate.toFixed(1)); }, [rate]);
    const duration = Math.max(0, state.duration);
    const played = Math.min(duration, Math.max(0, state.currentTime));
    const received = Math.min(duration, Math.max(played, buffered ?? duration));
    const receivedRatio = duration > 0 ? received / duration : 0;
    const playedRatio = duration > 0 ? played / duration : 0;
    const onWheel = (event) => {
        event.preventDefault();
        const step = event.deltaY < 0 ? RATE_STEP : -RATE_STEP;
        onRateChange(clampRate((Number(rateRef.current?.value ?? rate) || rate) + step));
    };
    const commitRate = () => {
        typing.current = false;
        const parsed = Number(rateDraft);
        onRateChange(rateDraft.trim() !== '' && Number.isFinite(parsed) ? parsed : rate);
    };
    return (_jsxs("div", { className: "ru-tts-playerBar", children: [_jsx("button", { type: "button", className: "ru-tts-barAction", "aria-label": state.playing ? labels.pause : labels.play, onClick: onToggle, children: state.playing
                    ? _jsx(IconPauseOutlineRegular, { size: 14 })
                    : _jsx(IconPlayOutlineRegular, { size: 14 }) }), _jsxs("div", { className: "ru-tts-trackWrap", children: [_jsx("input", { type: "range", className: "ru-tts-track", min: 0, max: duration || 1, step: 0.01, value: played, "aria-label": labels.progress, "data-ru-tts-played": played.toFixed(3), "data-ru-tts-buffered": received.toFixed(3), onChange: (event) => { onSeek(Number(event.currentTarget.value)); }, style: {
                            '--ru-tts-played': `${(playedRatio * 100).toFixed(2)}%`,
                            '--ru-tts-received': `${(receivedRatio * 100).toFixed(2)}%`,
                        } }), _jsxs("span", { className: "ru-tts-time", children: [time(played), " / ", time(received), buffering === true ? ` · ${labels.buffered}` : ''] })] }), _jsxs("label", { className: "ru-tts-option", title: labels.rate, children: [_jsx("input", { ref: rateRef, className: "ru-tts-rate", "aria-label": labels.rate, value: rateDraft, onFocus: () => { typing.current = true; }, onBlur: commitRate, onChange: (event) => { setRateDraft(event.currentTarget.value); }, onKeyDown: (event) => { if (event.key === 'Enter')
                            commitRate(); }, onWheel: onWheel }), _jsx("span", { "aria-hidden": "true", children: "\u00D7" })] }), _jsx("button", { type: "button", className: muted ? 'ru-tts-barAction ru-tts-muted' : 'ru-tts-barAction', "aria-label": muted ? labels.unmute : labels.mute, "aria-pressed": muted, onClick: onMuteToggle, children: _jsx(IconSpeakerOutlineRegular, { size: 14 }) }), _jsx("input", { type: "range", className: "ru-tts-volume", min: 0, max: 1, step: 0.01, value: volume, "aria-label": labels.volume, onChange: (event) => { onVolumeChange(Number(event.currentTarget.value)); } })] }));
}
//# sourceMappingURL=PlayerBar.js.map