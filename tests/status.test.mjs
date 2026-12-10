import assert from 'node:assert/strict'
import test from 'node:test'
import { ServiceError } from '../lib/node/service.js'
import { engineStatus, resolveEngineConfig, ENGINE_NAME } from '../lib/node/tts.js'

const base = resolveEngineConfig({
  servicePath: '/svc', bundlePath: '/bundle', onnxRuntimePath: '',
  voice: '', maxChars: 100, timeoutMs: 1000,
})
const describeResult = overrides => ({
  protocolVersion: 1, serviceVersion: '0.1.0', engine: 'terattsv2-distilled',
  ready: true, sampleRate: 44100, voices: [{ id: 'ru_m5', language: 'ru' }], detail: null,
  ...overrides,
})

test('status is a 200 view even when the sidecar cannot spawn', async () => {
  const client = { describe: async () => { throw new ServiceError('service-not-found', 'spawn failed') } }
  const view = await engineStatus(base, { client })
  assert.equal(view.ready, false)
  assert.match(view.detail, /spawn failed/)
  assert.equal(view.engine, ENGINE_NAME)
  assert.equal(view.bundlePath, '/bundle')
})

test('a cold engine reports voices and detail without loading', async () => {
  let warmups = 0
  const client = {
    describe: async () => describeResult({ ready: false, voices: [], detail: 'bundle not loaded' }),
    warmup: async () => { warmups += 1; return describeResult() },
  }
  const view = await engineStatus(base, { client })
  assert.equal(view.ready, false)
  assert.match(view.detail, /not loaded/)
  assert.equal(view.voice, 'voice_2')
  assert.equal(warmups, 0)
})

test('status reports the effective voice of the selected engine', async () => {
  const giga = {
    describe: async () => describeResult({
      engine: 'gigaedge-tts',
      sampleRate: 24000,
      voices: [{ id: 'voice_1', language: 'ru' }, { id: 'voice_2', language: 'ru' }],
    }),
  }
  assert.equal((await engineStatus(base, { client: giga })).voice, 'voice_2')
  assert.equal((await engineStatus({ ...base, voice: 'voice_1' }, { client: giga })).voice, 'voice_1')

  const tera = { describe: async () => describeResult() }
  assert.equal((await engineStatus({ ...base, engine: 'teratts' }, { client: tera })).voice, 'ru_m5')
  // A saved voice the bundle does not offer falls back to the first voice.
  assert.equal((await engineStatus({ ...base, engine: 'teratts', voice: 'ru_f1' }, { client: tera })).voice, 'ru_m5')
})

test('a cold status names the selected engine before the sidecar answers', async () => {
  const client = { describe: async () => { throw new ServiceError('service-not-found', 'spawn failed') } }
  assert.equal((await engineStatus({ ...base, engine: 'teratts' }, { client })).engine, 'terattsv2-distilled')
})
