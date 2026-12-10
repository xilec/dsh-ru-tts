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
  engine: 'teratts',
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
    describe: async () => ({ voices: [{ id: 'ru_m5' }, { id: 'ru_f1' }] }),
    synthesize: async (request) => { seen.push(request); return { wav, durationSec: 1 } },
  }
  await synthesizeSpeech(config, { text: 'GitHub', model: 'model-b' }, { client })
  await synthesizeSpeech(config, { text: 'GitHub', model: 'unknown' }, { client })
  assert.deepEqual(seen[0], {
    text: 'GitHub', voice: 'ru_f1', codeBlockMode: 'read', englishReading: 'narrated',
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
    describe: async () => ({ voices: [{ id: 'ru_m5' }, { id: 'ru_f1' }] }),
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
  assert.equal(seen.codeBlockMode, 'read', 'only the voice is overridden')
})

test('the resolved table mode changes the spoken text on both paths', async () => {
  const config = resolveEngineConfig(section)
  const markdown = 'До таблицы\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nПосле таблицы'
  const wavSeen = []
  const streamSeen = []
  const client = {
    describe: async () => ({ voices: [{ id: 'ru_m5' }, { id: 'ru_f1' }] }),
    synthesize: async (request) => { wavSeen.push(request); return { wav, durationSec: 1 } },
    synthesizeStream: async (request) => { streamSeen.push(request); return { durationSec: 1 } },
  }
  await synthesizeSpeech(config, { text: markdown, model: 'model-b' }, { client })
  await synthesizeSpeech(config, { text: markdown, model: 'unknown' }, { client })
  await synthesizeSpeechStream(config, { text: markdown, model: 'model-b' }, () => undefined, { client })
  await synthesizeSpeechStream(config, { text: markdown, model: 'unknown' }, () => undefined, { client })
  assert.equal(wavSeen[0].text, 'До таблицы\nПосле таблицы')
  assert.equal(wavSeen[1].text, 'До таблицы\na, b.\n1, 2.\nПосле таблицы')
  assert.equal(streamSeen[0].text, wavSeen[0].text)
  assert.equal(streamSeen[1].text, wavSeen[1].text)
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
