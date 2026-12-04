/**
 * Host engine layer: one settings section resolves to different effective
 * speech settings per request model, and the dictionary reaches both the WAV
 * and the streamed synthesis call. The sidecar is replaced by an in-memory
 * client; no process, engine or network is involved.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveEngineConfig, synthesizeSpeech, synthesizeSpeechStream } from '../lib/node/tts.js'

const wav = new Uint8Array(Buffer.from('RIFFfake'))
const section = {
  servicePath: '/svc',
  bundlePath: '/bundle',
  onnxRuntimePath: '',
  voice: '',
  codeBlockMode: 'brief',
  englishReading: 'auto',
  tableMode: 'full',
  modelVoiceMap: JSON.stringify({
    default: { voice: 'ru_m5', codeBlockMode: 'brief', englishReading: 'auto', tableMode: 'full' },
    models: {
      'model-b': { voice: 'ru_f1', codeBlockMode: 'full', englishReading: 'narrated', tableMode: 'skip' },
    },
  }),
  dictionary: JSON.stringify([{ from: 'GitHub', to: 'гитхаб' }]),
  maxChars: 4000,
  timeoutMs: 1000,
}

test('a model entry overrides the default entry on the WAV path', async () => {
  const config = resolveEngineConfig(section)
  const seen = []
  const client = {
    synthesize: async (request) => { seen.push(request); return { wav, durationSec: 1 } },
  }
  await synthesizeSpeech(config, { text: 'GitHub', model: 'model-b' }, { client })
  await synthesizeSpeech(config, { text: 'GitHub', model: 'unknown' }, { client })
  assert.deepEqual(seen[0], {
    text: 'GitHub', voice: 'ru_f1', codeBlockMode: 'full', englishReading: 'narrated',
    dictionary: [{ from: 'GitHub', to: 'гитхаб' }],
  })
  assert.equal(seen[1].voice, 'ru_m5')
  assert.equal(seen[1].codeBlockMode, 'brief')
  assert.equal(seen[1].englishReading, 'auto')
})

test('the streamed path applies the same entry and dictionary', async () => {
  const config = resolveEngineConfig(section)
  const seen = []
  const client = {
    synthesizeStream: async (request) => { seen.push(request); return { durationSec: 1 } },
  }
  const consume = () => undefined
  await synthesizeSpeechStream(config, { text: 'GitHub', model: 'model-b' }, consume, { client })
  await synthesizeSpeechStream(config, { text: 'GitHub' }, consume, { client })
  assert.equal(seen[0].voice, 'ru_f1')
  assert.equal(seen[0].englishReading, 'narrated')
  assert.equal(seen[1].voice, 'ru_m5')
  for (const request of seen) {
    assert.deepEqual(request.dictionary, [{ from: 'GitHub', to: 'гитхаб' }])
  }
})

test('an explicit request voice wins over the resolved entry', async () => {
  const config = resolveEngineConfig(section)
  let seen
  const client = { synthesize: async (request) => { seen = request; return { wav, durationSec: 1 } } }
  await synthesizeSpeech(config, { text: 'GitHub', model: 'model-b', voice: 'ru_override' }, { client })
  assert.equal(seen.voice, 'ru_override')
  assert.equal(seen.codeBlockMode, 'full', 'only the voice is overridden')
})

test('a broken map and dictionary degrade to defaults instead of failing', () => {
  const config = resolveEngineConfig({
    ...section,
    modelVoiceMap: '{not json',
    dictionary: '{not json',
    voice: 'ru_f1',
  })
  assert.equal(config.voice, 'ru_f1')
  assert.deepEqual(config.dictionary, [])
  assert.deepEqual(Object.keys(config.modelVoiceMap.models), [])
})
