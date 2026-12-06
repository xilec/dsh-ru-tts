import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
/**
 * The session speech dock: one full-width row above the composer.
 *
 * It is the only player surface. It stays mounted while the transcript scrolls
 * or a message row is virtualized, identifies the answer being played and moves
 * through the session's answer queue without closing on outside clicks.
 * @module dsh-ru-tts/client/SpeechDock
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconCloseOutlineRegular, IconRightUpOutlineRegular, Tooltip, } from '@deepseek-ai/dsh-client-ui-primitives';
import { selectedModelOf, speechQueue } from "./chat-text.js";
import { errorKeyForCode } from "./SpeakAction.js";
import { PlayerBar } from "./PlayerBar.js";
import { usePlayerPrefs } from "./player-prefs.js";
import { speechSession } from "./speech-session.js";
/** Render the dock while a session has a take. */
export function SpeechDock({ sessionId, useChat, useProjection, t }) {
    const session = useSyncExternalStore(speechSession.subscribe, speechSession.getState, speechSession.getState);
    const chat = useChat(snapshot => snapshot);
    const selectedModel = useProjection('modelSelection', selectedModelOf);
    const { rate, volume, setRate, setVolume } = usePlayerPrefs();
    const [jumpHint, setJumpHint] = useState(null);
    useEffect(() => { speechSession.syncSession(sessionId); }, [sessionId]);
    useEffect(() => { speechSession.setEntries(speechQueue(chat, selectedModel)); }, [chat, selectedModel]);
    useEffect(() => { speechSession.setRate(rate); }, [rate]);
    useEffect(() => { speechSession.setVolume(volume); }, [volume]);
    useEffect(() => {
        const close = () => { speechSession.closeAll(); };
        window.addEventListener('pagehide', close);
        return () => { window.removeEventListener('pagehide', close); };
    }, []);
    if (session.activeId === null || session.player === null)
        return null;
    const index = session.entries.findIndex(entry => entry.messageId === session.activeId);
    const entry = session.entries[index];
    if (entry === undefined)
        return null;
    const labels = {
        play: t('play'), pause: t('pause'), progress: t('progress'), rate: t('rate'),
        volume: t('volume'), mute: t('mute'), unmute: t('unmute'),
    };
    const jump = () => {
        const nodes = document.querySelectorAll('[data-ru-tts-message]');
        const target = [...nodes].find(node => node.dataset.ruTtsMessage === entry.messageId);
        if (target === undefined) {
            setJumpHint(t('jumpMissing'));
            return;
        }
        setJumpHint(null);
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('ru-tts-jumpTarget');
        window.setTimeout(() => { target.classList.remove('ru-tts-jumpTarget'); }, 1200);
    };
    return (_jsxs("div", { className: "ru-tts-dock", "data-ru-tts-dock": "", "data-ru-tts-status": session.player.status, "data-ru-tts-current": session.player.currentTime.toFixed(3), "data-ru-tts-duration": session.player.duration.toFixed(3), "data-ru-tts-buffered": session.player.buffered.toFixed(3), "data-ru-tts-index": String(index + 1), "data-ru-tts-count": String(session.entries.length), "data-ru-tts-rate": rate.toFixed(1), "data-ru-tts-muted": String(session.muted), children: [_jsxs("div", { className: "ru-tts-dockIdentity", children: [_jsxs("span", { className: "ru-tts-dockOrdinal", children: [t('answer'), " ", index + 1, " ", t('of'), " ", session.entries.length] }), _jsx("span", { className: "ru-tts-dockExcerpt", title: entry.text, children: entry.excerpt }), _jsxs("div", { className: "ru-tts-dockActions", children: [_jsxs("span", { className: "ru-tts-dockBuffering", role: "status", "aria-live": "polite", children: [session.player.buffering
                                        ? (_jsx(Tooltip, { label: t('bufferingHint'), side: "top", delayMs: 200, portal: true, children: _jsx("span", { className: "ru-tts-bufferingSpinner", "aria-hidden": "true" }) }))
                                        : null, _jsx("span", { className: "ru-tts-visuallyHidden", children: session.player.buffering ? t('bufferingHint') : '' })] }), _jsx(Tooltip, { label: t('previous'), side: "top", delayMs: 200, portal: true, children: _jsx("button", { type: "button", className: "ru-tts-dockAction", "aria-label": t('previous'), disabled: index <= 0, onClick: () => { speechSession.previous(); }, children: _jsx(IconChevronLeftOutlineRegular, { size: 14 }) }) }), _jsx(Tooltip, { label: t('next'), side: "top", delayMs: 200, portal: true, children: _jsx("button", { type: "button", className: "ru-tts-dockAction", "aria-label": t('next'), disabled: index >= session.entries.length - 1, onClick: () => { speechSession.next(); }, children: _jsx(IconChevronRightOutlineRegular, { size: 14 }) }) }), _jsx(Tooltip, { label: t('jump'), side: "top", delayMs: 200, portal: true, children: _jsx("button", { type: "button", className: "ru-tts-dockAction", "aria-label": t('jump'), onClick: jump, children: _jsx(IconRightUpOutlineRegular, { size: 14 }) }) }), _jsx("button", { type: "button", className: "ru-tts-dockClose", "aria-label": t('close'), title: t('close'), onClick: () => { speechSession.closeAll(); }, children: _jsx(IconCloseOutlineRegular, { size: 14 }) })] })] }), _jsx(PlayerBar, { state: {
                    playing: session.player.playing,
                    currentTime: session.player.currentTime,
                    duration: session.player.duration,
                }, buffered: session.player.buffered, rate: rate, volume: volume, muted: session.muted, onToggle: () => { speechSession.toggle(); }, onSeek: seconds => { speechSession.seek(seconds); }, onRateChange: setRate, onVolumeChange: setVolume, onMuteToggle: () => { speechSession.toggleMuted(); }, labels: labels }), session.failure === null ? null : (_jsx("div", { className: "ru-tts-dockError", role: "alert", title: session.failure.message, children: t(errorKeyForCode(session.failure.code)) })), jumpHint === null ? null : _jsx("div", { className: "ru-tts-dockHint", children: jumpHint })] }));
}
//# sourceMappingURL=SpeechDock.js.map