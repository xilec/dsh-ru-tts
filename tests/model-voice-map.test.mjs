/**
 * The per-model speech map: the stored JSON document the card edits, the
 * resolution the Host performs for one answer's model, and the copy-on-add /
 * remove rules. Pure data, no DOM or engine.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_MODEL_VOICE, MODEL_MAP_DEFAULT_KEY, addModelEntry, modelEntryFor, modelVoiceMapIsValid,
  effectiveVoice, parseModelVoiceMap, removeModelEntry, resolveSpeechSettings, savedVoiceFor,
  serializeModelVoiceMap,
} from '../lib/node/model-voice-map.js'

test('the effective voice falls back when the bundle does not offer the saved one', () => {
  const teratts = ['ru_f1', 'ru_m5']
  assert.equal(effectiveVoice(teratts, 'ru_f1', 'teratts'), 'ru_f1')
  // A saved GigaEdge voice is not an error on TeraTTSv2: the engine default wins.
  assert.equal(effectiveVoice(teratts, 'voice_2', 'teratts'), 'ru_m5')
  assert.equal(effectiveVoice(['ru_f2'], 'voice_2', 'teratts'), 'ru_f2')
  assert.equal(effectiveVoice(['voice_1', 'voice_2'], 'ru_m5', 'gigaedge'), 'voice_2')
  assert.equal(effectiveVoice(['voice_1'], '', 'gigaedge'), 'voice_1')
  // With no known voices the configured value stays for the picker to mark.
  assert.equal(effectiveVoice([], 'voice_2', 'teratts'), 'voice_2')
})

test('a fresh install speaks the default entry with the engine default voice', () => {
  const map = parseModelVoiceMap(undefined)
  assert.equal(map.default.voice, DEFAULT_MODEL_VOICE)
  assert.equal(map.default.voice, 'voice_2')
  assert.equal(parseModelVoiceMap(undefined, {}, 'ru_m5').default.voice, 'ru_m5')
  assert.equal(map.default.codeBlockMode, 'brief')
  assert.equal(map.default.englishReading, 'auto')
  assert.equal(map.default.tableMode, 'announce')
  assert.deepEqual(map.models, {})
  assert.equal(modelVoiceMapIsValid(undefined), true)
})

test('legacy top-level settings migrate into the default entry', () => {
  const map = parseModelVoiceMap('', {
    voice: ' ru_f1 ',
    codeBlockMode: 'full',
    englishReading: 'narrated',
    tableMode: 'skip',
  })
  assert.deepEqual(map.default, {
    voice: 'ru_f1',
    codeBlockMode: 'full',
    englishReading: 'narrated',
    tableMode: 'skip',
  })
  // The engine's own spelling of the full mode still migrates.
  assert.equal(parseModelVoiceMap('', { codeBlockMode: 'read' }).default.codeBlockMode, 'full')
})

test('a stored map wins over the legacy settings', () => {
  const raw = JSON.stringify({
    default: { voice: 'ru_m5', codeBlockMode: 'full', englishReading: 'native', tableMode: 'full' },
    models: {},
  })
  const map = parseModelVoiceMap(raw, { voice: 'ru_legacy', codeBlockMode: 'brief' })
  assert.equal(map.default.voice, 'ru_m5')
  assert.equal(map.default.codeBlockMode, 'full')
  assert.equal(map.default.englishReading, 'native')
  assert.equal(map.default.tableMode, 'full')
})

test('an explicitly empty voice stays empty, so the bundle first voice is used', () => {
  const map = parseModelVoiceMap(JSON.stringify({ default: { voice: '' } }))
  assert.equal(map.default.voice, '')
  assert.equal(resolveSpeechSettings(map).voice, '')
})

test('unknown mode strings fall back to the product defaults', () => {
  const map = parseModelVoiceMap(JSON.stringify({
    default: { voice: 'ru_m5', codeBlockMode: 'loud', englishReading: 'klingon', tableMode: 'all' },
  }))
  assert.equal(map.default.codeBlockMode, 'brief')
  assert.equal(map.default.englishReading, 'auto')
  assert.equal(map.default.tableMode, 'announce')
  assert.deepEqual(resolveSpeechSettings(map), {
    voice: 'ru_m5',
    codeBlockMode: 'brief',
    englishReading: 'auto',
    tableMode: 'announce',
  })
})

test('a model entry overrides the default and an unknown model falls back', () => {
  const map = parseModelVoiceMap(JSON.stringify({
    default: { voice: 'ru_m5', codeBlockMode: 'brief', englishReading: 'auto', tableMode: 'full' },
    models: {
      'model-b': { voice: 'ru_f1', codeBlockMode: 'full', englishReading: 'narrated', tableMode: 'skip' },
    },
  }))
  assert.deepEqual(resolveSpeechSettings(map, 'model-b'), {
    voice: 'ru_f1',
    codeBlockMode: 'full',
    englishReading: 'narrated',
    tableMode: 'skip',
  })
  assert.equal(resolveSpeechSettings(map, 'model-z').voice, 'ru_m5')
  assert.equal(resolveSpeechSettings(map, undefined).voice, 'ru_m5')
  assert.equal(resolveSpeechSettings(map, MODEL_MAP_DEFAULT_KEY).voice, 'ru_m5')
  assert.equal(modelEntryFor(map, ' model-b ').voice, 'ru_f1')
})

test('a model entry inherits every field it omits from the default entry', () => {
  const map = parseModelVoiceMap(JSON.stringify({
    default: { voice: 'ru_m5', codeBlockMode: 'full', englishReading: 'native', tableMode: 'skip' },
    models: { 'model-b': { voice: 'ru_f1' } },
  }))
  assert.deepEqual(map.models['model-b'], {
    voice: 'ru_f1',
    codeBlockMode: 'full',
    englishReading: 'native',
    tableMode: 'skip',
  })
})

test('adding a model copies the default entry and never overwrites an existing one', () => {
  const base = parseModelVoiceMap(JSON.stringify({ default: { voice: 'ru_f1' } }))
  const added = addModelEntry(base, ' model-b ')
  assert.deepEqual(added.models['model-b'], base.default)
  assert.equal(base.models['model-b'], undefined, 'the source map is not mutated')

  const again = addModelEntry(added, 'model-b')
  assert.equal(again, added, 'an existing entry is left untouched')

  assert.equal(addModelEntry(base, ''), base)
  assert.equal(addModelEntry(base, MODEL_MAP_DEFAULT_KEY), base)
})

test('removing a model drops only that entry and never the default', () => {
  const map = parseModelVoiceMap(JSON.stringify({
    default: { voice: 'ru_m5' },
    models: { a: { voice: 'ru_f1' }, b: { voice: 'ru_m2' } },
  }))
  const removed = removeModelEntry(map, ' a ')
  assert.deepEqual(Object.keys(removed.models), ['b'])
  assert.equal(removed.default.voice, 'ru_m5')
  assert.equal(removeModelEntry(removed, 'missing'), removed)
  assert.equal(removeModelEntry(map, MODEL_MAP_DEFAULT_KEY), map)
})

test('invalid JSON or a wrong shape is reported and degrades to the default entry', () => {
  assert.equal(modelVoiceMapIsValid('{not json'), false)
  assert.equal(modelVoiceMapIsValid('[]'), false)
  assert.equal(modelVoiceMapIsValid('{"default": 5}'), false)
  assert.equal(modelVoiceMapIsValid('{"models": []}'), false)
  assert.equal(modelVoiceMapIsValid('{"default": {}}'), true)

  const map = parseModelVoiceMap('{not json', { voice: 'ru_f1' })
  assert.equal(map.default.voice, 'ru_f1')
  assert.deepEqual(map.models, {})
})

test('model keys are trimmed, the reserved key is ignored and non-object entries are skipped', () => {
  const map = parseModelVoiceMap(JSON.stringify({
    default: { voice: 'ru_m5' },
    models: {
      ' model-b ': { voice: 'ru_f1' },
      default: { voice: 'ignored' },
      '': { voice: 'ignored' },
      broken: 'not an entry',
    },
  }))
  assert.deepEqual(Object.keys(map.models), ['model-b'])
  assert.equal(map.models['model-b'].voice, 'ru_f1')
})

test('audition reads the saved voice, not a staged map draft', () => {
  const section = {
    modelVoiceMap: JSON.stringify({
      default: { voice: 'ru_m5' },
      models: { 'model-b': { voice: 'ru_f1' } },
    }),
    voice: 'ru_legacy',
  }
  assert.equal(savedVoiceFor(section, 'model-b'), 'ru_f1')
  assert.equal(savedVoiceFor(section, 'unknown'), 'ru_m5')
  assert.equal(savedVoiceFor(section), 'ru_m5')
  assert.equal(savedVoiceFor({ voice: 'ru_legacy' }, 'model-b'), 'ru_legacy')
  assert.equal(savedVoiceFor(undefined, 'model-b'), '')
})

test('the card round trip keeps unsaved edits: parse, edit, serialize, parse', () => {
  const staged = serializeModelVoiceMap(addModelEntry(parseModelVoiceMap(''), 'model-b'))
  assert.equal(typeof staged, 'string')

  const reparsed = parseModelVoiceMap(staged)
  assert.equal(reparsed.default.voice, 'voice_2')
  assert.equal(reparsed.models['model-b'].voice, 'voice_2')

  const edited = {
    default: { ...reparsed.default, codeBlockMode: 'full' },
    models: { ...reparsed.models, 'model-b': { ...reparsed.models['model-b'], voice: 'ru_f1' } },
  }
  const round = parseModelVoiceMap(serializeModelVoiceMap(edited))
  assert.equal(round.default.codeBlockMode, 'full')
  assert.equal(round.models['model-b'].voice, 'ru_f1')
})
