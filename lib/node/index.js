/**
 * Local TeraTTSv2 speech synthesis, Host half.
 *
 * The browser asks two questions: what the engine can do (`status`) and what
 * one text sounds like (`synthesize`). A third route reports and controls the
 * model-bundle download. The sidecar stays behind this plugin: the page never
 * spawns it and never sees its protocol.
 * @module dsh-ru-tts
 */
import z from '@deepseek-ai/schemastery';
import { BundleError, getBundleManager, } from "./download.js";
import { readJsonBody, sendBytes, sendError, sendJson } from "./http.js";
import { createServiceLog } from "./log.js";
import { DEFAULT_BUNDLE_PATH, DEFAULT_BUNDLE_URL, DEFAULT_MAX_CHARS, DEFAULT_ONNX_RUNTIME_PATH, DEFAULT_SERVICE_PATH, DEFAULT_TIMEOUT_MS, DEFAULT_VOICE, RU_TTS_BUNDLE_PATH, RU_TTS_STATUS_PATH, RU_TTS_SYNTHESIZE_PATH, } from "./settings.js";
import { stopServiceClient } from "./service.js";
import { createSayTool } from "./tool.js";
import { engineStatus, resolveEngineConfig, statusFor, synthesizeSpeech, TtsError } from "./tts.js";
/** Cordis plugin name (the profile entry id). */
export const name = 'ru-tts';
/** Schemastery schema: every field is volatile so the card can edit it live. */
export const Config = z.object({
    servicePath: z.string().default(DEFAULT_SERVICE_PATH).volatile(),
    bundlePath: z.string().default(DEFAULT_BUNDLE_PATH).volatile(),
    onnxRuntimePath: z.string().default(DEFAULT_ONNX_RUNTIME_PATH).volatile(),
    voice: z.string().default(DEFAULT_VOICE).volatile(),
    maxChars: z.number().step(1).min(1).default(DEFAULT_MAX_CHARS).volatile(),
    timeoutMs: z.number().step(1).min(1).default(DEFAULT_TIMEOUT_MS).volatile(),
    bundleUrl: z.string().default(DEFAULT_BUNDLE_URL).volatile(),
});
/** Read one consistent settings snapshot at the start of an operation. */
function section(config) {
    return {
        servicePath: config.servicePath.get(),
        bundlePath: config.bundlePath.get(),
        onnxRuntimePath: config.onnxRuntimePath.get(),
        voice: config.voice.get(),
        maxChars: config.maxChars.get(),
        timeoutMs: config.timeoutMs.get(),
        bundleUrl: config.bundleUrl.get(),
    };
}
/** Narrow an unknown failure onto the route's error body. */
function failure(error) {
    return error instanceof TtsError
        ? error
        : new TtsError('engine-failed', error instanceof Error ? error.message : String(error), error);
}
/** HTTP status of a download failure code. */
function bundleStatus(code) {
    switch (code) {
        case 'bundle-busy':
            return 409;
        case 'bundle-source-invalid':
        case 'bundle-manifest-invalid':
        case 'bundle-component-mismatch':
        case 'bundle-variant-invalid':
            return 400;
        case 'bundle-disk-space':
            return 507;
        default:
            return 502;
    }
}
/**
 * Register the settings policy, the agent tool and the Web routes.
 * Every route relies on the WebServer's default `required` admission, so the
 * connection trust fence and credential check run before the handler.
 */
export function apply(ctx, config) {
    const log = createServiceLog();
    // The model lives in the child process: stop it with the plugin.
    ctx.effect(() => () => { void stopServiceClient(); }, 'dsh-ru-tts: sidecar');
    // This plugin owns its configuration card, so no auto-generated one.
    ctx.inject(['settings'], (child) => {
        child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'dsh-ru-tts: settings policy');
    });
    ctx.inject(['tools'], (child) => {
        child.effect(() => {
            const tools = child.tools;
            if (typeof tools?.register !== 'function')
                return () => undefined;
            const dispose = tools.register(createSayTool({
                synthesize: async (request) => {
                    const engine = resolveEngineConfig(section(config));
                    return await synthesizeSpeech(engine, request);
                },
                log: message => log.write(message),
            }));
            return () => { dispose?.(); };
        }, 'dsh-ru-tts: say tool');
    });
    ctx.inject(['webServer'], (child) => {
        child.effect(() => child.webServer.register({
            kind: 'exact',
            path: RU_TTS_STATUS_PATH,
            handler: (req, res) => {
                if (req.method !== 'GET') {
                    sendError(res, 405, { error: { code: 'bad-request', message: 'GET only.' } });
                    return;
                }
                void (async () => {
                    const view = await engineStatus(resolveEngineConfig(section(config)));
                    sendJson(res, 200, view);
                })();
            },
        }), `dsh-ru-tts: GET ${RU_TTS_STATUS_PATH}`);
        child.effect(() => child.webServer.register({
            kind: 'exact',
            path: RU_TTS_SYNTHESIZE_PATH,
            handler: (req, res) => {
                if (req.method !== 'POST') {
                    sendError(res, 405, { error: { code: 'bad-request', message: 'POST only.' } });
                    return;
                }
                void (async () => {
                    const body = await readJsonBody(req);
                    if (body === undefined) {
                        sendError(res, 400, { error: { code: 'bad-request', message: 'Request body is not a JSON object.' } });
                        return;
                    }
                    const text = body.text;
                    if (typeof text !== 'string' || text.trim() === '') {
                        sendError(res, 400, { error: { code: 'bad-request', message: 'A non-empty `text` string is required.' } });
                        return;
                    }
                    try {
                        const voice = typeof body.voice === 'string' ? body.voice : undefined;
                        const wav = await synthesizeSpeech(resolveEngineConfig(section(config)), { text, voice });
                        sendBytes(res, 200, 'audio/wav', wav);
                    }
                    catch (error) {
                        const problem = failure(error);
                        const payload = { error: { code: problem.code, message: problem.message } };
                        sendError(res, statusFor(problem.code), payload);
                    }
                })();
            },
        }), `dsh-ru-tts: POST ${RU_TTS_SYNTHESIZE_PATH}`);
        const manager = () => {
            const settings = section(config);
            const engine = resolveEngineConfig(settings);
            return getBundleManager(engine.bundlePath, settings.bundleUrl ?? '', message => log.write(message));
        };
        child.effect(() => child.webServer.register({
            kind: 'exact',
            path: RU_TTS_BUNDLE_PATH,
            handler: (req, res) => {
                if (req.method === 'GET') {
                    void manager().snapshot().then(view => sendJson(res, 200, view));
                    return;
                }
                if (req.method === 'POST') {
                    void (async () => {
                        const body = await readJsonBody(req);
                        if (body !== undefined && body.component !== undefined && body.component !== 'teratts') {
                            sendError(res, 400, { error: { code: 'bundle-variant-invalid', message: 'Unknown bundle component.' } });
                            return;
                        }
                        try {
                            manager().start();
                            const view = await manager().snapshot();
                            sendJson(res, 202, view);
                        }
                        catch (error) {
                            const code = error instanceof BundleError ? error.code : 'bundle-download-failed';
                            sendError(res, bundleStatus(code), {
                                error: { code: code, message: error instanceof Error ? error.message : String(error) },
                            });
                        }
                    })();
                    return;
                }
                if (req.method === 'DELETE') {
                    const stopped = manager().cancel();
                    if (!stopped) {
                        sendError(res, 409, { error: { code: 'bundle-busy', message: 'No download is running.' } });
                        return;
                    }
                    res.statusCode = 204;
                    res.setHeader('cache-control', 'no-store');
                    res.end();
                    return;
                }
                sendError(res, 405, { error: { code: 'bad-request', message: 'GET, POST or DELETE only.' } });
            },
        }), `dsh-ru-tts: ${RU_TTS_BUNDLE_PATH}`);
    });
}
//# sourceMappingURL=index.js.map