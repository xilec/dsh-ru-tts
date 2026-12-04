import assert from 'node:assert/strict'
import test from 'node:test'
import { Config, name } from '../lib/node/index.js'
import { resolveBundlePath, resolveServicePath } from '../lib/node/service.js'
import { resolveEngineConfig } from '../lib/node/tts.js'
import { DEFAULT_MAX_CHARS, DEFAULT_TIMEOUT_MS } from '../lib/node/settings.js'

test('plugin id and settings schema stay stable', () => {
  assert.equal(name, 'ru-tts')
  const schema = Config({})
  assert.deepEqual(Object.keys(schema).sort(), [
    'bundlePath', 'bundleUrl', 'cacheMaxAgeDays', 'cacheMaxBytes',
    'codeBlockMode', 'dictionary', 'englishReading', 'maxChars', 'modelVoiceMap',
    'onnxRuntimePath', 'servicePath', 'tableMode', 'timeoutMs', 'voice',
  ])
  for (const field of Object.values(schema)) assert.equal(typeof field.get, 'function')
})

test('explicit paths win even when the file is absent', () => {
  const config = resolveEngineConfig({
    servicePath: '/opt/bin/svc',
    bundlePath: '/models/missing',
    onnxRuntimePath: '/opt/lib/libonnxruntime.so',
  })
  assert.equal(config.servicePath, '/opt/bin/svc')
  assert.equal(config.bundlePath, '/models/missing')
  assert.equal(config.onnxRuntimePath, '/opt/lib/libonnxruntime.so')
})

test('blank paths resolve through the environment and data home', () => {
  process.env.DSH_RU_TTS_SERVICE = '/from/env/service'
  process.env.DSH_RU_TTS_BUNDLE = '/from/env/bundle'
  assert.equal(resolveServicePath('  '), '/from/env/service')
  assert.equal(resolveBundlePath(''), '/from/env/bundle')
  delete process.env.DSH_RU_TTS_SERVICE
  delete process.env.DSH_RU_TTS_BUNDLE
  assert.ok(resolveBundlePath('').endsWith('/ruvox/teratts'))
  assert.ok(resolveServicePath('').endsWith('dsh-ru-tts-service'))
})

test('non-positive budgets fall back to the defaults', () => {
  const config = resolveEngineConfig({ maxChars: 0, timeoutMs: -5, voice: ' ru_f1 ' })
  assert.equal(config.maxChars, DEFAULT_MAX_CHARS)
  assert.equal(config.timeoutMs, DEFAULT_TIMEOUT_MS)
  assert.equal(config.voice, 'ru_f1')
  assert.equal(resolveEngineConfig({ maxChars: 12.9, timeoutMs: 42.1 }).maxChars, 12)
})
