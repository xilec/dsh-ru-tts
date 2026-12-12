/**
 * Sidecar client. One long-lived process per configuration serves every
 * synthesis in a Host profile, so the model is loaded once.
 *
 * The protocol is newline-delimited JSON on stdio. Requests carry ids, audio
 * frames arrive before a terminal `done`, and diagnostics stay on stderr.
 * @module dsh-ru-tts/service
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ENGINE, DEFAULT_TIMEOUT_MS, ENGINE_DIRS } from "./settings.js";
import { parseWordTimings } from "./word-timings.js";
/** A failure carrying a stable code. */
export class ServiceError extends Error {
    code;
    cause;
    constructor(code, message, cause) {
        super(message);
        this.code = code;
        this.cause = cause;
        this.name = 'ServiceError';
    }
}
/** Map the client's camelCase options onto the wire's snake_case fields. */
export function wireRequest(request) {
    return {
        text: request.text,
        voice: request.voice,
        ...(request.codeBlockMode === undefined ? {} : { code_block_mode: request.codeBlockMode }),
        ...(request.englishReading === undefined ? {} : { english_reading: request.englishReading }),
        ...(request.dictionary === undefined ? {} : { dictionary: request.dictionary }),
    };
}
/** Protocol revision this client understands. */
export const PROTOCOL_VERSION = 1;
/** Error codes the wire is allowed to carry. */
const WIRE_CODES = new Set([
    'bad-request', 'unsupported', 'bundle-missing', 'engine-failed',
    'voice-unknown', 'text-invalid', 'cancelled', 'shutting-down',
]);
function numberOr(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
function wireCode(value) {
    return typeof value === 'string' && WIRE_CODES.has(value)
        ? value
        : 'engine-failed';
}
function spawnError(error) {
    return new ServiceError('service-not-found', `could not start the TTS sidecar: ${error instanceof Error ? error.message : String(error)}`, error);
}
/**
 * Narrow a wire payload onto the client's `DescribeResult`.
 * A foreign protocol revision is refused before any engine call.
 */
export function toDescribeResult(value) {
    const record = value !== null && typeof value === 'object'
        ? value
        : {};
    const described = {
        protocolVersion: numberOr(record.protocol_version, 0),
        serviceVersion: typeof record.service_version === 'string' ? record.service_version : '',
        engine: typeof record.engine === 'string' ? record.engine : '',
        ready: record.ready === true,
        sampleRate: numberOr(record.sample_rate, 0),
        voices: Array.isArray(record.voices) ? record.voices.flatMap((item) => {
            if (item === null || typeof item !== 'object')
                return [];
            const voice = item;
            return typeof voice.id === 'string'
                ? [{ id: voice.id, language: typeof voice.language === 'string' ? voice.language : '' }]
                : [];
        }) : [],
        detail: typeof record.detail === 'string' ? record.detail : null,
        ffmpegPath: typeof record.ffmpeg_path === 'string' && record.ffmpeg_path !== ''
            ? record.ffmpeg_path
            : null,
    };
    if (described.protocolVersion !== PROTOCOL_VERSION) {
        throw new ServiceError('unsupported', `the sidecar speaks protocol ${described.protocolVersion}, this plugin needs ${PROTOCOL_VERSION}`);
    }
    return described;
}
/** Decode one `audio` frame; unknown containers are ignored. */
export function decodeFrame(message) {
    const format = message.format === 'wav' ? 'wav' : message.format === 'pcm' ? 'pcm' : null;
    if (format === null)
        return null;
    const bytes = Buffer.from(typeof message.data === 'string' ? message.data : '', 'base64');
    return { seq: numberOr(message.seq, 0), format, data: new Uint8Array(bytes) };
}
/** One supervised sidecar process. */
export class ServiceClient {
    options;
    child = null;
    reader = null;
    handshake = null;
    pending = new Map();
    nextId = 0;
    constructor(options) {
        this.options = options;
    }
    /** Read engine identity and voices without loading the model. */
    async describe() {
        const result = toDescribeResult(await this.request('describe', {}, undefined, true));
        this.handshake ??= Promise.resolve(result);
        return result;
    }
    /** Load the bundle; the answer has the same shape as `describe`. */
    async warmup() {
        const result = toDescribeResult(await this.request('warmup', {}, undefined, true));
        this.handshake ??= Promise.resolve(result);
        return result;
    }
    /** Synthesize one text into a complete WAV. */
    async synthesize(request) {
        const answer = await this.request('synthesize', wireRequest(request));
        const wav = answer.frames.find(frame => frame.format === 'wav');
        if (wav === undefined) {
            throw new ServiceError('engine-failed', 'the sidecar answered without a WAV frame');
        }
        return { wav: wav.data, durationSec: answer.durationSec };
    }
    /**
     * Synthesize one text, handing every PCM frame to `consume` as it arrives.
     * An abort cancels the running sidecar job instead of queueing a cancel
     * request behind it, and rejects the pending stream with `cancelled`.
     */
    async synthesizeStream(request, consume, signal) {
        const answer = await this.request('synthesize', { ...wireRequest(request), stream: true }, undefined, false, {
            ...(signal === undefined ? {} : { signal }),
            onFrame: (frame) => {
                if (frame.format !== 'pcm') {
                    throw new ServiceError('engine-failed', `a streamed answer carried a ${frame.format} frame`);
                }
                consume(frame.data);
            },
        });
        return {
            durationSec: typeof answer.durationSec === 'number' ? answer.durationSec : 0,
            words: parseWordTimings(answer.words),
        };
    }
    /** Signal a running synthesis to stop without waiting for its answer. */
    cancelSynthesis(target) {
        if (this.child === null)
            return false;
        this.sendCancel(target);
        return true;
    }
    /** Ask the service to flush queued work and exit. */
    async shutdown() {
        if (this.child === null)
            return;
        try {
            await this.request('shutdown', {}, 5_000, true);
        }
        catch {
            // A process already gone is the outcome we wanted.
        }
        finally {
            this.dispose();
        }
    }
    /** Stop the process and fail every pending request. */
    dispose() {
        this.reader?.close();
        this.reader = null;
        const child = this.child;
        this.child = null;
        this.handshake = null;
        this.failAll(new ServiceError('shutting-down', 'the TTS sidecar was stopped'));
        child?.kill();
    }
    async request(method, payload = {}, timeoutMs = this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS, skipHandshake = false, options = {}) {
        if (!skipHandshake)
            await this.ensureHandshake();
        const signal = options.signal;
        if (signal?.aborted === true) {
            throw new ServiceError('cancelled', 'the request was cancelled before it was sent');
        }
        const child = this.ensure();
        const id = String(++this.nextId);
        return await new Promise((resolve, reject) => {
            const onAbort = () => {
                // The engine is busy with this very request, so cancel by raw write:
                // a queued cancel would wait behind the job it is meant to stop.
                this.sendCancel(id);
                this.fail(id, new ServiceError('cancelled', 'the request was cancelled'));
            };
            const detach = () => { signal?.removeEventListener('abort', onAbort); };
            signal?.addEventListener('abort', onAbort, { once: true });
            const timer = setTimeout(() => {
                this.pending.delete(id);
                if (method === 'synthesize')
                    this.sendCancel(id);
                detach();
                reject(new ServiceError('timeout', `the sidecar did not answer ${method} within ${timeoutMs} ms`));
            }, timeoutMs);
            this.pending.set(id, {
                resolve: (value) => { detach(); resolve(value); },
                reject: (error) => { detach(); reject(error); },
                timer,
                frames: [],
                ...(options.onFrame === undefined ? {} : { onFrame: options.onFrame }),
            });
            child.stdin.write(`${JSON.stringify({ id, method, ...payload })}\n`, (error) => {
                if (error !== undefined && error !== null)
                    this.fail(id, spawnError(error));
            });
        });
    }
    /** Verify the protocol revision once per process. */
    ensureHandshake() {
        if (this.handshake === null) {
            this.handshake = this.describe().catch((error) => {
                this.handshake = null;
                throw error;
            });
        }
        return this.handshake;
    }
    /** Write a cancel request without tracking a response. */
    sendCancel(target) {
        if (this.child === null)
            return;
        this.child.stdin.write(`${JSON.stringify({ id: String(++this.nextId), method: 'cancel', target })}\n`, () => undefined);
    }
    ensure() {
        if (this.child !== null)
            return this.child;
        const env = { ...process.env, ...this.options.env };
        if (this.options.onnxRuntimePath !== undefined && this.options.onnxRuntimePath !== '') {
            env.ORT_DYLIB_PATH = this.options.onnxRuntimePath;
        }
        const args = [
            ...(this.options.binaryArgs ?? []),
            '--engine', this.options.engine ?? DEFAULT_ENGINE,
            '--bundle', this.options.bundleDir,
        ];
        const child = spawn(this.options.binary, args, { stdio: ['pipe', 'pipe', 'pipe'], env });
        child.on('error', (error) => this.break(spawnError(error)));
        child.on('exit', (code, signal) => {
            const how = signal === null ? `exit code ${code ?? 'unknown'}` : `signal ${signal}`;
            this.break(new ServiceError('service-not-found', `the TTS sidecar stopped (${how})`));
        });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => this.options.log?.(chunk.trimEnd()));
        this.reader = createInterface({ input: child.stdout });
        this.reader.on('line', line => this.handleLine(line));
        this.child = child;
        return child;
    }
    /** Drop the process and fail everything waiting on it. */
    break(error) {
        this.child = null;
        this.reader?.close();
        this.reader = null;
        this.handshake = null;
        this.failAll(error);
    }
    handleLine(line) {
        let message;
        try {
            const parsed = JSON.parse(line);
            if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
                return;
            message = parsed;
        }
        catch {
            this.options.log?.(`unparsable sidecar message: ${line}`);
            return;
        }
        const id = typeof message.id === 'string' ? message.id : '';
        const pending = this.pending.get(id);
        if (pending === undefined)
            return;
        switch (message.type) {
            case 'audio': {
                const frame = decodeFrame(message);
                if (frame === null)
                    return;
                if (pending.onFrame === undefined) {
                    pending.frames.push(frame);
                    return;
                }
                try {
                    pending.onFrame(frame);
                }
                catch (error) {
                    this.fail(id, error instanceof ServiceError
                        ? error
                        : new ServiceError('engine-failed', error instanceof Error ? error.message : String(error), error));
                }
                return;
            }
            case 'ok':
                this.settle(id, message.result);
                return;
            case 'done':
                this.settle(id, {
                    frames: pending.frames,
                    durationSec: numberOr(message.duration_sec, 0),
                    words: message.words,
                });
                return;
            case 'err':
                this.fail(id, new ServiceError(wireCode(message.code), typeof message.message === 'string' ? message.message : 'the sidecar reported an error'));
                return;
            default:
                this.options.log?.(`unknown sidecar message type: ${String(message.type)}`);
        }
    }
    settle(id, value) {
        const pending = this.pending.get(id);
        if (pending === undefined)
            return;
        this.pending.delete(id);
        clearTimeout(pending.timer);
        pending.resolve(value);
    }
    fail(id, error) {
        const pending = this.pending.get(id);
        if (pending === undefined)
            return;
        this.pending.delete(id);
        clearTimeout(pending.timer);
        pending.reject(error);
    }
    failAll(error) {
        for (const id of [...this.pending.keys()])
            this.fail(id, error);
    }
}
/** Package root, three levels above this module in `lib/node/`. */
export function packageRoot() {
    return dirname(dirname(dirname(fileURLToPath(import.meta.url))));
}
/** The sidecar executable name on `platform` (`process.platform` by default). */
export function serviceBinaryName(platform = process.platform) {
    return platform === 'win32' ? 'dsh-ru-tts-service.exe' : 'dsh-ru-tts-service';
}
/**
 * Resolve the sidecar binary: explicit setting, then environment, then the
 * binary shipped with the installed package, then the workspace build. An
 * explicit path is never silently substituted. The `root` parameter lets
 * tests exercise the packaged-binary branch without a real install, and
 * `platform` lets them check the Windows executable name.
 */
export function resolveServicePath(configured, root = packageRoot(), platform = process.platform) {
    const explicit = configured.trim();
    if (explicit !== '')
        return explicit;
    const fromEnv = (process.env.DSH_RU_TTS_SERVICE ?? '').trim();
    if (fromEnv !== '')
        return fromEnv;
    const binary = serviceBinaryName(platform);
    const packaged = join(root, 'bin', binary);
    if (existsSync(packaged))
        return packaged;
    const release = join(root, 'service', 'target', 'release', binary);
    const debug = join(root, 'service', 'target', 'debug', binary);
    return existsSync(release) || !existsSync(debug) ? release : debug;
}
/** Resolve the bundle: explicit setting, environment, then the selected engine's data dir. */
export function resolveBundlePath(configured, engine = DEFAULT_ENGINE) {
    const explicit = configured.trim();
    if (explicit !== '')
        return explicit;
    const fromEnv = (process.env.DSH_RU_TTS_BUNDLE ?? '').trim();
    if (fromEnv !== '')
        return fromEnv;
    const dataHome = (process.env.XDG_DATA_HOME ?? '').trim() || join(homedir(), '.local', 'share');
    return join(dataHome, 'ruvox', ENGINE_DIRS[engine]);
}
let shared = null;
let sharedKey = '';
/** Get the process-wide client, replacing it when the configuration changes. */
export function getServiceClient(options) {
    const key = JSON.stringify([
        options.binary, options.bundleDir, options.engine ?? DEFAULT_ENGINE,
        options.onnxRuntimePath ?? '', options.timeoutMs ?? 0,
    ]);
    if (shared === null || key !== sharedKey) {
        shared?.dispose();
        shared = new ServiceClient(options);
        sharedKey = key;
    }
    return shared;
}
/** Stop the shared client; called when the Host plugin is disposed. */
export async function stopServiceClient() {
    const client = shared;
    shared = null;
    sharedKey = '';
    await client?.shutdown();
}
//# sourceMappingURL=service.js.map