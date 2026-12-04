import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * The plugin's configuration card in `plugins.bundle.config`: engine paths,
 * budgets, the bundle release URL, audition, Save/Discard, a status banner and
 * the model-bundle download control. The platform's SettingsForm provides the
 * frame and the save semantics.
 * @module dsh-ru-tts/client/BundleConfigCard
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SettingsForm, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives';
import { AUDITION_TEXT } from "../settings.js";
import { cancelBundleDownload, fetchBundleStatus, startBundleDownload, TtsClientError } from "./api.js";
import { errorKeyFor } from "./SpeakAction.js";
import { ensureTtsStatus } from "./status.js";
/** Coerce an unknown rejection into the client's error type. */
function toError(error) {
    return error instanceof TtsClientError ? error : new TtsClientError('generic', String(error));
}
/** Compact byte count for the progress line. */
function formatBytes(bytes) {
    if (bytes >= 1024 ** 3)
        return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    if (bytes >= 1024 ** 2)
        return `${Math.round(bytes / 1024 ** 2)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
}
/** Render the card's form. */
export function BundleConfigCard({ view, useForm, edit, resetField, save, discard, synthesize, t, }) {
    const state = useForm(snapshot => snapshot);
    const [bundle, setBundle] = useState(null);
    const [busy, setBusy] = useState(false);
    const [bundleFailure, setBundleFailure] = useState(null);
    const [auditioning, setAuditioning] = useState(false);
    const [failure, setFailure] = useState(null);
    const audio = useRef(null);
    const url = useRef(null);
    useEffect(() => () => {
        audio.current?.pause();
        if (url.current !== null)
            URL.revokeObjectURL(url.current);
    }, []);
    useEffect(() => {
        let live = true;
        const read = () => { void fetchBundleStatus().then(next => { if (live)
            setBundle(next); }, () => { }); };
        read();
        if (bundle?.state !== 'running')
            return () => { live = false; };
        const timer = setInterval(read, 1000);
        return () => { live = false; clearInterval(timer); };
    }, [bundle?.state]);
    const download = useCallback(() => {
        setBundleFailure(null);
        void startBundleDownload().then(setBundle).catch((error) => { setBundleFailure(toError(error)); });
    }, []);
    const cancel = useCallback(() => {
        void cancelBundleDownload()
            .then(() => fetchBundleStatus())
            .then(setBundle)
            .catch((error) => { setBundleFailure(toError(error)); });
    }, []);
    const audition = useCallback(() => {
        if (auditioning)
            return;
        setAuditioning(true);
        setFailure(null);
        void synthesize({ text: AUDITION_TEXT }).then((blob) => {
            setAuditioning(false);
            ensureTtsStatus();
            if (url.current !== null)
                URL.revokeObjectURL(url.current);
            url.current = URL.createObjectURL(blob);
            audio.current = new Audio(url.current);
            return audio.current.play();
        }).catch((error) => {
            setAuditioning(false);
            setFailure(toError(error));
        });
    }, [auditioning, synthesize]);
    if (view !== 'page')
        return null;
    const disabled = !state.writable;
    const failureKey = failure === null ? null : errorKeyFor(failure);
    const running = bundle?.state === 'running';
    const percent = running && (bundle.bytesTotal ?? 0) > 0
        ? Math.min(100, Math.round(((bundle.bytesDone ?? 0) / bundle.bytesTotal) * 100))
        : 0;
    const field = (id, label, hint, name, numeric = false) => (_jsx(SettingsValueField, { id: `ru-tts-${id}`, label: label, hint: hint, overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t('invalidNumber'), disabled: disabled, numeric: numeric, ...state[name], onEdit: (text) => { edit(name, text); }, onReset: () => { resetField(name); } }));
    const choice = (id, label, hint, name, options) => (_jsxs("label", { className: "ru-tts-choice", htmlFor: `ru-tts-${id}`, children: [_jsx("span", { children: label }), _jsx("select", { id: `ru-tts-${id}`, value: state[name].text, disabled: disabled, onChange: (event) => { edit(name, event.currentTarget.value); }, children: (options.length === 0 ? [state[name].text] : options).map(option => (_jsx("option", { value: option, children: option === '' ? t('voiceDefault') : option }, option))) }), _jsx("small", { children: hint })] }));
    return (_jsxs(SettingsForm, { labels: {
            unavailable: t('unavailable'),
            readOnly: t('readOnly'),
            saveFailed: t('saveFailed'),
            save: t('save'),
            saving: t('saving'),
        }, state: state, onSave: save, onDiscard: discard, children: [_jsx("p", { className: state.ready ? 'ru-tts-banner' : 'ru-tts-banner ru-tts-banner-warn', role: "status", children: state.ready ? t('statusReady') : `${t('statusNotReady')} ${state.detail ?? ''}` }), _jsxs("details", { className: "ru-tts-details", children: [_jsx("summary", { children: t('engineSettings') }), field('service-path', t('servicePath'), t('servicePathHint'), 'servicePath'), field('bundle-path', t('bundlePath'), t('bundlePathHint'), 'bundlePath'), field('onnx-runtime', t('onnxRuntimePath'), t('onnxRuntimePathHint'), 'onnxRuntimePath'), field('max-chars', t('maxChars'), t('maxCharsHint'), 'maxChars', true), field('timeout-ms', t('timeoutMs'), t('timeoutMsHint'), 'timeoutMs', true), field('bundle-url', t('bundleUrl'), t('bundleUrlHint'), 'bundleUrl')] }), _jsxs("section", { className: "ru-tts-reading", "aria-label": t('readingSection'), children: [_jsx("h3", { className: "ru-tts-bundleTitle", children: t('readingSection') }), choice('voice', t('voice'), t('voiceHint'), 'voice', state.voices.map(voice => voice.id)), choice('code-block', t('codeBlockMode'), t('codeBlockModeHint'), 'codeBlockMode', ['brief', 'full']), choice('english', t('englishReading'), t('englishReadingHint'), 'englishReading', ['auto', 'native', 'narrated']), choice('table', t('tableMode'), t('tableModeHint'), 'tableMode', ['full', 'announce', 'skip'])] }), _jsxs("section", { className: "ru-tts-bundle", "aria-label": t('bundleSection'), children: [_jsx("h3", { className: "ru-tts-bundleTitle", children: t('bundleSection') }), _jsx("p", { className: "ru-tts-bundleMeta", role: "status", children: bundle?.installed.valid ? t('bundleInstalled') : t('bundleMissing') }), running
                        ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "ru-tts-bundleMeta", children: [t('bundlePhase'), " ", bundle.phase ?? 'download', bundle.fileName !== undefined ? ` · ${bundle.fileName}` : '', bundle.bytesTotal !== undefined && bundle.bytesTotal > 0
                                            ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}`
                                            : ''] }), _jsx("progress", { className: "ru-tts-progress", max: 100, value: percent, "aria-label": t('bundleProgress') }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: busy, onClick: cancel, children: t('bundleCancel') })] }))
                        : (_jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: busy, onClick: download, children: t('bundleDownload') })), bundle?.state === 'failed'
                        ? _jsxs("p", { className: "ru-tts-fieldError", role: "status", children: [t('bundleFailed'), " ", bundle.detail ?? bundle.code] })
                        : null, bundleFailure !== null
                        ? _jsxs("p", { className: "ru-tts-fieldError", role: "status", children: [t('bundleFailed'), " ", bundleFailure.message] })
                        : null] }), _jsxs("section", { className: "ru-tts-audition", "aria-label": t('audition'), children: [_jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: auditioning, onClick: audition, children: auditioning ? t('auditioning') : t('audition') }), _jsx("p", { className: "ru-tts-auditionHint", children: t('auditionHint') }), failureKey !== null ? _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t(failureKey) }) : null] })] }));
}
//# sourceMappingURL=BundleConfigCard.js.map