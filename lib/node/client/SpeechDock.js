import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The session speech dock: one full-width row above the composer.
 *
 * It is the only player surface. It stays mounted while the transcript scrolls
 * or a message row is virtualized, identifies the answer being played and moves
 * through the session's answer queue without closing on outside clicks.
 * @module dsh-ru-tts/client/SpeechDock
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconCloseOutlineRegular, IconRightUpOutlineRegular, Tooltip, } from '@deepseek-ai/dsh-client-ui-primitives';
import { selectedModelOf, speechQueue } from "./chat-text.js";
import { errorKeyForCode } from "./SpeakAction.js";
import { PlayerBar } from "./PlayerBar.js";
import { usePlayerPrefs } from "./player-prefs.js";
import { speechSession } from "./speech-session.js";
/** The seat the composer chain renders its fallback and elected takeovers in. */
const COMPOSER_SEAT = '[data-composer-seat]';
/**
 * Place the dock in its own slot, or in the visible composer seat while a
 * composer takeover hides that slot.
 *
 * The composer chain keeps an elected takeover's fallback mounted but
 * `display: none`, so the dock slot has no layout while a question or an
 * approval replaces the composer. Playback must stay controllable, so this
 * wrapper watches its own layout and portals the same card into the seat,
 * above the takeover. When the host lays out again the card returns to its
 * slot, keeping one player surface either way.
 *
 * Both markers are DSH internals rather than a published API; the browser
 * suite is the canary that notices a rename when the DSH pin moves.
 * @param props - the dock card.
 * @returns the card in its own slot or in the composer seat.
 */
function DockSeat({ children }) {
    const hostRef = useRef(null);
    const floatingRef = useRef(null);
    const [seat, setSeat] = useState(null);
    const measure = useCallback(() => {
        const host = hostRef.current;
        if (host === null)
            return;
        // The slot host has no layout exactly while the chain hides its fallback.
        const target = host.getClientRects().length === 0
            ? host.closest(COMPOSER_SEAT)
            : null;
        setSeat(current => current === target ? current : target);
    }, []);
    useLayoutEffect(() => { measure(); }, [measure]);
    useLayoutEffect(() => {
        // `createPortal` appends; lead with the player so the seat's tab order
        // matches its visual order (the seat is a flex column).
        const floating = floatingRef.current;
        const parent = floating?.parentElement ?? null;
        if (floating !== null && parent !== null && parent.firstElementChild !== floating) {
            parent.insertBefore(floating, parent.firstElementChild);
        }
    });
    useEffect(() => {
        let frame = null;
        const schedule = () => {
            if (frame !== null)
                return;
            frame = window.requestAnimationFrame(() => {
                frame = null;
                measure();
            });
        };
        const observer = new MutationObserver(records => {
            const host = hostRef.current;
            if (host === null)
                return;
            // Only an ancestor of the slot can hide it: the chain wrapper switches
            // `display` on the fallback above the host. Everything else — including
            // the player's own progress variables — must not force a layout read.
            if (records.some(record => record.target instanceof Element && record.target.contains(host))) {
                schedule();
            }
        });
        observer.observe(document.body, {
            attributes: true, subtree: true, attributeFilter: ['style', 'hidden'],
        });
        window.addEventListener('resize', schedule);
        schedule();
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', schedule);
            if (frame !== null)
                window.cancelAnimationFrame(frame);
        };
    }, [measure]);
    if (seat === null)
        return _jsx("div", { ref: hostRef, className: "ru-tts-dockHost", children: children });
    return (_jsxs(_Fragment, { children: [_jsx("div", { ref: hostRef, className: "ru-tts-dockHost" }), createPortal(_jsx("div", { ref: floatingRef, className: "ru-tts-dockHost ru-tts-dockHostTakeover", children: children }), seat)] }));
}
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
    /** @returns the mounted markup of the playing answer, or undefined. */
    const answerNode = () => {
        const nodes = document.querySelectorAll('[data-ru-tts-message]');
        return [...nodes].find(node => node.dataset.ruTtsMessage === entry.messageId);
    };
    const flashAnswer = (target) => {
        target.classList.add('ru-tts-jumpTarget');
        window.setTimeout(() => { target.classList.remove('ru-tts-jumpTarget'); }, 1200);
    };
    const jump = () => {
        const target = answerNode();
        if (target === undefined) {
            setJumpHint(t('jumpMissing'));
            return;
        }
        setJumpHint(null);
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        flashAnswer(target);
    };
    // CSS Custom Highlight is the only paint that survives a re-render; on a
    // platform without it the same button keeps the one-shot jump behaviour.
    const canHighlight = speechSession.highlightSupported();
    const highlightState = canHighlight ? (session.highlight ? 'on' : 'off') : 'unavailable';
    const highlightLabel = canHighlight
        ? (session.highlight ? t('stopHighlight') : t('highlight'))
        : t('highlightUnavailable');
    const toggleHighlight = () => {
        const on = !session.highlight;
        speechSession.setHighlight(on);
        if (!on)
            return;
        const target = answerNode();
        if (target === undefined) {
            setJumpHint(t('jumpMissing'));
            return;
        }
        setJumpHint(null);
        // No word is painted yet (no timings, past the last word, or the row just
        // moved): keep the pre-highlight feedback so the press stays visible.
        if (speechSession.highlightPainted()) {
            speechSession.scrollToCurrentWord();
        }
        else {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            flashAnswer(target);
        }
    };
    const card = (_jsxs("div", { className: "ru-tts-dock", "data-ru-tts-dock": "", "data-ru-tts-status": session.player.status, "data-ru-tts-current": session.player.currentTime.toFixed(3), "data-ru-tts-duration": session.player.duration.toFixed(3), "data-ru-tts-buffered": session.player.buffered.toFixed(3), "data-ru-tts-index": String(index + 1), "data-ru-tts-count": String(session.entries.length), "data-ru-tts-rate": rate.toFixed(1), "data-ru-tts-muted": String(session.muted), "data-ru-tts-highlight": highlightState, children: [_jsxs("div", { className: "ru-tts-dockIdentity", children: [_jsxs("span", { className: "ru-tts-dockOrdinal", children: [t('answer'), " ", index + 1, " ", t('of'), " ", session.entries.length] }), _jsx("span", { className: "ru-tts-dockExcerpt", title: entry.text, children: entry.excerpt }), _jsxs("div", { className: "ru-tts-dockActions", children: [_jsxs("span", { className: "ru-tts-dockBuffering", role: "status", "aria-live": "polite", children: [session.player.buffering
                                        ? (_jsx(Tooltip, { label: t('bufferingHint'), side: "top", delayMs: 200, portal: true, children: _jsx("span", { className: "ru-tts-bufferingSpinner", "aria-hidden": "true" }) }))
                                        : null, _jsx("span", { className: "ru-tts-visuallyHidden", children: session.player.buffering ? t('bufferingHint') : '' })] }), _jsx(Tooltip, { label: t('previous'), side: "top", delayMs: 200, portal: true, children: _jsx("button", { type: "button", className: "ru-tts-dockAction", "aria-label": t('previous'), disabled: index <= 0, onClick: () => { speechSession.previous(); }, children: _jsx(IconChevronLeftOutlineRegular, { size: 14 }) }) }), _jsx(Tooltip, { label: t('next'), side: "top", delayMs: 200, portal: true, children: _jsx("button", { type: "button", className: "ru-tts-dockAction", "aria-label": t('next'), disabled: index >= session.entries.length - 1, onClick: () => { speechSession.next(); }, children: _jsx(IconChevronRightOutlineRegular, { size: 14 }) }) }), _jsx(Tooltip, { label: highlightLabel, side: "top", delayMs: 200, portal: true, children: _jsx("button", { type: "button", className: "ru-tts-dockAction", "aria-label": highlightLabel, "aria-pressed": canHighlight ? session.highlight : undefined, "data-ru-tts-highlight-toggle": "", onClick: canHighlight ? toggleHighlight : jump, children: _jsx(IconRightUpOutlineRegular, { size: 14 }) }) }), _jsx("button", { type: "button", className: "ru-tts-dockClose", "aria-label": t('close'), title: t('close'), onClick: () => { speechSession.closeAll(); }, children: _jsx(IconCloseOutlineRegular, { size: 14 }) })] })] }), _jsx(PlayerBar, { state: {
                    playing: session.player.playing,
                    currentTime: session.player.currentTime,
                    duration: session.player.duration,
                }, buffered: session.player.buffered, rate: rate, volume: volume, muted: session.muted, onToggle: () => { speechSession.toggle(); }, onSeek: seconds => { speechSession.seek(seconds); }, onRateChange: setRate, onVolumeChange: setVolume, onMuteToggle: () => { speechSession.toggleMuted(); }, labels: labels }), session.failure === null ? null : (_jsx("div", { className: "ru-tts-dockError", role: "alert", title: session.failure.message, children: t(errorKeyForCode(session.failure.code)) })), jumpHint === null ? null : _jsx("div", { className: "ru-tts-dockHint", children: jumpHint })] }));
    return _jsx(DockSeat, { children: card });
}
//# sourceMappingURL=SpeechDock.js.map