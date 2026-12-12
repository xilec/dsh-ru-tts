import assert from 'node:assert/strict'
import test from 'node:test'
import { ServiceError } from '../lib/node/service.js'
import { readSynthesisRequest, statusFor, synthesizeSpeech, TtsError } from '../lib/node/tts.js'

const config = { servicePath: '/svc', bundlePath: '/bundle', onnxRuntimePath: '', voice: 'ru_m5', maxChars: 100, timeoutMs: 1000 }
const wav = new Uint8Array(Buffer.from('RIFFfake'))
const described = { protocolVersion: 1, serviceVersion: '1', engine: 'terattsv2-distilled', ready: true, sampleRate: 44100, voices: [{ id: 'ru_m5', language: 'ru' }], detail: null }

test('status codes and HTTP statuses match the spec', () => {
  assert.equal(statusFor('bad-request'), 400)
  assert.equal(statusFor('text-invalid'), 400)
  assert.equal(statusFor('voice-unknown'), 400)
  assert.equal(statusFor('not-configured'), 503)
  assert.equal(statusFor('bundle-missing'), 503)
  assert.equal(statusFor('service-not-found'), 503)
  assert.equal(statusFor('timeout'), 504)
  assert.equal(statusFor('engine-failed'), 502)
  assert.equal(statusFor('unsupported'), 502)
})

test('empty speech is refused before the sidecar is contacted', async () => {
  let calls = 0
  const client = { synthesize: async () => { calls += 1; return { wav, durationSec: 0.1 } } }
  await assert.rejects(
    synthesizeSpeech(config, { text: '  \n  ' }, { client }),
    error => error instanceof TtsError && error.code === 'bad-request',
  )
  assert.equal(calls, 0)
})

test('the request voice overrides the configured one and the text is normalized', async () => {
  const seen = []
  const client = {
    synthesize: async (request) => { seen.push(request); return { wav, durationSec: 1 } },
  }
  const result = await synthesizeSpeech(config, { text: '# Привет\n\n**мир**', voice: 'ru_other' }, { client })
  assert.equal(result, wav)
  assert.deepEqual(seen, [{ text: 'Привет\nмир', voice: 'ru_other', codeBlockMode: undefined, englishReading: undefined }])
})

test('a cold engine is warmed and the first bundle voice is used', async () => {
  const seen = []
  const client = {
    describe: async () => ({ ...described, ready: false, voices: [] }),
    warmup: async () => described,
    synthesize: async (request) => { seen.push(request); return { wav, durationSec: 1 } },
  }
  await synthesizeSpeech({ ...config, voice: '' }, { text: 'Привет' }, { client })
  assert.deepEqual(seen, [{ text: 'Привет', voice: 'ru_m5', codeBlockMode: undefined, englishReading: undefined }])
})

test('a bundle without voices fails with not-configured', async () => {
  const client = {
    describe: async () => ({ ...described, ready: false, voices: [] }),
    warmup: async () => ({ ...described, voices: [], detail: 'no voices in bundle' }),
    synthesize: async () => { throw new Error('must not be called') },
  }
  await assert.rejects(
    synthesizeSpeech({ ...config, voice: '' }, { text: 'Привет' }, { client }),
    error => error instanceof TtsError && error.code === 'not-configured' && /no voices/.test(error.message),
  )
})

test('sidecar failures keep their stable code and shutdown maps to service-not-found', async () => {
  const client = {
    describe: async () => described,
    synthesize: async () => { throw new ServiceError('bundle-missing', 'bundle is gone') },
  }
  await assert.rejects(
    synthesizeSpeech(config, { text: 'Привет' }, { client }),
    error => error instanceof TtsError && error.code === 'bundle-missing' && statusFor(error.code) === 503,
  )
  const stopped = {
    describe: async () => described,
    synthesize: async () => { throw new ServiceError('shutting-down', 'stopped') },
  }
  await assert.rejects(
    synthesizeSpeech(config, { text: 'Привет' }, { client: stopped }),
    error => error.code === 'service-not-found',
  )
})

test('text is clamped to the configured budget', async () => {
  const seen = []
  const client = {
    describe: async () => described,
    synthesize: async (request) => { seen.push(request); return { wav, durationSec: 1 } },
  }
  await synthesizeSpeech({ ...config, maxChars: 8 }, { text: 'Привет. Мир!' }, { client })
  assert.equal(seen[0].text, 'Привет.')
})

test('a document request is refused by the one-shot route', async () => {
  let calls = 0
  const client = {
    describe: async () => described,
    synthesize: async () => { calls += 1; return { wav, durationSec: 1 } },
  }
  await assert.rejects(
    () => synthesizeSpeech(
      { ...config, maxChars: 8 },
      { text: '# Привет\n\n**мир**', format: 'text', budget: 'document' },
      { client },
    ),
    error => error.code === 'bad-request',
  )
  assert.equal(calls, 0, 'the sidecar is never asked for a whole document WAV')
})

test('the request parser accepts only declared formats and budgets', () => {
  const declared = readSynthesisRequest({ text: 'Привет', format: 'markdown', budget: 'document' })
  assert.equal(declared.format, 'markdown')
  assert.equal(declared.budget, 'document')
  assert.equal(readSynthesisRequest({ text: 'Привет' }).format, undefined)
  for (const body of [
    { text: 'Привет', format: 'html' },
    { text: 'Привет', budget: 'session' },
  ]) {
    assert.throws(
      () => readSynthesisRequest(body),
      error => error instanceof TtsError && error.code === 'bad-request',
    )
  }
})

test('a blank document request is refused before the sidecar is contacted', async () => {
  let calls = 0
  const client = { synthesize: async () => { calls += 1; return { wav, durationSec: 0.1 } } }
  await assert.rejects(
    synthesizeSpeech(config, { text: '  \n\t ', format: 'text', budget: 'document' }, { client }),
    error => error instanceof TtsError && error.code === 'bad-request',
  )
  assert.equal(calls, 0)
})
