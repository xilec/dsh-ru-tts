import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The one action contributed to each finalized assistant message: stream the
 * reply through the Host, play the first frames as they arrive and share one
 * session-level player with the other speak entries.
 * @module dsh-ru-tts/client/SpeakAction
 */
import { useCallback, useEffect, useSyncExternalStore, useState } from 'react';
import { IconLoadingOutlineRegular, IconWarningTriangleOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { speakableTextFor } from "./chat-text.js";
import { playSpeech, playerSnapshot, stopSpeech, subscribePlayer, toggleSpeech } from "./player-session.js";
import { SpeakerIcon } from "./SpeakerIcon.js";
/** Map a stable failure code onto localized copy. */
export function errorKeyFor(failure) {
    const code = failure === 'empty' ? 'empty' : typeof failure === 'string' ? failure : failure.code;
    if (code === 'empty')
        return 'emptyText';
    switch (code) {
        case 'not-configured':
        case 'bundle-missing':
            return 'error.notReady';
        case 'service-not-found':
            return 'error.service';
        case 'bad-request':
        case 'text-invalid':
        case 'voice-unknown':
            return 'error.badRequest';
        case 'timeout':
            return 'error.timeout';
        case 'engine-failed':
            return 'error.engine';
        default:
            return 'error.generic';
    }
}
/** Render one assistant message's speak action. */
export function SpeakAction({ messageId, useChat, ensureStatus, synthesize, t }) {
    const text = useChat(snapshot => speakableTextFor(snapshot, messageId));
    const player = useSyncExternalStore(subscribePlayer, playerSnapshot);
    const [empty, setEmpty] = useState(false);
    const mine = player.takeId === messageId;
    const phase = mine ? player.phase : 'idle';
    const busy = phase === 'connecting';
    const playing = phase === 'playing';
    const active = playing || phase === 'paused' || phase === 'ending';
    // The first synthesis may load a cold engine, so the status mirror is stale.
    useEffect(() => {
        if (playing || phase === 'paused')
            ensureStatus();
    }, [ensureStatus, phase, playing]);
    useEffect(() => () => {
        if (playerSnapshot().takeId === messageId)
            stopSpeech();
    }, [messageId]);
    useEffect(() => { setEmpty(false); }, [text]);
    const onClick = useCallback(() => {
        if (busy)
            return;
        if (mine && active) {
            toggleSpeech(messageId);
            return;
        }
        if (text === undefined || text.trim() === '') {
            setEmpty(true);
            return;
        }
        setEmpty(false);
        void playSpeech({ takeId: messageId, request: { text }, fallback: synthesize });
    }, [active, busy, messageId, mine, synthesize, text]);
    const failure = phase === 'error' ? player.code : empty ? 'empty' : null;
    const label = busy ? t('synthesizing') : active ? t('stop') : t('speak');
    const message = failure === null ? null : t(errorKeyFor(failure));
    return (_jsxs("span", { className: "ru-tts-root", children: [_jsx(Tooltip, { label: label, side: "bottom", children: _jsx("button", { type: "button", className: "ru-tts-button", "aria-label": label, "aria-pressed": playing, "data-action-ongoing": busy ? '' : undefined, onClick: onClick, onMouseEnter: ensureStatus, onFocus: ensureStatus, children: busy
                        ? _jsx(IconLoadingOutlineRegular, { size: 15 })
                        : _jsx(SpeakerIcon, { size: 15 }) }) }), message === null
                ? null
                : (_jsx(Tooltip, { label: message, side: "bottom", children: _jsx("span", { className: "ru-tts-failure", role: "img", "aria-label": message, children: _jsx(IconWarningTriangleOutlineRegular, { size: 14 }) }) }))] }));
}
//# sourceMappingURL=SpeakAction.js.map