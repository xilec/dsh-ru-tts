import test from 'node:test'
import assert from 'node:assert/strict'
import { voiceOptions, voicesFromIds } from '../lib/node/client/voice-options.js'

const voices = [
  { id: 'ru_f1', language: 'ru' },
  { id: 'ru_m5', language: 'ru' },
]

test('voiceOptions lists the bundle voices in order', () => {
  assert.deepEqual(voiceOptions(voices, ''), voices)
})

test('voiceOptions keeps a configured id the bundle no longer lists', () => {
  assert.deepEqual(voiceOptions(voices, 'ru_custom'), [
    { id: 'ru_custom', language: '' },
    ...voices,
  ])
})

test('voiceOptions does not duplicate a configured bundle voice', () => {
  assert.deepEqual(voiceOptions(voices, 'ru_m5'), voices)
})

test('voicesFromIds labels Russian and English ids for the cold picker', () => {
  assert.deepEqual(voicesFromIds(['ru_m5', 'eng_f3', 'custom']), [
    { id: 'ru_m5', language: 'ru' },
    { id: 'eng_f3', language: 'en' },
    { id: 'custom', language: '' },
  ])
})
