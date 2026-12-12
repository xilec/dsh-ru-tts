import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The document player: one card at the bottom of the right Sidebar.
 *
 * The card is portalled into the open Sidebar panel rather than positioned over
 * the frame, so it spans the panel's full width, follows it in both the docked
 * and the fullscreen presentation, and shares its clipping. While it is mounted
 * the panel reserves its height, so the last line of the document stays above
 * the card instead of behind it.
 * @module dsh-ru-tts/client/DocumentDock
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { IconCloseOutlineRegular, IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { sameDocumentPath } from "./document-config.js";
import { DOCUMENT_CARD_LAYER, clearancePadding, openPanelOf } from "./document-placement.js";
import { documentSpeech } from "./document-speech.js";
import { ensureTtsStatus } from "./status.js";
import { documentStatusKey } from "./document-status.js";
import { voiceLabel, voiceOptions } from "./voice-options.js";
import { PlayerBar } from "./PlayerBar.js";
import { usePlayerPrefs } from "./player-prefs.js";
import { errorKeyForCode } from "./SpeakAction.js";
import { ttsStatusStore } from "./status.js";
/** How long the card waits for the Sidebar it was started into before stopping. */
const PANEL_WAIT_MS = 5000;
/**
 * Render the document card inside the open Sidebar.
 * @param props - localized copy.
 * @returns the portalled card, or nothing while no document take exists.
 */
export function DocumentDock({ t }) {
    const state = useSyncExternalStore(documentSpeech.subscribe, documentSpeech.getState, documentSpeech.getState);
    const status = useSyncExternalStore(ttsStatusStore().subscribe, ttsStatusStore().getSnapshot, ttsStatusStore().getSnapshot);
    const { rate, volume, setRate, setVolume } = usePlayerPrefs();
    const [panel, setPanel] = useState(null);
    const [card, setCard] = useState(null);
    const attached = useRef(false);
    const seen = useRef(false);
    // The card lists the engine's voices; the probe waits for a takeover, so an
    // unused plugin never starts the sidecar.
    const hasDocument = state.document !== null;
    useEffect(() => {
        if (hasDocument)
            void ensureTtsStatus();
    }, [hasDocument]);
    const sessionId = state.document?.sessionId ?? null;
    const documentPath = state.document?.path ?? null;
    useEffect(() => { documentSpeech.setRate(rate); }, [rate]);
    useEffect(() => { documentSpeech.setVolume(volume); }, [volume]);
    // A remembered voice the engine no longer offers is dropped, not requested.
    useEffect(() => {
        const voice = state.voice;
        if (voice === null || status.voices.length === 0)
            return;
        if (!status.voices.some(candidate => candidate.id === voice))
            documentSpeech.setVoice(null);
    }, [status, state.voice]);
    // Follow the Session's panel: resolve now, then on the frame's own changes.
    useEffect(() => {
        if (sessionId === null) {
            setPanel(null);
            return undefined;
        }
        const sync = () => {
            setPanel(current => {
                const next = openPanelOf(sessionId);
                return current === next ? current : next;
            });
        };
        // The document lives in a preview; when that preview is gone the take has
        // no surface left, so it stops. The sensor marks every mounted preview.
        let pending = 0;
        const sensorPresent = () => {
            const identity = documentSpeech.getState().document;
            if (identity === null)
                return false;
            for (const sensor of document.querySelectorAll('[data-ru-tts-document]')) {
                const path = sensor.getAttribute('data-ru-tts-document');
                if (path !== null && sameDocumentPath(path, identity.path))
                    return true;
            }
            return false;
        };
        const check = () => {
            if (pending !== 0)
                return;
            pending = window.setTimeout(() => {
                pending = 0;
                if (!attached.current || documentSpeech.getState().document === null)
                    return;
                if (sensorPresent())
                    seen.current = true;
                else if (seen.current) {
                    // That take is over; a replay from the card is a new one.
                    seen.current = false;
                    documentSpeech.stop();
                }
            }, 300);
        };
        sync();
        const observer = new MutationObserver(() => { sync(); check(); });
        observer.observe(document.body, {
            attributes: true,
            attributeFilter: ['data-sidebar-right-open', 'hidden'],
            childList: true,
            subtree: true,
        });
        return () => {
            observer.disconnect();
            window.clearTimeout(pending);
        };
    }, [sessionId]);
    // Path the attachment flag was last resolved for.
    const attachedFor = useRef(null);
    // A new document has to be seen in a preview before losing one stops the take.
    useEffect(() => { seen.current = false; }, [documentPath]);
    // A closed column takes the surface away, so the audio stops with it. The
    // attachment belongs to the document, and it is resolved here - in the same
    // layout pass as the attach below - because a passive reset would run after it.
    useLayoutEffect(() => {
        if (attachedFor.current !== documentPath) {
            attachedFor.current = documentPath;
            attached.current = false;
        }
        if (panel !== null) {
            attached.current = true;
            return;
        }
        if (!attached.current || state.document === null)
            return;
        attached.current = false;
        documentSpeech.stop();
    }, [panel, state.document, documentPath]);
    // A take started from the file tree waits for the column; never play into nothing.
    useEffect(() => {
        if (panel !== null || state.document === null)
            return undefined;
        const timer = window.setTimeout(() => {
            if (documentSpeech.getState().document !== null && !attached.current)
                documentSpeech.stop();
        }, PANEL_WAIT_MS);
        return () => { window.clearTimeout(timer); };
    }, [panel, state.document]);
    // Reserve the card's height on the panel and restore what was there before.
    useLayoutEffect(() => {
        if (panel === null || card === null)
            return undefined;
        const previous = panel.style.paddingBottom;
        const apply = () => {
            const padding = clearancePadding(card.getBoundingClientRect().height);
            if (panel.style.paddingBottom !== padding)
                panel.style.paddingBottom = padding;
        };
        apply();
        const observer = new ResizeObserver(apply);
        observer.observe(card);
        return () => {
            observer.disconnect();
            panel.style.paddingBottom = previous;
        };
    }, [panel, card]);
    useEffect(() => {
        const leave = () => { documentSpeech.close(); };
        window.addEventListener('pagehide', leave);
        return () => { window.removeEventListener('pagehide', leave); };
    }, []);
    const close = useCallback(() => { documentSpeech.close(); }, []);
    const stop = useCallback(() => { documentSpeech.stop(); }, []);
    const identity = state.document;
    if (identity === null || panel === null)
        return null;
    const player = state.player;
    const labels = {
        play: t('play'), pause: t('pause'), progress: t('progress'), rate: t('rate'),
        volume: t('volume'), mute: t('mute'), unmute: t('unmute'),
    };
    // A remembered voice the bundle no longer offers stays in the state until the
    // list above drops it, so the card never opens on a voice the engine lost.
    const voices = voiceOptions(status.voices, state.voice ?? '');
    return createPortal(_jsxs("div", { ref: setCard, className: "ru-tts-docDock", "data-ru-tts-doc-dock": "", "data-ru-tts-status": player?.status ?? 'idle', "data-ru-tts-current": (player?.currentTime ?? 0).toFixed(3), "data-ru-tts-duration": (player?.duration ?? 0).toFixed(3), "data-ru-tts-buffered": (player?.buffered ?? 0).toFixed(3), "data-ru-tts-selection": String(state.selection), style: { zIndex: DOCUMENT_CARD_LAYER }, children: [_jsxs("div", { className: "ru-tts-docIdentity", children: [_jsx("span", { className: "ru-tts-docTitle", title: identity.path, children: identity.title }), state.selection ? _jsx("span", { className: "ru-tts-docBadge", children: t('docSelection') }) : null, _jsx("span", { className: "ru-tts-docState", role: "status", "aria-live": "polite", children: t(documentStatusKey(state)) }), _jsx("button", { type: "button", className: "ru-tts-dockAction", "aria-label": t('stop'), title: t('stop'), disabled: player === null, onClick: stop, children: _jsx(IconStopFillRegular, { size: 14 }) }), _jsxs("label", { className: "ru-tts-docVoice", children: [_jsx("span", { className: "ru-tts-visuallyHidden", children: t('docVoice') }), _jsxs("select", { className: "ru-tts-docVoiceSelect", value: state.voice ?? '', onChange: event => { documentSpeech.setVoice(event.currentTarget.value === '' ? null : event.currentTarget.value); }, children: [_jsx("option", { value: "", children: t('voiceDefault') }), voices.map(voice => (_jsx("option", { value: voice.id, children: voiceLabel(voice.id, { female: t('voiceLabelFemale'), male: t('voiceLabelMale') }) }, voice.id)))] })] }), state.truncated ? _jsx("span", { className: "ru-tts-docNote", children: t('docTruncated') }) : null, _jsx("button", { type: "button", className: "ru-tts-dockClose", "aria-label": t('close'), title: t('close'), onClick: close, children: _jsx(IconCloseOutlineRegular, { size: 14 }) })] }), _jsx(PlayerBar, { state: {
                    playing: player?.playing ?? false,
                    currentTime: player?.currentTime ?? 0,
                    duration: player?.duration ?? 0,
                }, buffered: player?.buffered ?? 0, rate: rate, volume: volume, muted: state.muted, onToggle: () => { documentSpeech.toggle(); }, onSeek: seconds => { documentSpeech.seek(seconds); }, onRateChange: setRate, onVolumeChange: setVolume, onMuteToggle: () => { documentSpeech.toggleMuted(); }, labels: labels }), state.failure === null ? null : (_jsx("div", { className: "ru-tts-docError", role: "alert", title: state.failure.message, children: t(state.failure.code === 'unreadable' ? 'docUnreadable' : errorKeyForCode(state.failure.code)) }))] }), panel);
}
//# sourceMappingURL=DocumentDock.js.map