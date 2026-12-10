/**
 * Host-side engine layer: settings → sidecar requests → stable error codes.
 *
 * The engine itself lives in the sidecar. This module resolves paths and
 * budgets, prepares the text, picks the voice and maps failures onto the
 * vocabulary the Web routes publish.
 * @module dsh-ru-tts/tts
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { clampText, toSpeakableText } from "./normalize.js";
import { parseDictionaryConfig } from "./dictionary.js";
import { DEFAULT_ENGINE, DEFAULT_MAX_CHARS, DEFAULT_TIMEOUT_MS, ENGINE_DEFAULT_VOICES, ENGINE_IDS, normalizeEngine, } from "./settings.js";
import { parseModelVoiceMap, resolveSpeechSettings } from "./model-voice-map.js";
import { getServiceClient, resolveBundlePath, resolveServicePath, ServiceError, } from "./service.js";
/** Engine identity of the default engine, used while the sidecar is cold. */
export const ENGINE_NAME = ENGINE_IDS[DEFAULT_ENGINE];
/** A failure with a stable code the browser can map to copy. */
export class TtsError extends Error {
    code;
    cause;
    constructor(code, message, cause) {
        super(message);
        this.code = code;
        this.cause = cause;
        this.name = 'TtsError';
    }
}
/** Resolve one request's speech settings; hand-made legacy configs stay untouched. */
function speechFor(config, model) {
    if (config.modelVoiceMap === undefined) {
        return {
            voice: config.voice,
            codeBlockMode: config.codeBlockMode,
            englishReading: config.englishReading,
            tableMode: config.tableMode,
        };
    }
    return resolveSpeechSettings(config.modelVoiceMap, model);
}
/** Wire options shared by the WAV and both streaming paths. */
function synthesisOptions(config, speech) {
    return {
        // RuVox names the full code-block mode "read"; the UI calls it "full".
        codeBlockMode: speech.codeBlockMode === undefined
            ? undefined
            : speech.codeBlockMode === 'full' ? 'read' : 'brief',
        englishReading: speech.englishReading,
        ...(config.dictionary === undefined || config.dictionary.length === 0
            ? {}
            : { dictionary: config.dictionary }),
    };
}
/**
 * Resolve a settings section into a fully defaulted engine configuration.
 * Explicit paths win even when the file is absent; non-positive budgets fall
 * back to defaults.
 */
export function resolveEngineConfig(section) {
    const positive = (value, fallback) => typeof value === 'number' && Number.isFinite(value) && value > 0
        ? Math.floor(value)
        : fallback;
    const engine = normalizeEngine(section.engine);
    const modelVoiceMap = parseModelVoiceMap(section.modelVoiceMap, section, ENGINE_DEFAULT_VOICES[engine]);
    return {
        engine,
        servicePath: resolveServicePath(section.servicePath ?? ''),
        bundlePath: resolveBundlePath(section.bundlePath ?? '', engine),
        onnxRuntimePath: (section.onnxRuntimePath ?? '').trim(),
        voice: modelVoiceMap.default.voice,
        maxChars: positive(section.maxChars, DEFAULT_MAX_CHARS),
        timeoutMs: positive(section.timeoutMs, DEFAULT_TIMEOUT_MS),
        codeBlockMode: modelVoiceMap.default.codeBlockMode,
        englishReading: modelVoiceMap.default.englishReading,
        tableMode: modelVoiceMap.default.tableMode,
        modelVoiceMap,
        dictionary: parseDictionaryConfig(section.dictionary ?? ''),
    };
}
function clientFor(config) {
    return getServiceClient({
        binary: config.servicePath,
        bundleDir: config.bundlePath,
        engine: config.engine,
        onnxRuntimePath: config.onnxRuntimePath,
        timeoutMs: config.timeoutMs,
    });
}
/**
 * Voice to show for one bundle: the configured id when offered, else the
 * engine default, else the bundle's first voice.
 */
function effectiveVoice(voices, configured, engine) {
    const offered = (id) => voices.some(voice => voice.id === id);
    if (configured !== '' && offered(configured))
        return configured;
    const preferred = ENGINE_DEFAULT_VOICES[engine];
    if (offered(preferred))
        return preferred;
    return voices[0]?.id ?? configured;
}
function statusView(described, config) {
    return {
        ready: described.ready,
        available: true,
        bundleInstalled: existsSync(join(config.bundlePath, 'manifest.json')),
        engine: described.engine === '' ? ENGINE_IDS[config.engine] : described.engine,
        bundlePath: config.bundlePath,
        voices: described.voices,
        voice: effectiveVoice(described.voices, config.voice, config.engine),
        detail: described.detail,
        cache: { files: 0, bytes: 0 },
    };
}
/**
 * Read the engine's identity and readiness. This never loads the model: a
 * cold sidecar answers `ready: false` and the first synthesis pays the load.
 * A sidecar that cannot start is reported as a 200 view with a detail string.
 */
export async function engineStatus(config, deps = {}) {
    const client = deps.client ?? clientFor(config);
    try {
        return statusView(await client.describe(), config);
    }
    catch (error) {
        return {
            ready: false,
            available: false,
            bundleInstalled: existsSync(join(config.bundlePath, 'manifest.json')),
            engine: ENGINE_IDS[config.engine],
            bundlePath: config.bundlePath,
            voices: [],
            voice: config.voice,
            detail: error instanceof Error ? error.message : String(error),
            cache: { files: 0, bytes: 0 },
        };
    }
}
/**
 * Read the engine's identity and ffmpeg path without loading the model.
 * @param config - resolved engine settings.
 * @param deps - optional client override.
 * @returns the raw service description.
 */
export async function engineDescription(config, deps = {}) {
    const client = deps.client ?? clientFor(config);
    try {
        return await client.describe();
    }
    catch (error) {
        throw toTtsError(error);
    }
}
/**
 * Read the engine's identity and readiness. This never loads the model: a

 * Synthesize one text into a complete WAV.
 *
 * Markdown is stripped and the result is clamped to the configured budget: a
 * long answer speaks its opening rather than being refused. Blank speech is
 * refused before the sidecar is contacted.
 */
export async function synthesizeSpeech(config, request, deps = {}) {
    const speech = speechFor(config, request.model);
    const speakable = clampText(toSpeakableText(request.text ?? '', {
        codeBlockMode: speech.codeBlockMode,
        tableMode: speech.tableMode,
    }), config.maxChars);
    if (speakable === '') {
        throw new TtsError('bad-request', 'The message carries no speakable text.');
    }
    const client = deps.client ?? clientFor(config);
    try {
        const voice = await resolveVoice(client, speech.voice, request.voice, config.engine);
        return (await client.synthesize({ text: speakable, voice, ...synthesisOptions(config, speech) })).wav;
    }
    catch (error) {
        throw toTtsError(error);
    }
}
/**
 * Read the engine's output sample rate before a stream writes its headers.
 * This is a `describe` call: it never loads the model.
 */
export async function engineSampleRate(config, deps = {}) {
    const client = deps.client ?? clientFor(config);
    try {
        return (await client.describe()).sampleRate;
    }
    catch (error) {
        throw toTtsError(error);
    }
}
/**
 * Synthesize one text, handing every PCM16 frame to `consume` while the
 * engine is still producing it. Markdown stripping, clamping and voice
 * selection are shared with the WAV path, so both speak the same words.
 */
export async function synthesizeSpeechStream(config, request, consume, deps = {}) {
    const speech = speechFor(config, request.model);
    const speakable = clampText(toSpeakableText(request.text ?? '', {
        codeBlockMode: speech.codeBlockMode,
        tableMode: speech.tableMode,
    }), config.maxChars);
    if (speakable === '') {
        throw new TtsError('bad-request', 'The message carries no speakable text.');
    }
    const client = deps.client ?? clientFor(config);
    try {
        const voice = await resolveVoice(client, speech.voice, request.voice, config.engine);
        const answer = await client.synthesizeStream({ text: speakable, voice, ...synthesisOptions(config, speech) }, consume, deps.signal);
        return { voice, durationSec: answer.durationSec };
    }
    catch (error) {
        throw toTtsError(error);
    }
}
/**
 * Request voice wins verbatim. Otherwise the configured voice is used when the
 * bundle offers it; a voice the selected engine does not offer falls back to
 * that engine's default and then to the bundle's first voice. A cold service
 * has no voices yet, so warmup loads the bundle before the fallback is decided.
 */
async function resolveVoice(client, configured, requested, engine) {
    const override = (requested ?? '').trim();
    if (override !== '')
        return override;
    let described = await client.describe();
    let voices = described.voices;
    if (configured !== '' && voices.some(voice => voice.id === configured))
        return configured;
    if (voices.length === 0) {
        described = await client.warmup();
        voices = described.voices;
        if (configured !== '' && voices.some(voice => voice.id === configured))
            return configured;
    }
    const preferred = ENGINE_DEFAULT_VOICES[engine];
    if (voices.some(voice => voice.id === preferred))
        return preferred;
    const first = voices[0];
    if (first === undefined) {
        throw new TtsError('not-configured', described.detail ?? 'The model bundle lists no voices.');
    }
    return first.id;
}
/** Map a client failure onto the route's stable code. */
function toTtsError(error) {
    if (error instanceof TtsError)
        return error;
    if (error instanceof ServiceError) {
        return new TtsError(error.code === 'shutting-down' ? 'service-not-found' : error.code, error.message, error.cause);
    }
    return new TtsError('engine-failed', error instanceof Error ? error.message : String(error), error);
}
/** HTTP status of one published error code. */
export function statusFor(code) {
    switch (code) {
        case 'bad-request':
        case 'text-invalid':
        case 'voice-unknown':
            return 400;
        case 'not-configured':
        case 'bundle-missing':
        case 'service-not-found':
        case 'encoder-missing':
            return 503;
        case 'timeout':
            return 504;
        default:
            return 502;
    }
}
//# sourceMappingURL=tts.js.map