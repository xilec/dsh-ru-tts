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
import { AUDITION_TEXT } from "../settings.js";
import { DEFAULT_MODEL_VOICE, MODEL_MAP_DEFAULT_KEY, addModelEntry, modelVoiceMapIsValid, parseModelVoiceMap, removeModelEntry, serializeModelVoiceMap, } from "../model-voice-map.js";
import { cancelBundleDownload, fetchBundleStatus, startBundleDownload, TtsClientError } from "./api.js";
import { DictionaryEditor } from "./DictionaryEditor.js";
import { Expander } from "./Expander.js";
import { errorKeyFor } from "./SpeakAction.js";
import { ensureTtsStatus } from "./status.js";
import { MAX_RATE, MIN_RATE, RATE_STEP, clampRate, clampVolume, usePlayerPrefs } from "./player-prefs.js";
/** Narrow an unknown rejection to the client's error type. */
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
export function BundleConfigCard({ view, useForm, edit, resetField, save, discard, synthesize, listModels, savedVoiceFor, clearCache, t, }) {
    const state = useForm(snapshot => snapshot);
    const [bundle, setBundle] = useState(null);
    const [busy, setBusy] = useState(false);
    const [bundleFailure, setBundleFailure] = useState(null);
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
    const audio = useRef(null);
    const url = useRef(null);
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
    });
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
        void synthesize({
            text: auditionText,
            ...(savedVoice === '' ? {} : { voice: savedVoice }),
        }).then((blob) => {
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
    }, [auditioning, auditionText, selectedKey, synthesize, savedVoiceFor]);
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
    const percent = running && (bundle.bytesTotal ?? 0) > 0
        ? Math.min(100, Math.round(((bundle.bytesDone ?? 0) / bundle.bytesTotal) * 100))
        : 0;
    const voices = state.voices.length > 0
        ? state.voices.map(voice => voice.id)
        : [];
    if (selectedEntry.voice !== '' && !voices.includes(selectedEntry.voice))
        voices.push(selectedEntry.voice);
    const field = (id, label, hint, name, numeric = false) => (_jsx(SettingsValueField, { id: `ru-tts-${id}`, label: label, hint: hint, overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t('invalidNumber'), disabled: disabled, numeric: numeric, ...state[name], onEdit: (text) => { edit(name, text); }, onReset: () => { resetField(name); } }));
    const choice = (id, label, hint, name, options, value, onEdit, defaultLabel) => (_jsxs("label", { className: "ru-tts-choice", htmlFor: `ru-tts-${id}`, children: [_jsx("span", { children: label }), _jsxs("select", { id: `ru-tts-${id}`, value: value, disabled: disabled, onChange: (event) => { onEdit(event.currentTarget.value); }, children: [defaultLabel === undefined ? null : _jsx("option", { value: "", children: defaultLabel }), options.map(option => _jsx("option", { value: option, children: option }, option))] }), _jsx("small", { children: hint })] }));
    const defaultVoice = modelMap.default.voice === '' ? DEFAULT_MODEL_VOICE : modelMap.default.voice;
    const inheritVoice = `${t('voiceDefault')} (${defaultVoice})`;
    return (_jsxs(_Fragment, { children: [_jsxs(SettingsForm, { labels: {
                    unavailable: t('unavailable'),
                    readOnly: t('readOnly'),
                    saveFailed: t('saveFailed'),
                    save: t('save'),
                    saving: t('saving'),
                }, state: state, onSave: save, onDiscard: discard, children: [_jsx("p", { className: state.ready ? 'ru-tts-banner' : 'ru-tts-banner ru-tts-banner-warn', role: "status", children: state.ready ? t('statusReady') : `${t('statusNotReady')} ${state.detail ?? ''}` }), _jsxs(Expander, { title: t('engineSettings'), hint: t('engineHint'), children: [field('service-path', t('servicePath'), t('servicePathHint'), 'servicePath'), field('bundle-path', t('bundlePath'), t('bundlePathHint'), 'bundlePath'), field('onnx-runtime', t('onnxRuntimePath'), t('onnxRuntimePathHint'), 'onnxRuntimePath'), field('max-chars', t('maxChars'), t('maxCharsHint'), 'maxChars', true), field('timeout-ms', t('timeoutMs'), t('timeoutMsHint'), 'timeoutMs', true), field('bundle-url', t('bundleUrl'), t('bundleUrlHint'), 'bundleUrl')] }), _jsxs(Expander, { title: t('modelSection'), hint: t('modelHint'), children: [mapValid ? null : _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t('modelInvalid') }), _jsxs("div", { className: "ru-tts-modelRow", children: [_jsxs("label", { className: "ru-tts-choice", htmlFor: "ru-tts-model-entry", children: [_jsx("span", { children: t('modelEntryLabel') }), _jsxs("select", { id: "ru-tts-model-entry", className: "ru-tts-select", value: selectedKey, disabled: disabled, onChange: (event) => { setSelectedModel(event.currentTarget.value); }, children: [_jsx("option", { value: MODEL_MAP_DEFAULT_KEY, children: t('modelDefaultLabel') }), Object.keys(modelMap.models).map(id => _jsx("option", { value: id, children: id }, id))] })] }), _jsxs("div", { className: "ru-tts-readingField", children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('modelAddLabel') }), _jsxs("div", { className: "ru-tts-modelAddRow", children: [_jsxs("div", { className: "ru-tts-modelPicker", onBlur: (event) => {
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
                                                                : null] }), _jsx("button", { type: "button", className: "ru-tts-bundleButton", disabled: disabled || !canAddModel, onClick: addSelectedModel, children: t('modelAddAction') })] })] }), _jsx("button", { type: "button", className: "ru-tts-bundleButton", disabled: disabled || selectedKey === MODEL_MAP_DEFAULT_KEY, onClick: removeSelectedModel, children: t('modelRemove') })] }), _jsx("p", { className: "ru-tts-readingHint", children: t('modelAddHint') }), _jsx("p", { className: "ru-tts-readingHint", children: t('modelEditHint') }), choice('voice', t('voice'), t('voiceHint'), 'voice', voices, selectedEntry.voice, (voice) => { changeEntry({ voice: voice === '' ? defaultVoice : voice }); }, inheritVoice), choice('code-block', t('codeBlockLabel'), t('codeBlockHint'), 'codeBlockMode', ['brief', 'full'], selectedEntry.codeBlockMode, (value) => { changeEntry({ codeBlockMode: value }); }), choice('english', t('englishLabel'), t('englishHint'), 'englishReading', ['auto', 'native', 'narrated'], selectedEntry.englishReading, (value) => { changeEntry({ englishReading: value }); }), choice('table', t('tableLabel'), t('tableHint'), 'tableMode', ['full', 'announce', 'skip'], selectedEntry.tableMode, (value) => { changeEntry({ tableMode: value }); }), _jsxs("section", { className: "ru-tts-reading", "aria-label": t('playbackSection'), children: [_jsx("h3", { className: "ru-tts-bundleTitle", children: t('playbackSection') }), _jsx("p", { className: "ru-tts-readingHint", children: t('playbackHint') }), _jsxs("div", { className: "ru-tts-barOptions", children: [_jsxs("label", { className: "ru-tts-option", title: t('rate'), children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('rate') }), _jsx("input", { id: "ru-tts-playback-rate", className: "ru-tts-rate", type: "number", inputMode: "decimal", min: MIN_RATE, max: MAX_RATE, step: RATE_STEP, "aria-label": t('rate'), value: rateDraft, onChange: (event) => { commitRate(event.currentTarget.value); }, onBlur: () => { setRateDraft(rate.toFixed(1)); } }), _jsx("span", { className: "ru-tts-optionSuffix", children: "\u00D7" })] }), _jsxs("label", { className: "ru-tts-option", title: t('volume'), children: [_jsx("span", { className: "ru-tts-readingLabel", children: t('volume') }), _jsx("input", { id: "ru-tts-playback-volume", className: "ru-tts-volume", type: "range", min: 0, max: 1, step: 0.05, "aria-label": t('volume'), value: volume, onChange: (event) => { setVolume(clampVolume(Number(event.currentTarget.value))); } })] })] })] })] }), _jsx(DictionaryEditor, { value: state.dictionary.text, disabled: disabled, onChange: (text) => { edit('dictionary', text); }, t: t }), _jsxs(Expander, { title: t('cacheSection'), hint: t('cacheHint'), children: [field('cache-age-days', t('cacheMaxAgeDays'), t('cacheMaxAgeDaysHint'), 'cacheMaxAgeDays', true), _jsx(SettingsValueField, { id: "ru-tts-cache-max-bytes", label: t('cacheMaxBytes'), hint: t('cacheMaxBytesHint'), overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t('invalidNumber'), disabled: disabled, numeric: true, ...budgetField, onEdit: (text) => { edit('cacheMaxBytes', mibToBytesText(text)); }, onReset: () => { resetField('cacheMaxBytes'); } }), _jsxs("p", { className: "ru-tts-cacheUsage", role: "status", children: [t('cacheUsage'), ": ", state.cacheStats.files, " ", t('cacheFiles'), " \u00B7 ", (state.cacheStats.bytes / (1024 * 1024)).toFixed(1), " MiB"] }), cacheFailure === null ? null : _jsxs("p", { className: "ru-tts-fieldError", role: "status", children: [t('cacheClearFailed'), " ", cacheFailure.message] }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: clearing, onClick: clear, children: clearing ? t('cacheClearing') : t('cacheClear') })] }), _jsxs("section", { className: "ru-tts-bundle", "aria-label": t('bundleSection'), children: [_jsx("h3", { className: "ru-tts-bundleTitle", children: t('bundleSection') }), _jsx("p", { className: "ru-tts-bundleMeta", role: "status", children: bundle?.installed.valid ? t('bundleInstalled') : t('bundleMissing') }), running
                                ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "ru-tts-bundleMeta", children: [t('bundlePhase'), " ", bundle.phase ?? 'download', bundle.fileName !== undefined ? ` · ${bundle.fileName}` : '', bundle.bytesTotal !== undefined && bundle.bytesTotal > 0
                                                    ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}`
                                                    : ''] }), _jsx("progress", { className: "ru-tts-progress", max: 100, value: percent, "aria-label": t('bundleProgress') }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: busy, onClick: cancel, children: t('bundleCancel') })] }))
                                : (_jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: busy, onClick: download, children: t('bundleDownload') })), bundle?.state === 'failed'
                                ? _jsxs("p", { className: "ru-tts-fieldError", role: "status", children: [t('bundleFailed'), " ", bundle.detail ?? bundle.code] })
                                : null, bundleFailure !== null
                                ? _jsxs("p", { className: "ru-tts-fieldError", role: "status", children: [t('bundleFailed'), " ", bundleFailure.message] })
                                : null] })] }), _jsxs("section", { className: "ru-tts-audition", "aria-label": t('audition'), children: [_jsxs("label", { className: "ru-tts-choice", htmlFor: "ru-tts-sample", children: [_jsx("span", { children: t('auditionSampleLabel') }), _jsx("input", { id: "ru-tts-sample", className: "ru-tts-dictionaryInput ru-tts-auditionInput", value: sampleText, maxLength: 500, disabled: auditioning, placeholder: AUDITION_TEXT, onChange: (event) => { setSampleText(event.currentTarget.value); } }), _jsx("small", { children: t('auditionSampleHint') })] }), _jsx("button", { type: "button", className: "ru-tts-buttonLabeled", disabled: auditioning, onClick: audition, children: auditioning ? t('auditioning') : t('audition') }), _jsx("p", { className: "ru-tts-auditionHint", children: t('auditionHint') }), failureKey !== null ? _jsx("p", { className: "ru-tts-fieldError", role: "status", children: t(failureKey) }) : null] })] }));
}
//# sourceMappingURL=BundleConfigCard.js.map