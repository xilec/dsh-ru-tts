/**
 * Host-side engine layer: configuration defaults, text normalization before
 * synthesis, voice resolution (including a cold sidecar), status reporting and
 * failure mapping. The sidecar is replaced by an injected fake client, so
 * nothing here spawns a process.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { ServiceError, serviceBinaryName, wireRequest } from '../lib/node/service.js'
import { engineStatus, resolveEngineConfig, synthesizeSpeech, synthesizeSpeechStream, TtsError } from '../lib/node/tts.js'

/**
 * Build a fake sidecar client.
 *
 * `describe` reports what the process has loaded; `warmup` loads the bundle and
 * makes both answers ready — the same shape the real service has.
 * @param {object} [options] - voices, initial readiness, failures, synthesize override.
 * @returns the fake client with its received synthesize requests and warm-up count.
 */
function fakeClient({
  voices = [{ id: 'ru-default', language: 'ru' }],
  ready = true,
  engine = 'terattsv2-distilled',
  sampleRate = 44_100,
  describeError,
  warmupError,
  synthesize,
} = {}) {
  const calls = []
  let warm = ready
  const view = loaded => ({
    protocolVersion: 1,
    engine,
    ready: loaded && voices.length > 0,
    sampleRate,
    voices: loaded ? voices : [],
    detail: loaded && voices.length > 0 ? null : 'model bundle is not loaded; expected at /models/teratts',
  })
  const client = {
    calls,
    warmupCalls: 0,
    async describe() {
      if (describeError !== undefined) throw describeError
      return view(warm)
    },
    async warmup() {
      client.warmupCalls += 1
      if (warmupError !== undefined) throw warmupError
      warm = true
      return view(true)
    },
    async synthesize(request) {
      calls.push(wireRequest(request))
      if (synthesize !== undefined) return await synthesize(request)
      return { wav: new Uint8Array([1, 2, 3]), durationSec: 1 }
    },
  }
  return client
}

test('resolveEngineConfig fills every default', () => {
  const config = resolveEngineConfig({})
  assert.ok(config.servicePath.endsWith(serviceBinaryName(process.platform)))
  assert.equal(config.engine, 'gigaedge')
  assert.match(config.bundlePath, /ruvox[/\\]gigaedge$/)
  assert.equal(config.voice, 'voice_2')
  assert.equal(config.modelVoiceMap.default.voice, 'voice_2')
  assert.deepEqual(config.modelVoiceMap.models, {})
  assert.equal(config.maxChars, 4000)
  assert.equal(config.timeoutMs, 120_000)
  assert.equal(config.onnxRuntimePath, '')
  assert.equal(config.modelVoiceMap.default.codeBlockMode, 'brief')
  assert.equal(config.modelVoiceMap.default.englishReading, 'auto')
  assert.equal(config.modelVoiceMap.default.tableMode, 'announce')
  assert.deepEqual(config.dictionary, [])
})

test('resolveEngineConfig selects TeraTTSv2 explicitly', () => {
  const config = resolveEngineConfig({ engine: 'teratts' })
  assert.equal(config.engine, 'teratts')
  assert.match(config.bundlePath, /ruvox[/\\]teratts$/)
  assert.equal(config.voice, 'ru_m5')
  assert.equal(config.modelVoiceMap.default.voice, 'ru_m5')
  assert.equal(resolveEngineConfig({ engine: 'other' }).engine, 'gigaedge')
})

test('resolveEngineConfig parses the dictionary and drops invalid entries', () => {
  const config = resolveEngineConfig({
    dictionary: JSON.stringify([
      { from: 'GitHub', to: 'гитхаб' },
      { from: 'not a token', to: 'x' },
      { from: 'замок', to: 'зам+ок', forms: ['замка'] },
    ]),
  })
  assert.deepEqual(config.dictionary, [
    { from: 'GitHub', to: 'гитхаб' },
    { from: 'замок', to: 'зам+ок', forms: ['замка'] },
  ])
  assert.deepEqual(resolveEngineConfig({ dictionary: '{not json' }).dictionary, [])
})

test('synthesizeSpeech forwards the parsed dictionary on the WAV path', async () => {
  const client = fakeClient()
  const dictionary = [{ from: 'GitHub', to: 'гитхаб' }]
  await synthesizeSpeech(
    resolveEngineConfig({ voice: 'ru-default', dictionary: JSON.stringify(dictionary) }),
    { text: 'текст' },
    { client },
  )
  assert.deepEqual(client.calls[0].dictionary, dictionary)
})

test('resolveEngineConfig keeps explicit values and ignores non-positive budgets', () => {
  const config = resolveEngineConfig({
    servicePath: '/opt/bin/svc',
    bundlePath: '/models/teratts',
    onnxRuntimePath: '/opt/lib/libonnxruntime.so',
    voice: ' ru-default ',
    maxChars: 0,
    timeoutMs: 1500,
  })
  assert.equal(config.servicePath, '/opt/bin/svc')
  assert.equal(config.bundlePath, '/models/teratts')
  assert.equal(config.onnxRuntimePath, '/opt/lib/libonnxruntime.so')
  assert.equal(config.voice, 'ru-default')
  assert.equal(config.maxChars, 4000)
  assert.equal(config.timeoutMs, 1500)
})

test('synthesizeSpeech strips Markdown before the engine sees it', async () => {
  const client = fakeClient()
  await synthesizeSpeech(resolveEngineConfig({ voice: 'ru-default' }), { text: '# Привет\n\n**мир**' }, { client })
  assert.equal(client.calls.length, 1)
  assert.equal(client.calls[0].text, 'Привет\nмир')
  assert.equal(client.calls[0].voice, 'ru-default')
})

test('synthesizeSpeech forwards the reading modes on the one-shot path', async () => {
  const client = fakeClient()
  const config = resolveEngineConfig({
    voice: 'ru-default',
    codeBlockMode: 'full',
    englishReading: 'native',
    tableMode: 'skip',
  })
  await synthesizeSpeech(config, { text: 'До.\n\n```ts\nconst x = 1\n```\nПосле.' }, { client })
  assert.equal(client.calls[0].code_block_mode, 'read')
  assert.equal(client.calls[0].english_reading, 'native')
  assert.match(client.calls[0].text, /const x = 1/)
})

test('synthesizeSpeech clamps to maxChars', async () => {
  const client = fakeClient()
  const text = 'Первое предложение. Второе предложение. Третье предложение.'
  await synthesizeSpeech(resolveEngineConfig({ maxChars: 20, voice: 'ru-default' }), { text }, { client })
  assert.ok(client.calls[0].text.length <= 20, `expected <= 20 chars, got ${client.calls[0].text.length}`)
  assert.ok(client.calls[0].text.startsWith('Первое'))
})

test('synthesizeSpeech prefers the request voice, then the configured one, then the bundle default', async () => {
  const override = fakeClient()
  await synthesizeSpeech(resolveEngineConfig({ voice: 'ru-default' }), { text: 'текст', voice: 'ru-other' }, { client: override })
  assert.equal(override.calls[0].voice, 'ru-other')

  const configured = fakeClient()
  await synthesizeSpeech(resolveEngineConfig({ voice: 'ru-default' }), { text: 'текст' }, { client: configured })
  assert.equal(configured.calls[0].voice, 'ru-default')

  const fallback = fakeClient()
  await synthesizeSpeech(
    resolveEngineConfig({ modelVoiceMap: JSON.stringify({ default: { voice: '' } }) }),
    { text: 'текст' },
    { client: fallback },
  )
  assert.equal(fallback.warmupCalls, 0)
  assert.equal(fallback.calls[0].voice, 'ru-default')
})

test('synthesizeSpeech warms a cold engine to discover the first voice', async () => {
  const client = fakeClient({ ready: false })
  const wav = await synthesizeSpeech(
    resolveEngineConfig({ modelVoiceMap: JSON.stringify({ default: { voice: '' } }) }),
    { text: 'текст' },
    { client },
  )
  assert.equal(client.warmupCalls, 1)
  assert.equal(client.calls[0].voice, 'ru-default')
  assert.deepEqual([...wav], [1, 2, 3])
})

test('synthesizeSpeech refuses empty speech before touching the engine', async () => {
  const client = fakeClient()
  await assert.rejects(
    () => synthesizeSpeech(resolveEngineConfig({}), { text: '   \n  ' }, { client }),
    (error) => error instanceof TtsError && error.code === 'bad-request',
  )
  assert.equal(client.calls.length, 0)
})

test('synthesizeSpeech reports a missing bundle as not configured', async () => {
  const client = fakeClient({ voices: [], ready: false })
  await assert.rejects(
    () => synthesizeSpeech(
      resolveEngineConfig({ modelVoiceMap: JSON.stringify({ default: { voice: '' } }) }),
      { text: 'текст' },
      { client },
    ),
    (error) => error instanceof TtsError && error.code === 'not-configured',
  )
})

test('synthesizeSpeech maps sidecar failures onto route codes', async () => {
  const client = fakeClient({
    synthesize: async () => { throw new ServiceError('bundle-missing', 'manifest missing') },
  })
  await assert.rejects(
    () => synthesizeSpeech(resolveEngineConfig({ voice: 'ru-default' }), { text: 'текст' }, { client }),
    (error) => error instanceof TtsError && error.code === 'bundle-missing' && error.message === 'manifest missing',
  )
})

test('a warm-up failure during voice resolution is mapped, not leaked', async () => {
  const client = fakeClient({ ready: false, warmupError: new ServiceError('service-not-found', 'spawn failed: ENOENT') })
  await assert.rejects(
    () => synthesizeSpeech(
      resolveEngineConfig({ modelVoiceMap: JSON.stringify({ default: { voice: '' } }) }),
      { text: 'текст' },
      { client },
    ),
    (error) => error instanceof TtsError && error.code === 'service-not-found',
  )
})

test('engineStatus reports readiness, voices and the resolved bundle path', async () => {
  const client = fakeClient({ voices: [{ id: 'ru-a', language: 'ru' }, { id: 'en-b', language: 'en' }] })
  const status = await engineStatus(
    resolveEngineConfig({ engine: 'teratts', bundlePath: '/models/teratts' }), { client },
  )
  assert.equal(status.ready, true)
  assert.equal(status.bundlePath, '/models/teratts')
  assert.equal(status.engine, 'terattsv2-distilled')
  assert.deepEqual(status.voices, [{ id: 'ru-a', language: 'ru' }, { id: 'en-b', language: 'en' }])
  assert.equal(status.voice, 'ru-a')
  assert.equal(status.detail, null)
})

test('engineStatus reports the GigaEdge identity and its default voice', async () => {
  const client = fakeClient({
    engine: 'gigaedge-tts',
    sampleRate: 24_000,
    voices: [{ id: 'voice_1', language: 'ru' }, { id: 'voice_2', language: 'ru' }],
  })
  const status = await engineStatus(resolveEngineConfig({}), { client })
  assert.equal(status.engine, 'gigaedge-tts')
  assert.equal(status.voice, 'voice_2')
  assert.deepEqual(status.voices.map(voice => voice.id), ['voice_1', 'voice_2'])
})

test('engineStatus reports a cold engine without loading the model', async () => {
  const client = fakeClient({ ready: false })
  const cold = await engineStatus(
    resolveEngineConfig({ engine: 'teratts', bundlePath: '/models/teratts' }), { client },
  )
  assert.equal(cold.ready, false)
  assert.equal(cold.detail, 'model bundle is not loaded; expected at /models/teratts')
  assert.equal(client.warmupCalls, 0)
})

test('engineStatus degrades to a not-ready view instead of throwing', async () => {
  const client = fakeClient({ describeError: new ServiceError('service-not-found', 'spawn failed: ENOENT') })
  const status = await engineStatus(resolveEngineConfig({ bundlePath: '/models/teratts' }), { client })
  assert.equal(status.ready, false)
  assert.deepEqual(status.voices, [])
  assert.match(status.detail, /ENOENT/)
})


test('synthesizeSpeechStream forwards reading modes and normalized code', async () => {
  const client = fakeClient({ voice: 'ru-default' })
  client.synthesizeStream = async (request, onChunk) => {
    client.calls.push(wireRequest(request))
    onChunk(new Uint8Array([1, 2]))
    return { voice: request.voice, durationSec: 1 }
  }
  const text = 'До кода.\n\n```ts\nconst secret = 1\n```\n\nПосле кода.'
  const chunks = []
  await synthesizeSpeechStream(
    resolveEngineConfig({ voice: 'ru-default', codeBlockMode: 'full', englishReading: 'narrated' }),
    { text },
    chunk => { chunks.push(chunk) },
    { client },
  )
  assert.equal(client.calls[0].code_block_mode, 'read')
  assert.equal(client.calls[0].english_reading, 'narrated')
  assert.match(client.calls[0].text, /const secret = 1/)
  assert.equal(chunks.length, 1)
})


const STREAMED_WORDS = [{ start: 0.1, end: 0.3, startChar: 0, endChar: 5 }]

test('synthesizeSpeechStream returns the take text and its word timings', async () => {
  const client = fakeClient({ voice: 'ru-default' })
  client.synthesizeStream = async () => ({ voice: 'ru-default', durationSec: 1, words: STREAMED_WORDS })
  const streamed = await synthesizeSpeechStream(
    resolveEngineConfig({ voice: 'ru-default' }), { text: '**Привет** мир' }, () => {}, { client },
  )
  assert.equal(streamed.text, 'Привет мир')
  assert.deepEqual(streamed.words, STREAMED_WORDS)

  const legacy = fakeClient({ voice: 'ru-default' })
  legacy.synthesizeStream = async () => ({ voice: 'ru-default', durationSec: 1 })
  const withoutWords = await synthesizeSpeechStream(
    resolveEngineConfig({ voice: 'ru-default' }), { text: 'Привет' }, () => {}, { client: legacy },
  )
  assert.deepEqual(withoutWords.words, [], 'a client without timings is not an error')
})

/** A map whose `model-b` entry differs from the default in every field. */
function modelMapJson() {
  return JSON.stringify({
    default: { voice: 'ru-default', codeBlockMode: 'brief', englishReading: 'auto', tableMode: 'announce' },
    models: {
      'model-b': { voice: 'ru-other', codeBlockMode: 'full', englishReading: 'native', tableMode: 'skip' },
    },
  })
}

test('the answer model selects its own voice and reading modes on the WAV path', async () => {
  const client = fakeClient({
    voices: [{ id: 'ru-default', language: 'ru' }, { id: 'ru-other', language: 'ru' }],
  })
  const config = resolveEngineConfig({ modelVoiceMap: modelMapJson() })
  await synthesizeSpeech(
    config,
    { text: 'До.\n\n```ts\nconst x = 1\n```\nПосле.', model: 'model-b' },
    { client },
  )
  assert.equal(client.calls[0].voice, 'ru-other')
  assert.equal(client.calls[0].code_block_mode, 'read')
  assert.equal(client.calls[0].english_reading, 'native')
  assert.match(client.calls[0].text, /const x = 1/)
})

test('an unknown or absent answer model falls back to the default entry', async () => {
  const config = resolveEngineConfig({ modelVoiceMap: modelMapJson() })
  for (const model of ['model-z', undefined]) {
    const client = fakeClient()
    await synthesizeSpeech(config, { text: '```ts\nconst x = 1\n```', model }, { client })
    assert.equal(client.calls[0].voice, 'ru-default')
    assert.equal(client.calls[0].code_block_mode, 'brief')
    assert.doesNotMatch(client.calls[0].text, /const x = 1/)
  }
})

test('the streaming path applies the same per-model settings', async () => {
  const client = fakeClient({
    voices: [{ id: 'ru-default', language: 'ru' }, { id: 'ru-other', language: 'ru' }],
  })
  client.synthesizeStream = async (request, onChunk) => {
    client.calls.push(wireRequest(request))
    onChunk(new Uint8Array([1, 2]))
    return { voice: request.voice, durationSec: 1 }
  }
  const config = resolveEngineConfig({ modelVoiceMap: modelMapJson() })
  await synthesizeSpeechStream(
    config,
    { text: '```ts\nconst secret = 1\n```', model: 'model-b' },
    chunk => { assert.equal(chunk.length, 2) },
    { client },
  )
  assert.equal(client.calls[0].voice, 'ru-other')
  assert.equal(client.calls[0].code_block_mode, 'read')
  assert.equal(client.calls[0].english_reading, 'native')
  assert.match(client.calls[0].text, /const secret = 1/)
})

test('synthesizeSpeechStream forwards the parsed dictionary on the streamed path', async () => {
  const client = fakeClient({ voice: 'ru-default' })
  client.synthesizeStream = async (request, onChunk) => {
    client.calls.push(wireRequest(request))
    onChunk(new Uint8Array([1]))
    return { voice: request.voice, durationSec: 1 }
  }
  const dictionary = [{ from: 'замок', to: 'зам+ок', forms: ['замка'] }]
  await synthesizeSpeechStream(
    resolveEngineConfig({ dictionary: JSON.stringify(dictionary) }),
    { text: 'текст' },
    () => {},
    { client },
  )
  assert.deepEqual(client.calls[0].dictionary, dictionary)
})
