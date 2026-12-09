import { jsx as _jsx } from "react/jsx-runtime";
import { useSyncExternalStore } from 'react';
import { IconLoadingOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { speechSession } from "./speech-session.js";
import { SpeakerIcon } from "./SpeakerIcon.js";
/**
 * Subscribe one control to the session store.
 * @param target - message identity and its speakable text.
 * @param ensureStatus - warms the engine status mirror.
 * @returns the state the button renders and its activation handler.
 */
export function useSpeakControl(target, ensureStatus) {
    const session = useSyncExternalStore(speechSession.subscribe, speechSession.getState, speechSession.getState);
    const active = session.activeId === target.messageId;
    const player = active ? session.player : null;
    const loading = active && player?.status === 'loading';
    const playing = active && player?.playing === true;
    const activate = () => {
        if (loading)
            return;
        ensureStatus();
        if (active && player !== null) {
            speechSession.toggle();
            return;
        }
        if (target.text === undefined || target.text.trim() === '') {
            speechSession.play(target.messageId);
            return;
        }
        speechSession.play(target.messageId, target.text, target.model === undefined ? {} : { model: target.model });
    };
    return { loading, playing, player, warm: ensureStatus, activate };
}
/** The flat speaker button with its tooltip and loading state. */
export function SpeakButton({ control, label, ariaLabel }) {
    return (_jsx(Tooltip, { label: label, side: "bottom", children: _jsx("button", { type: "button", className: "ru-tts-button", "aria-label": ariaLabel ?? label, "aria-pressed": control.playing, disabled: control.loading, onClick: control.activate, onMouseEnter: control.warm, onFocus: control.warm, children: control.loading ? _jsx(IconLoadingOutlineRegular, { size: 15 }) : _jsx(SpeakerIcon, { size: 15 }) }) }));
}
//# sourceMappingURL=speak-control.js.map