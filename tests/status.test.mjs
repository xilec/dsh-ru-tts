import assert from 'node:assert/strict'
import test from 'node:test'
import { ServiceError } from '../lib/node/service.js'
import { engineStatus, ENGINE_NAME } from '../lib/node/tts.js'

const base = { servicePath: '/svc', bundlePath: '/bundle', onnxRuntimePath: '', voice: '', maxChars: 100, timeoutMs: 1000 }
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
  assert.equal(view.voice, '')
  assert.equal(warmups, 0)
})

test('status prefers the configured voice and falls back to the first bundle voice', async () => {
  const client = { describe: async () => describeResult() }
  assert.equal((await engineStatus(base, { client })).voice, 'ru_m5')
  assert.equal((await engineStatus({ ...base, voice: 'ru_f1' }, { client })).voice, 'ru_f1')
})
