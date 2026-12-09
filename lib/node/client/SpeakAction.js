import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The speak entry on a finalized assistant message.
 *
 * The entry owns no audio: it registers the message with the session store and
 * starts the take in the dock, so the player survives this row unmounting.
 * @module dsh-ru-tts/client/SpeakAction
 */
import { IconWarningTriangleOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { selectedModelOf, speakableTextFor, speechModelFor } from "./chat-text.js";
import { SpeakButton, useSpeakControl } from "./speak-control.js";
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
export function SpeakAction({ messageId, useChat, useProjection, ensureStatus, t, }) {
    const text = useChat(snapshot => speakableTextFor(snapshot, messageId));
    const selectedModel = useProjection('modelSelection', selectedModelOf);
    const model = useChat(snapshot => speechModelFor(snapshot, messageId, selectedModel));
    const control = useSpeakControl({ messageId, text, model }, ensureStatus);
    const player = control.player;
    return (_jsxs("span", { className: "ru-tts-root", "data-ru-tts-message": messageId, children: [_jsx(SpeakButton, { control: control, label: t('speak') }), player !== null && player.status === 'error' && player.errorCode !== null ? (_jsx("span", { className: "ru-tts-failure", role: "img", title: player.error ?? undefined, children: _jsx(IconWarningTriangleOutlineRegular, { size: 14 }) })) : null] }));
}
//# sourceMappingURL=SpeakAction.js.map