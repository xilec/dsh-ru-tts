import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The speak entry on a finalized assistant message.
 *
 * The entry owns no audio: it registers the message with the session store and
 * starts the take in the dock, so the player survives this row unmounting.
 * @module dsh-ru-tts/client/SpeakAction
 */
import { useSyncExternalStore } from 'react';
import { IconLoadingOutlineRegular, IconWarningTriangleOutlineRegular, Tooltip, } from '@deepseek-ai/dsh-client-ui-primitives';
import { selectedModelOf, speakableTextFor, speechModelFor } from "./chat-text.js";
import { speechSession } from "./speech-session.js";
import { SpeakerIcon } from "./SpeakerIcon.js";
/** @param code - stable failure code, or `empty` for a text-less message. */
export function errorKeyForCode(code) {
    if (code === 'empty')
        return 'emptyText';
    switch (code) {
        case 'not-configured':
        case 'bundle-missing':
            return 'error.notReady';
        case 'service-not-found':
        case 'encoder-missing':
        case 'encoder-failed':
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
/** @param failure - a client failure or the text-less sentinel. */
export function errorKeyFor(failure) {
    return errorKeyForCode(failure === 'empty' ? 'empty' : failure.code);
}
/** Render one message's speak control and failure notice. */
export function SpeakAction({ messageId, useChat, useProjection, ensureStatus, t, compact = false, disabled = false, }) {
    const text = useChat(snapshot => speakableTextFor(snapshot, messageId));
    const selectedModel = useProjection('modelSelection', selectedModelOf);
    const model = useChat(snapshot => speechModelFor(snapshot, messageId, selectedModel));
    const session = useSyncExternalStore(speechSession.subscribe, speechSession.getState, speechSession.getState);
    const active = session.activeId === messageId;
    const state = active ? session.player : null;
    const loading = active && state?.status === 'loading';
    const playing = active && state?.playing === true;
    const failed = active && state?.status === 'error';
    const onClick = () => {
        if (disabled || loading)
            return;
        ensureStatus();
        if (active && state !== null) {
            speechSession.toggle();
            return;
        }
        if (text === undefined || text.trim() === '') {
            speechSession.play(messageId);
            return;
        }
        speechSession.play(messageId, text, model === undefined ? {} : { model });
    };
    return (_jsxs("span", { className: compact ? 'ru-tts-startEntry' : 'ru-tts-root', "data-ru-tts-message": messageId, children: [_jsx(Tooltip, { label: t('speak'), side: "bottom", children: _jsx("button", { type: "button", className: compact
                        ? active ? 'ru-tts-startAction ru-tts-startActionActive' : 'ru-tts-startAction'
                        : active ? 'ru-tts-button ru-tts-actionActive' : 'ru-tts-button', "aria-label": t('speak'), "aria-pressed": playing, disabled: loading || disabled, onClick: onClick, onMouseEnter: ensureStatus, onFocus: ensureStatus, children: loading ? _jsx(IconLoadingOutlineRegular, { size: 15 }) : _jsx(SpeakerIcon, { size: 15 }) }) }), failed && state?.errorCode !== undefined && state.errorCode !== null ? (_jsx("span", { className: "ru-tts-failure", role: "img", title: state.error ?? undefined, children: _jsx(IconWarningTriangleOutlineRegular, { size: 14 }) })) : null] }));
}
//# sourceMappingURL=SpeakAction.js.map