import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The one action contributed to each finalized assistant message: synthesize
 * the message through the Host route and play the returned WAV. There is no
 * dock and no visible player — only the action button and its state.
 * @module dsh-ru-tts/client/SpeakAction
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconLoadingOutlineRegular, IconWarningTriangleOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { speakableTextFor } from "./chat-text.js";
import { TtsClientError } from "./api.js";
import { SpeakerIcon } from "./SpeakerIcon.js";
/** Map a stable failure code onto localized copy. */
export function errorKeyFor(failure) {
    if (failure === 'empty')
        return 'emptyText';
    switch (failure.code) {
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
    const [phase, setPhase] = useState('idle');
    const [failure, setFailure] = useState(null);
    const audio = useRef(null);
    const url = useRef(null);
    useEffect(() => () => {
        audio.current?.pause();
        if (url.current !== null)
            URL.revokeObjectURL(url.current);
    }, []);
    const onClick = useCallback(() => {
        if (phase === 'loading')
            return;
        if (audio.current !== null) {
            if (audio.current.paused) {
                void audio.current.play().then(() => setPhase('playing'), () => setPhase('idle'));
            }
            else {
                audio.current.pause();
                setPhase('idle');
            }
            return;
        }
        if (text === undefined || text.trim() === '') {
            setFailure('empty');
            return;
        }
        setPhase('loading');
        setFailure(null);
        void synthesize({ text }).then((blob) => {
            const next = URL.createObjectURL(blob);
            url.current = next;
            const element = new Audio(next);
            audio.current = element;
            element.onended = () => setPhase('idle');
            // A first synthesis loads a cold model, so the cached status is stale.
            ensureStatus();
            return element.play();
        }).then(() => {
            setPhase('playing');
        }).catch((error) => {
            setPhase('error');
            setFailure(error instanceof TtsClientError ? error : new TtsClientError('generic', String(error)));
        });
    }, [ensureStatus, phase, synthesize, text]);
    const label = phase === 'loading' ? t('synthesizing') : phase === 'playing' ? t('stop') : t('speak');
    const message = failure === null ? null : t(errorKeyFor(failure));
    return (_jsxs("span", { className: "ru-tts-root", children: [_jsx(Tooltip, { label: label, side: "bottom", children: _jsx("button", { type: "button", className: "ru-tts-button", "aria-label": label, "aria-pressed": phase === 'playing', "data-action-ongoing": phase === 'loading' ? '' : undefined, onClick: onClick, onMouseEnter: ensureStatus, onFocus: ensureStatus, children: phase === 'loading'
                        ? _jsx(IconLoadingOutlineRegular, { size: 15 })
                        : _jsx(SpeakerIcon, { size: 15 }) }) }), message === null
                ? null
                : (_jsx(Tooltip, { label: message, side: "bottom", children: _jsx("span", { className: "ru-tts-failure", role: "img", "aria-label": message, children: _jsx(IconWarningTriangleOutlineRegular, { size: 14 }) }) }))] }));
}
//# sourceMappingURL=SpeakAction.js.map