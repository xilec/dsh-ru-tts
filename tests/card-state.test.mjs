/**
 * Configuration-card state round trip: the card stages the map and dictionary
 * as JSON strings in the settings form, then saves them through the same
 * namespace the Host reads. No DOM, sidecar or network is involved.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { Config } from '../lib/node/index.js'
import {
  addModelEntry, parseModelVoiceMap, removeModelEntry, serializeModelVoiceMap,
} from '../lib/node/model-voice-map.js'
import { decodeDictionaryConfig, serializeDictionary } from '../lib/node/dictionary.js'

test('the settings schema exposes both JSON-string fields as volatile text', () => {
  const schema = Config({})
  assert.equal(typeof schema.modelVoiceMap.get, 'function')
  assert.equal(typeof schema.dictionary.get, 'function')
  assert.equal(schema.modelVoiceMap.get(), '')
  assert.equal(schema.dictionary.get(), '')
})

test('staged card edits survive the parse, edit, serialize, parse cycle', () => {
  // The shape the card reads from the staged form snapshot.
  const staged = {
    voice: { text: '' },
    codeBlockMode: { text: 'brief' },
    englishReading: { text: 'auto' },
    tableMode: { text: 'full' },
    modelVoiceMap: { text: '' },
    dictionary: { text: '' },
  }
  const legacy = {
    voice: staged.voice.text,
    codeBlockMode: staged.codeBlockMode.text,
    englishReading: staged.englishReading.text,
    tableMode: staged.tableMode.text,
  }

  const map = parseModelVoiceMap(staged.modelVoiceMap.text, legacy)
  assert.equal(map.default.voice, 'voice_2')
  const added = addModelEntry(map, 'model-b')
  staged.modelVoiceMap.text = serializeModelVoiceMap({
    default: added.default,
    models: {
      ...added.models,
      'model-b': { ...added.models['model-b'], voice: 'ru_f1', englishReading: 'narrated' },
    },
  })

  const reloaded = parseModelVoiceMap(staged.modelVoiceMap.text, legacy)
  assert.equal(reloaded.models['model-b'].voice, 'ru_f1')
  assert.equal(reloaded.models['model-b'].englishReading, 'narrated')
  assert.equal(reloaded.models['model-b'].codeBlockMode, 'brief', 'an omitted mode inherits the default')

  // Removing the selected entry leaves the fallback entry intact.
  const afterRemove = parseModelVoiceMap(
    serializeModelVoiceMap(removeModelEntry(reloaded, 'model-b')), legacy,
  )
  assert.deepEqual(afterRemove.models, {})
  assert.equal(afterRemove.default.voice, 'voice_2')
})

test('staged dictionary rows round trip through the settings JSON text', () => {
  const entries = [
    { from: 'GitHub', to: 'гитхаб' },
    { from: 'замок', to: 'зам+ок', forms: ['замка', 'замке'] },
  ]
  const text = serializeDictionary(entries)
  const decoded = decodeDictionaryConfig(text)
  assert.equal(decoded.malformed, false)
  assert.equal(decoded.dropped, 0)
  assert.deepEqual(decoded.entries, entries)
  assert.equal(serializeDictionary(decoded.entries), text, 'the card can save the decoded rows unchanged')
})
