import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Config, name } from '../lib/node/index.js'
import { packageRoot, resolveBundlePath, resolveServicePath, serviceBinaryName } from '../lib/node/service.js'
import { resolveEngineConfig } from '../lib/node/tts.js'
import { DEFAULT_MAX_CHARS, DEFAULT_TIMEOUT_MS } from '../lib/node/settings.js'

test('plugin id and settings schema stay stable', () => {
  assert.equal(name, 'ru-tts')
  const schema = Config({})
  assert.deepEqual(Object.keys(schema).sort(), [
    'accentUrl', 'accentVariant', 'bundlePath', 'bundleUrl', 'cacheMaxAgeDays', 'cacheMaxBytes',
    'codeBlockMode', 'dictionary', 'engine', 'englishReading', 'maxChars', 'modelVoiceMap',
    'onnxRuntimePath', 'servicePath', 'tableMode', 'timeoutMs', 'voice',
  ])
  for (const field of Object.values(schema)) assert.equal(typeof field.get, 'function')
})

test('engine resolution defaults to GigaEdge and normalizes unknown values', () => {
  const fresh = resolveEngineConfig({})
  assert.equal(fresh.engine, 'gigaedge')
  assert.match(fresh.bundlePath, /ruvox[/\\]gigaedge$/)
  assert.equal(fresh.voice, 'voice_2')
  const tera = resolveEngineConfig({ engine: 'teratts' })
  assert.equal(tera.engine, 'teratts')
  assert.match(tera.bundlePath, /ruvox[/\\]teratts$/)
  assert.equal(tera.voice, 'ru_m5')
  assert.equal(resolveEngineConfig({ engine: 'nonsense' }).engine, 'gigaedge')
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
  assert.ok(resolveBundlePath('').endsWith('/ruvox/gigaedge'))
  assert.ok(resolveBundlePath('', 'teratts').endsWith('/ruvox/teratts'))
  assert.ok(resolveBundlePath('', 'gigaedge').endsWith('/ruvox/gigaedge'))
  assert.ok(resolveServicePath('', undefined, 'linux').endsWith('dsh-ru-tts-service'))
})
test('the package root is the checkout root, not the lib directory', () => {
  assert.equal(packageRoot(), resolve(fileURLToPath(new URL('..', import.meta.url))))
})

test('a sidecar shipped with the package wins over the workspace build', () => {
  const root = mkdtempSync(join(tmpdir(), 'ru-tts-service-'))
  try {
    mkdirSync(join(root, 'bin'))
    writeFileSync(join(root, 'bin', 'dsh-ru-tts-service'), '#!/bin/sh\n')
    assert.equal(resolveServicePath('', root, 'linux'), join(root, 'bin', 'dsh-ru-tts-service'))
    rmSync(join(root, 'bin'), { recursive: true, force: true })
    assert.equal(
      resolveServicePath('', root, 'linux'),
      join(root, 'service', 'target', 'release', 'dsh-ru-tts-service'),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('binary names follow the platform', () => {
  assert.equal(serviceBinaryName('win32'), 'dsh-ru-tts-service.exe')
  assert.equal(serviceBinaryName('linux'), 'dsh-ru-tts-service')
  const root = mkdtempSync(join(tmpdir(), 'ru-tts-win-'))
  try {
    mkdirSync(join(root, 'bin'))
    writeFileSync(join(root, 'bin', 'dsh-ru-tts-service.exe'), '')
    assert.equal(resolveServicePath('', root, 'win32'), join(root, 'bin', 'dsh-ru-tts-service.exe'))
    rmSync(join(root, 'bin'), { recursive: true, force: true })
    assert.equal(
      resolveServicePath('', root, 'win32'),
      join(root, 'service', 'target', 'release', 'dsh-ru-tts-service.exe'),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('non-positive budgets fall back to the defaults', () => {
  const config = resolveEngineConfig({ maxChars: 0, timeoutMs: -5, voice: ' ru_f1 ' })
  assert.equal(config.maxChars, DEFAULT_MAX_CHARS)
  assert.equal(config.timeoutMs, DEFAULT_TIMEOUT_MS)
  assert.equal(config.voice, 'ru_f1')
  assert.equal(resolveEngineConfig({ maxChars: 12.9, timeoutMs: 42.1 }).maxChars, 12)
})
