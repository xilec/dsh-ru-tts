import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * The plugin's configuration card in `plugins.bundle.config`: engine paths,
 * the model voice map, reading playback, the pronunciation dictionary, the
 * bundle download control and an audition sample. The platform's SettingsForm
 * provides the frame and the save semantics.
 * @module dsh-ru-tts/client/BundleConfigCard
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SettingsForm, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives';
import { AUDITION_TEXT, ENGINE_DEFAULT_VOICES, ENGINE_RELEASES, normalizeEngine, } from "../settings.js";
import { MODEL_MAP_DEFAULT_KEY, addModelEntry, effectiveVoice, modelVoiceMapIsValid, parseModelVoiceMap, removeModelEntry, serializeModelVoiceMap, } from "../model-voice-map.js";
import { BundleClientError, cancelBundleDownload, fetchBundleStatus, startBundleDownload, TtsClientError, } from "./api.js";
import { DictionaryEditor } from "./DictionaryEditor.js";
import { Expander } from "./Expander.js";
import { errorKeyFor } from "./SpeakAction.js";
import { ensureTtsStatus, refreshTtsStatus } from "./status.js";
import { MAX_RATE, MIN_RATE, RATE_STEP, applyPlaybackPrefs, bindWheelAdjust, clampRate, clampVolume, stepRate, usePlayerPrefs, } from "./player-prefs.js";
import { voicesFromIds } from "./voice-options.js";
/** Narrow an unknown rejection to the client's error type. */
function toError(error) {
    return error instanceof TtsClientError ? error : new TtsClientError('generic', String(error));
}
/** Narrow an unknown rejection from a bundle route. */
function toBundleError(error) {
    return error instanceof BundleClientError ? error : new BundleClientError('generic', String(error));
}
/** Install modes the downloader offers next to its action. */
const MODES = ['none', 'int8', 'fp32'];
/** Locale key for each install mode. */
const MODE_KEYS = {
    none: 'modeNone',
    int8: 'modeInt8',
    fp32: 'modeFp32',
};
/** Locale key for each bundle failure code. */
const BUNDLE_ERROR_KEYS = {
    'bundle-source-invalid': 'error.bundleSource',
    'bundle-manifest-invalid': 'error.bundleManifest',
    'bundle-download-failed': 'error.bundleDownload',
    'bundle-integrity-failed': 'error.bundleIntegrity',
    'bundle-disk-space': 'error.bundleSpace',
    'bundle-busy': 'error.bundleBusy',
    'bundle-component-mismatch': 'error.bundleComponent',
    'bundle-variant-invalid': 'error.bundleVariant',
    generic: 'error.bundleDownload',
};
/** Locale key for one download phase; an unknown phase reads as downloading. */
function phaseKey(phase) {
    switch (phase) {
        case 'manifest': return 'bundlePhase.manifest';
        case 'verify': return 'bundlePhase.verify';
        case 'install': return 'bundlePhase.install';
        default: return 'bundlePhase.download';
    }
}
/** Compact byte count for the progress line. */
function formatBytes(bytes) {
    if (bytes >= 1024 ** 3)
        return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    if (bytes >= 1024 ** 2)
        return `${Math.round(bytes / 1024 ** 2)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
}
/** Display a byte budget in MiB while the settings field keeps bytes. */
function bytesToMibText(bytes) {
    if (bytes.trim() === '')
        return '';
    const value = Number(bytes);
    return Number.isFinite(value) ? String(Math.round(value / (1024 * 1024))) : bytes;
}
/** Convert an edited MiB value back to the byte string the Host stores. */
function mibToBytesText(mib) {
    const value = Number(mib);
    return mib.trim() !== '' && Number.isFinite(value) && value > 0
        ? String(Math.round(value * 1024 * 1024))
        : mib;
}
/** Render the card's form and its audition block. */
export function BundleConfigCard({ view, useForm, edit, resetField, save, acceptedEngine, discard, synthesize, listModels, savedVoiceFor, clearCache, t, }) {
    const state = useForm(snapshot => snapshot);
    const engine = normalizeEngine(state.engine.text);
    const [bundle, setBundle] = useState(null);
    const [busy, setBusy] = useState(false);
    const [bundleFailure, setBundleFailure] = useState(null);
    const [failureComponent, setFailureComponent] = useState(null);
    const [mode, setMode] = useState('none');
    const [modeTouched, setModeTouched] = useState(false);
    const [pendingAccent, setPendingAccent] = useState(null);
    const [notice, setNotice] = useState(null);
    const [clearing, setClearing] = useState(false);
    const [cacheFailure, setCacheFailure] = useState(null);
    const [auditioning, setAuditioning] = useState(false);
    const [failure, setFailure] = useState(null);
    const [sampleText, setSampleText] = useState(AUDITION_TEXT);
    const [models, setModels] = useState([]);
    const [modelsError, setModelsError] = useState(null);
    const [modelQuery, setModelQuery] = useState('');
    const [modelPickerOpen, setModelPickerOpen] = useState(false);
    const [selectedModel, setSelectedModel] = useState(MODEL_MAP_DEFAULT_KEY);
    const [newModel, setNewModel] = useState('');
    const { rate, volume, setRate, setVolume } = usePlayerPrefs();
    const [rateDraft, setRateDraft] = useState(() => rate.toFixed(1));
    // The live status reports voices only after the engine warms up; until then
    // the installed manifest is the complete list. Do not let the single
    // selected voice stand in for the bundle's catalogue.
    const offeredVoices = state.voices.length > 0
        ? state.voices.map(voice => voice.id)
        : voicesFromIds(bundle?.installed.voices ?? []).map(voice => voice.id);
    const audio = useRef(null);
    const url = useRef(null);
    const rateInput = useRef(null);
    const listModelsRef = useRef(listModels);
    listModelsRef.current = listModels;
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
    // A settled download changes what the engine can see; re-read the mirror so
    // the readiness banner and the voices stop describing the pre-download state.
    const previousBundleState = useRef(null);
    useEffect(() => {
        const next = bundle?.state ?? null;
        const previous = previousBundleState.current;
        previousBundleState.current = next;
        if (previous === 'running' && next !== 'running')
            void refreshTtsStatus();
    }, [bundle?.state]);
    // The catalog is Host state: a failure only hides the picker's options, the
    // operator can still type a model id by hand.
    useEffect(() => {
        let live = true;
        void listModelsRef.current().then((next) => {
            if (!live)
                return;
            setModels(next.models);
            setModelsError(next.error);
        }, (error) => {
            if (!live)
                return;
            setModelsError(error instanceof Error ? error.message : String(error));
        });
        return () => { live = false; };
    }, []);
    useEffect(() => { setRateDraft(rate.toFixed(1)); }, [rate]);
    // The audition is a bare media element, not a session player: it needs the
    // shared speed and gain applied explicitly, including while it is playing.
    useEffect(() => {
        if (audio.current !== null)
            applyPlaybackPrefs(audio.current, { rate, volume });
    }, [rate, volume]);
    // The wheel is a native non-passive listener: React's delegated one is
    // passive, so the chat would scroll while the pointer is over the field.
    useEffect(() => {
        const input = rateInput.current;
        if (input === null)
            return;
        return bindWheelAdjust(input, (direction) => {
            const next = stepRate(rate, direction);
            setRateDraft(next.toFixed(1));
            setRate(next);
        });
    }, [rate, setRate]);
    const downloadBundle = useCallback((component, variant) => {
        setBundleFailure(null);
        setFailureComponent(component);
        setNotice(null);
        void startBundleDownload(component, variant)
            .then((next) => {
            setBundle(next);
            // A task that settles before the first render never shows as running;
            // re-read the mirror from the reply so its result is not missed.
            if (next.state !== 'running')
                void refreshTtsStatus();
            if (next.alreadyInstalled === true) {
                setNotice(component === 'accent' ? 'accentAlreadyInstalled' : 'bundleAlreadyInstalled');
            }
        })
            .catch((error) => { setBundleFailure(toBundleError(error)); });
    }, []);
    const cancel = useCallback(() => {
        setPendingAccent(null);
        void cancelBundleDownload()
            .then(() => fetchBundleStatus())
            .then(setBundle)
            .catch((error) => { setBundleFailure(toBundleError(error)); });
    }, []);
    // The accent switch mirrors what is installed until the user touches it.
    useEffect(() => {
        if (modeTouched || bundle === null)
            return;
        const installed = bundle.accent.variant;
        if (bundle.accent.valid && (installed === 'int8' || installed === 'fp32'))
            setMode(installed);
    }, [bundle, modeTouched]);
    // A bundle + accent selection runs as two sequential tasks: the Host keeps
    // one download at a time, so the accent starts once the bundle settles.
    useEffect(() => {
        if (pendingAccent === null || bundle === null || bundle.state === 'running')
            return;
        if (bundle.installed.valid !== true) {
            if (bundle.state === 'failed')
                setPendingAccent(null);
            return;
        }
        const next = pendingAccent;
        setPendingAccent(null);
        downloadBundle('accent', next);
    }, [bundle, pendingAccent, downloadBundle]);
    const download = useCallback(() => {
        if (engine !== 'teratts') {
            downloadBundle(engine);
            return;
        }
        if (mode !== 'none' && bundle?.installed.valid === true) {
            downloadBundle('accent', mode);
            return;
        }
        if (mode !== 'none')
            setPendingAccent(mode);
        downloadBundle('teratts');
    }, [engine, mode, bundle?.installed.valid, downloadBundle]);
    // Selecting another engine saves it at once and re-reads the bundle view:
    // the installed bundle, its voices and the accent record belong to the
    // previous engine until the Host reports the new one.
    const chooseEngine = (value) => {
        // Invalid drafts block the form's save without rejecting it; do not let the
        // selector show an engine the Host never accepted.
        if (value === engine || state.invalid || state.saving || !state.writable)
            return;
        edit('engine', value);
        // The snapshot on screen describes the previous engine until the refetch
        // lands. Drop it now: an audition in that window must defer to the Host,
        // not ask for a voice the selected engine may not offer.
        setBundle(null);
        void save().then(() => {
            if (acceptedEngine() !== value) {
                edit('engine', acceptedEngine());
                setBundle(null);
                void fetchBundleStatus().then(setBundle, () => { });
                return;
            }
            setMode('none');
            setModeTouched(false);
            setPendingAccent(null);
            setNotice(null);
            setBundleFailure(null);
            void fetchBundleStatus().then(setBundle, () => { });
        }, () => { void fetchBundleStatus().then(setBundle, () => { }); });
    };
    const clear = useCallback(() => {
        if (clearing)
            return;
        setClearing(true);
        setCacheFailure(null);
        void clearCache().catch((error) => { setCacheFailure(toError(error)); }).finally(() => { setClearing(false); });
    }, [clearing, clearCache]);
    // The map is staged text, so parsing on every render keeps the editor honest.
    const mapText = state.modelVoiceMap.text;
    const modelMap = parseModelVoiceMap(mapText, {
        voice: state.voice.text,
        codeBlockMode: state.codeBlockMode.text,
        englishReading: state.englishReading.text,
        tableMode: state.tableMode.text,
    }, ENGINE_DEFAULT_VOICES[engine]);
    const mapValid = modelVoiceMapIsValid(mapText);
    const selectedKey = selectedModel === MODEL_MAP_DEFAULT_KEY || modelMap.models[selectedModel] !== undefined
        ? selectedModel
        : MODEL_MAP_DEFAULT_KEY;
    const selectedEntry = selectedKey === MODEL_MAP_DEFAULT_KEY
        ? modelMap.default
        : modelMap.models[selectedKey] ?? modelMap.default;
    const stageMap = (next) => { edit('modelVoiceMap', serializeModelVoiceMap(next)); };
    const changeEntry = (patch) => {
        if (selectedKey === MODEL_MAP_DEFAULT_KEY) {
            stageMap({ default: { ...modelMap.default, ...patch }, models: modelMap.models });
            return;
        }
        stageMap({
            default: modelMap.default,
            models: {
                ...modelMap.models,
                [selectedKey]: { ...(modelMap.models[selectedKey] ?? modelMap.default), ...patch },
            },
        });
    };
    const newModelId = newModel.trim();
    const terms = modelQuery.trim().toLocaleLowerCase().split(/\s+/).filter(term => term !== '');
    const visibleModels = models
        .filter((model) => {
        const haystack = `${model.name} ${model.id} ${model.providerName} ${model.provider}`.toLocaleLowerCase();
        return terms.every(term => haystack.includes(term));
    })
        .slice(0, 40);
    const canAddModel = newModelId !== '' && newModelId !== MODEL_MAP_DEFAULT_KEY
        && modelMap.models[newModelId] === undefined;
    const chooseModel = (model) => {
        setNewModel(model.id);
        setModelQuery(model.name === model.id ? model.id : `${model.name} — ${model.id}`);
        setModelPickerOpen(false);
    };
    const addSelectedModel = () => {
        if (!canAddModel)
            return;
        stageMap(addModelEntry(modelMap, newModelId));
        setNewModel('');
        setModelQuery('');
        setModelPickerOpen(false);
        setSelectedModel(newModelId);
    };
    const removeSelectedModel = () => {
        if (selectedKey === MODEL_MAP_DEFAULT_KEY)
            return;
        stageMap(removeModelEntry(modelMap, selectedKey));
        setSelectedModel(MODEL_MAP_DEFAULT_KEY);
    };
    const commitRate = (text) => {
        setRateDraft(text);
        const parsed = Number(text);
        if (text.trim() !== '' && Number.isFinite(parsed) && parsed >= MIN_RATE && parsed <= MAX_RATE) {
            setRate(clampRate(parsed));
        }
    };
    const auditionText = sampleText.trim() === '' ? AUDITION_TEXT : sampleText.trim();
    const audition = useCallback(() => {
        if (auditioning)
            return;
        setAuditioning(true);
        setFailure(null);
        // Audition reads the accepted section, not the staged drafts: a map edit
        // cannot be heard before Save. The sample phrase stays a local draft.
        const savedVoice = savedVoiceFor(selectedKey);
        // Speak the selected bundle's effective voice. The live status list can
        // still describe the previous engine just after a switch, so the installed
        // manifest is the authority; with no known voices the Host resolves the
        // request itself, and a foreign saved voice falls back there too.
        const installed = bundle?.installed.voices ?? [];
        const audibleVoice = installed.length === 0 ? '' : effectiveVoice(installed, savedVoice, engine);
        void synthesize({
            text: auditionText,
            ...(selectedKey === MODEL_MAP_DEFAULT_KEY ? {} : { model: selectedKey }),
            ...(audibleVoice === '' ? {} : { voice: audibleVoice }),
        }).then((blob) => {
            setAuditioning(false);
            ensureTtsStatus();
            if (url.current !== null)
                URL.revokeObjectURL(url.current);
            url.current = URL.createObjectURL(blob);
            audio.current = new Audio(url.current);
            applyPlaybackPrefs(audio.current, { rate, volume });
            return audio.current.play();
        }).catch((error) => {
            setAuditioning(false);
            setFailure(toError(error));
        });
    }, [
        auditioning, auditionText, selectedKey, synthesize, savedVoiceFor, bundle, engine,
        rate, volume,
    ]);
    if (view !== 'page')
        return null;
    const disabled = !state.writable;
    const budgetText = bytesToMibText(state.cacheMaxBytes.text);
    const budgetField = {
        ...state.cacheMaxBytes,
        text: budgetText,
        invalid: state.cacheMaxBytes.invalid
            || (budgetText.trim() !== '' && !Number.isFinite(Number(budgetText))),
    };
    const failureKey = failure === null ? null : errorKeyFor(failure);
    const running = bundle?.state === 'running';
    const installed = bundle?.installed;
    const accent = bundle?.accent;
    const runningComponent = running ? bundle?.component ?? engine : undefined;
    const failureSection = bundleFailure !== null
        ? failureComponent
        : bundle?.state === 'failed'
            ? bundle.component ?? engine
            : null;
    const bundleErrorKey = bundleFailure !== null
        ? BUNDLE_ERROR_KEYS[bundleFailure.code] ?? 'error.bundleDownload'
        : bundle?.state === 'failed'
            ? BUNDLE_ERROR_KEYS[bundle.error?.code ?? 'generic'] ?? 'error.bundleDownload'
            : null;
    const teraErrorKey = bundleErrorKey !== null && failureSection !== 'accent' ? bundleErrorKey : null;
    const accentErrorKey = bundleErrorKey !== null && failureSection === 'accent' ? bundleErrorKey : null;
    const percent = running && (bundle.bytesTotal ?? 0) > 0
        ? Math.min(100, Math.round(((bundle.bytesDone ?? 0) / bundle.bytesTotal) * 100))
        : 0;
    const voices = [...offeredVoices];
    if (selectedEntry.voice !== '' && !voices.includes(selectedEntry.voice))
        voices.push(selectedEntry.voice);
    // A saved voice the selected engine does not offer is shown, but marked so
    // the operator knows the Host falls back to the engine default.
    const unavailableVoices = new Set(offeredVoices.length === 0 ? [] : voices.filter(id => !offeredVoices.includes(id)));
    const field = (id, label, hint, name, numeric = false) => (_jsx(SettingsValueField, { id: `ru-tts-${id}`, label: label, hint: hint, overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t('invalidNumber'), disabled: disabled, numeric: numeric, ...state[name], onEdit: (text) => { edit(name, text); }, onReset: () => { resetField(name); } }));
    const choice = (id, label, hint, name, options, value, onEdit, defaultLabel, optionLabels, unavailable) => (_jsxs("label", { className: "ru-tts-choice", htmlFor: `ru-tts-${id}`, children: [_jsx("span", { children: label }), _jsxs("select", { id: `ru-tts-${id}`, value: value, disabled: disabled, onChange: (event) => { onEdit(event.currentTarget.value); }, children: [defaultLabel === undefined ? null : _jsx("option", { value: "", children: defaultLabel }), options.map(option => (_jsx("option", { value: option, disabled: unavailable?.has(option) === true, children: optionLabels?.[option] ?? option }, option)))] }), _jsx("small", { children: hint })] }));
    const segmented = (id, label, hint, name, options, value, onEdit) => (_jsxs("div", { className: "ru-tts-readingField", children: [_jsx("span", { className: "ru-tts-readingLabel", id: `ru-tts-${id}-label`, children: label }), _jsx("div", { className: "ru-tts-mode", role: "radiogroup", "aria-labelledby": `ru-tts-${id}-label`, children: options.map(option => (_jsx("button", { type: "button", role: "radio", "aria-checked": option.value === value, className: option.value === value ? 'ru-tts-modeButton ru-tts-modeButtonActive' : 'ru-tts-modeButton', disabled: disabled, onClick: () => { onEdit(option.value); }, children: option.label }, option.value))) }), _jsx("small", { className: "ru-tts-readingHint", children: hint })] }));
    const defaultVoice = modelMap.default.voice === ''
        ? ENGINE_DEFAULT_VOICES[engine]
        : modelMap.default.voice;
    const inheritVoice = `${t('voiceDefault')} (${defaultVoice})`;
    return (_jsxs(_Fragment, { children: [_jsxs(SettingsForm, { labels: {
                    unavailable: t('unavailable'),
                    readOnly: t('readOnly'),
                    saveFailed: t('saveFailed'),
                    save: t('save'),
                    saving: t('saving'),
                }, state: state, onSave: save, onDiscard: discard, children: [_jsx("p", { className: state.ready || (state.available && state.bundleInstalled)
                            ? 'ru-tts-banner'
                            : 'ru-tts-banner ru-tts-banner-warn', role: "status", children: state.ready
                            ? t('statusReady')
                            : state.available && state.bundleInstalled
                                ? t('statusCold')
                                : `${t('statusNotReady')} ${state.detail ?? ''}` }), _jsxs("label", { className: "ru-tts-choice", htmlFor: "ru-tts-engine", children: [_jsx("span", { children: t('engineLabel') }), _jsxs("select", { id: "ru-tts-engine", value: engine, disabled: disabled || state.saving, onChange: (event) => { chooseEngine(event.currentTarget.value); }, children: [_jsx("option", { value: "gigaedge", children: t('engineGigaEdge') }), _jsx("option", { value: "teratts", children: t('engineTeraTts') })] }), _jsx("small", { children: t('engineHint') })] }), engine === 'gigaedge' ? _jsx("p", { className: "ru-tts-auditionHint", children: t('engineLatinNote') }) : null, _jsxs("section", { className: "ru-tts-bundle", "aria-label": t('bundleSection'), children: [_jsx("h3", { className: "ru-tts-bundleTitle", children: t('bundleSection') }), _jsx("p", { className: "ru-tts-bundleMeta", role: "status", children: installed?.valid === true ? t('bundlePresent') : t('bundleAbsent') }), _jsxs("p", { className: "ru-tts-bundleMeta", children: [t('bundleTagLabel'), ": ", ENGINE_RELEASES[engine]] }), running && runningComponent !== 'accent'
                                ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "ru-tts-bundleMeta", children: [t(phaseKey(bundle.phase)), bundle.fileCount !== undefined && bundle.fileCount > 0
                                                    ? ` · ${t('bundleFiles')} ${bundle.fileIndex ?? 0}/${bundle.fileCount}`
                                                    : '', bundle.bytesTotal !== undefined && bundle.bytesTotal > 0
                                                    ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}`
                                                    : ''] }), bundle.currentFile === undefined ? null : _jsx("p", { className: "ru-tts-bundleFile", children: bundle.currentFile }), _jsx("progress", { className: "ru-tts-progress", max: 100, value: percent, "aria-label": t('bundleProgress') }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: busy, onClick: cancel, children: t('bundleCancel') })] }))
                                : (_jsxs(_Fragment, { children: [installed?.valid === true
                                            ? (_jsxs("p", { className: "ru-tts-bundleMeta", children: [bundle?.installed.bundleVersion === undefined
                                                        ? null
                                                        : ` · ${t('bundleVersionLabel')} ${bundle.installed.bundleVersion}`, bundle?.installed.voices === undefined
                                                        ? null
                                                        : ` · ${t('bundleVoicesLabel')} ${bundle.installed.voices.length}`] }))
                                            : null, _jsxs("div", { className: "ru-tts-bundleActions", children: [_jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: busy || running, onClick: download, children: bundleErrorKey !== null ? t('bundleRetry') : t('bundleDownload') }), engine === 'teratts'
                                                    ? (_jsxs("div", { className: "ru-tts-accentPicker", children: [_jsx("span", { className: "ru-tts-modeTitle", children: t('accentSection') }), _jsx("div", { className: "ru-tts-mode", role: "group", "aria-label": t('modeLabel'), children: MODES.map(value => (_jsx("button", { type: "button", className: value === mode ? 'ru-tts-modeButton ru-tts-modeButtonActive' : 'ru-tts-modeButton', "aria-pressed": value === mode, disabled: busy || running, onClick: () => { setModeTouched(true); setMode(value); }, children: t(MODE_KEYS[value]) }, value))) })] }))
                                                    : null] }), notice === null ? null : (_jsx("p", { className: "ru-tts-bundleMeta", role: "status", children: t(notice) }))] })), running && runningComponent === 'accent'
                                ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "ru-tts-bundleMeta", children: [t(phaseKey(bundle.phase)), bundle.bytesTotal !== undefined && bundle.bytesTotal > 0
                                                    ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}`
                                                    : ''] }), _jsx("progress", { className: "ru-tts-progress", max: 100, value: percent, "aria-label": t('bundleProgress') }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: busy, onClick: cancel, children: t('bundleCancel') })] }))
                                : null, engine === 'teratts'
                                ? accent?.present === true && accent.valid
                                    ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "ru-tts-bundleMeta", children: [t('accentPresent'), accent.variant === undefined ? null : ` · ${t('accentVariantLabel')} ${accent.variant}`] }), _jsx("p", { className: "ru-tts-auditionHint", children: t('accentPresentHint') })] }))
                                    : (_jsxs(_Fragment, { children: [_jsx("p", { className: "ru-tts-bundleMeta", children: t('accentAbsent') }), _jsx("p", { className: "ru-tts-auditionHint", children: t('accentAbsentHint') })] }))
                                : null, teraErrorKey === null ? null : _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t(teraErrorKey) }), accentErrorKey === null ? null : _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t(accentErrorKey) })] }), _jsxs(Expander, { title: t('engineSettings'), hint: t('enginePathsHint'), children: [field('service-path', t('servicePath'), t('servicePathHint'), 'servicePath'), field('bundle-path', t('bundlePath'), t('bundlePathHint'), 'bundlePath'), field('onnx-runtime', t('onnxRuntimePath'), t('onnxRuntimePathHint'), 'onnxRuntimePath'), field('max-chars', t('maxChars'), t('maxCharsHint'), 'maxChars', true), field('timeout-ms', t('timeoutMs'), t('timeoutMsHint'), 'timeoutMs', true), field('bundle-url', t('bundleUrl'), t('bundleUrlHint'), 'bundleUrl'), field('accent-url', t('accentUrl'), t('accentUrlHint'), 'accentUrl')] }), _jsxs(Expander, { title: t('modelSection'), hint: t('modelHint'), children: [mapValid ? null : _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t('modelInvalid') }), _jsxs("div", { className: "ru-tts-modelRow", children: [_jsxs("label", { className: "ru-tts-choice", htmlFor: "ru-tts-model-entry", children: [_jsx("span", { children: t('modelEntryLabel') }), _jsxs("select", { id: "ru-tts-model-entry", className: "ru-tts-select", value: selectedKey, disabled: disabled, onChange: (event) => { setSelectedModel(event.currentTarget.value); }, children: [_jsx("option", { value: MODEL_MAP_DEFAULT_KEY, children: t('modelDefaultLabel') }), Object.keys(modelMap.models).map(id => _jsx("option", { value: id, children: id }, id))] })] }), _jsxs("div", { className: "ru-tts-readingField", children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('modelAddLabel') }), _jsxs("div", { className: "ru-tts-modelAddRow", children: [_jsxs("div", { className: "ru-tts-modelPicker", onBlur: (event) => {
                                                            const next = event.relatedTarget;
                                                            if (next instanceof Node && event.currentTarget.contains(next))
                                                                return;
                                                            setModelPickerOpen(false);
                                                        }, children: [_jsx("input", { id: "ru-tts-model-new", className: "ru-tts-modelInput", role: "combobox", "aria-autocomplete": "list", "aria-expanded": modelPickerOpen, "aria-controls": "ru-tts-model-options", value: modelQuery, placeholder: t('modelAddPlaceholder'), disabled: disabled, onFocus: () => { setModelPickerOpen(true); }, onChange: (event) => {
                                                                    setModelQuery(event.currentTarget.value);
                                                                    setNewModel(event.currentTarget.value);
                                                                    setModelPickerOpen(true);
                                                                }, onKeyDown: (event) => {
                                                                    if (event.key === 'Escape') {
                                                                        setModelPickerOpen(false);
                                                                        return;
                                                                    }
                                                                    if (event.key === 'ArrowDown') {
                                                                        event.preventDefault();
                                                                        setModelPickerOpen(true);
                                                                        return;
                                                                    }
                                                                    if (event.key !== 'Enter')
                                                                        return;
                                                                    event.preventDefault();
                                                                    const first = visibleModels[0];
                                                                    if (modelPickerOpen && first !== undefined && !models.some(model => model.id === newModelId)) {
                                                                        chooseModel(first);
                                                                        return;
                                                                    }
                                                                    addSelectedModel();
                                                                } }), modelPickerOpen
                                                                ? (_jsxs("div", { className: "ru-tts-modelOptions", id: "ru-tts-model-options", role: "listbox", "aria-label": t('modelAddLabel'), children: [modelsError === null ? null : (_jsxs("p", { className: "ru-tts-modelOptionEmpty", role: "status", children: [t('modelCatalogUnavailable'), _jsx("span", { className: "ru-tts-modelOptionError", children: modelsError })] })), visibleModels.length === 0 && modelsError === null
                                                                            ? _jsx("p", { className: "ru-tts-modelOptionEmpty", children: t('modelNoMatches') })
                                                                            : null, visibleModels.map(model => (_jsxs("button", { type: "button", role: "option", "aria-selected": model.id === newModelId, className: model.id === newModelId ? 'ru-tts-modelOption ru-tts-modelOptionActive' : 'ru-tts-modelOption', onMouseDown: (event) => { event.preventDefault(); chooseModel(model); }, children: [_jsx("span", { className: "ru-tts-modelOptionName", children: model.name }), _jsxs("span", { className: "ru-tts-modelOptionMeta", children: [_jsx("code", { children: model.id }), ` · ${model.providerName}`] })] }, `${model.provider}:${model.id}`)))] }))
                                                                : null] }), _jsx("button", { type: "button", className: "ru-tts-bundleButton", disabled: disabled || !canAddModel, onClick: addSelectedModel, children: t('modelAddAction') })] })] }), _jsx("button", { type: "button", className: "ru-tts-bundleButton", disabled: disabled || selectedKey === MODEL_MAP_DEFAULT_KEY, onClick: removeSelectedModel, children: t('modelRemove') })] }), _jsx("p", { className: "ru-tts-readingHint", children: t('modelAddHint') }), _jsx("p", { className: "ru-tts-readingHint", children: t('modelEditHint') }), choice('voice', t('voice'), unavailableVoices.size === 0
                                ? t('voiceHint')
                                : `${t('voiceHint')} ${t('voiceUnavailable')}`, 'voice', voices, selectedEntry.voice, (voice) => { changeEntry({ voice: voice === '' ? defaultVoice : voice }); }, inheritVoice, engine === 'gigaedge'
                                ? {
                                    voice_1: `${t('voiceLabelFemale')} (voice_1)`,
                                    voice_2: `${t('voiceLabelMale')} (voice_2)`,
                                }
                                : undefined, unavailableVoices), segmented('code-block', t('codeBlockLabel'), t('codeBlockHint'), 'codeBlockMode', [{ value: 'brief', label: t('codeBlockBrief') }, { value: 'full', label: t('codeBlockFull') }], selectedEntry.codeBlockMode, (value) => { changeEntry({ codeBlockMode: value }); }), segmented('english-reading', t('englishLabel'), t('englishHint'), 'englishReading', [
                                { value: 'auto', label: t('englishAuto') },
                                { value: 'native', label: t('englishNative') },
                                { value: 'narrated', label: t('englishNarrated') },
                            ], selectedEntry.englishReading, (value) => { changeEntry({ englishReading: value }); }), segmented('table-mode', t('tableLabel'), t('tableHint'), 'tableMode', [
                                { value: 'full', label: t('tableFull') },
                                { value: 'announce', label: t('tableAnnounce') },
                                { value: 'skip', label: t('tableSkip') },
                            ], selectedEntry.tableMode, (value) => { changeEntry({ tableMode: value }); }), _jsxs("section", { className: "ru-tts-reading", "aria-label": t('playbackSection'), children: [_jsx("h3", { className: "ru-tts-bundleTitle", children: t('playbackSection') }), _jsx("p", { className: "ru-tts-readingHint", children: t('playbackHint') }), _jsxs("div", { className: "ru-tts-barOptions", children: [_jsxs("label", { className: "ru-tts-option", title: t('rate'), children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('rate') }), _jsx("input", { ref: rateInput, id: "ru-tts-playback-rate", className: "ru-tts-rate", type: "number", inputMode: "decimal", min: MIN_RATE, max: MAX_RATE, step: RATE_STEP, "aria-label": t('rate'), value: rateDraft, onChange: (event) => { commitRate(event.currentTarget.value); }, onBlur: () => { setRateDraft(rate.toFixed(1)); } })] }), _jsxs("label", { className: "ru-tts-option", title: t('volume'), children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('volume') }), _jsx("input", { id: "ru-tts-playback-volume", className: "ru-tts-volume", type: "range", min: 0, max: 1, step: 0.05, "aria-label": t('volume'), value: volume, onChange: (event) => { setVolume(clampVolume(Number(event.currentTarget.value))); } })] })] })] })] }), _jsx(DictionaryEditor, { value: state.dictionary.text, disabled: disabled, onChange: (text) => { edit('dictionary', text); }, t: t }), _jsxs(Expander, { title: t('cacheSection'), hint: t('cacheHint'), children: [field('cache-age-days', t('cacheMaxAgeDays'), t('cacheMaxAgeDaysHint'), 'cacheMaxAgeDays', true), _jsx(SettingsValueField, { id: "ru-tts-cache-max-bytes", label: t('cacheMaxBytes'), hint: t('cacheMaxBytesHint'), overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t('invalidNumber'), disabled: disabled, numeric: true, ...budgetField, onEdit: (text) => { edit('cacheMaxBytes', mibToBytesText(text)); }, onReset: () => { resetField('cacheMaxBytes'); } }), _jsxs("p", { className: "ru-tts-cacheUsage", role: "status", children: [t('cacheUsage'), ": ", state.cacheStats.files, " ", t('cacheFiles'), " \u00B7 ", (state.cacheStats.bytes / (1024 * 1024)).toFixed(1), " MiB"] }), cacheFailure === null ? null : _jsxs("p", { className: "ru-tts-fieldError", role: "status", children: [t('cacheClearFailed'), " ", cacheFailure.message] }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: clearing, onClick: clear, children: clearing ? t('cacheClearing') : t('cacheClear') })] })] }), _jsxs("section", { className: "ru-tts-audition", "aria-label": t('audition'), children: [_jsxs("label", { className: "ru-tts-choice", htmlFor: "ru-tts-sample", children: [_jsx("span", { children: t('auditionSampleLabel') }), _jsx("input", { id: "ru-tts-sample", className: "ru-tts-dictionaryInput ru-tts-auditionInput", value: sampleText, maxLength: 500, disabled: auditioning, placeholder: AUDITION_TEXT, onChange: (event) => { setSampleText(event.currentTarget.value); } }), _jsx("small", { children: t('auditionSampleHint') })] }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: auditioning, onClick: audition, children: auditioning ? t('auditioning') : t('audition') }), _jsx("p", { className: "ru-tts-auditionHint", children: t('auditionHint') }), failureKey !== null ? _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t(failureKey) }) : null] })] }));
}
//# sourceMappingURL=BundleConfigCard.js.map