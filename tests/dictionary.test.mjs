/**
 * Shared pronunciation-dictionary validation: the browser refuses an invalid
 * entry before save, and the Host parses the settings JSON with the same rules.
 * No model, sidecar or DOM involved.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  decodeDictionaryConfig,
  dictionaryIssues,
  entryIssues,
  keyScript,
  parseDictionaryConfig,
  serializeDictionary,
  spokenForm,
} from '../lib/node/dictionary.js'

test('source words: one token of one script with internal hyphens', () => {
  for (const valid of ['GitHub', 'IPv6', 'x86', 'замок', 'А4', 'UTF-8', 'e-mail', 'по-русски']) {
    assert.notEqual(keyScript(valid), null, `${valid} should be a valid source word`)
  }
  for (const invalid of [
    '', '-mail', 'mail-', 'e--mail', 'e-mail-8-', 'C:', 'a.b', 'Иванов Петр', 'IPзамок', '123',
    'я'.repeat(65),
  ]) {
    assert.equal(keyScript(invalid), null, `${invalid} should be rejected`)
  }
  assert.equal(keyScript('GitHub'), 'latin')
  assert.equal(keyScript('замок'), 'cyrillic')
})

test('spoken forms: one stress mark immediately before a Russian vowel', () => {
  assert.deepEqual(spokenForm('Москв+а'), { spoken: 'Москва' })
  assert.deepEqual(spokenForm('Москва'), { spoken: 'Москва' })
  assert.deepEqual(spokenForm('М+осква'), { spoken: 'Москва' })
  for (const invalid of ['Моск+ва', 'М+оск+ва', '+Москва', 'Москва+', 'a+b', 'Москва+ ']) {
    assert.deepEqual(spokenForm(invalid), { code: 'stress-invalid' }, `${invalid} should be rejected`)
  }
})

test('entry issues cover the source word, the spoken form and the forms', () => {
  assert.deepEqual(entryIssues({ from: 'GitHub', to: 'гитхаб' }), [])
  assert.deepEqual(entryIssues({ from: 'замок', to: 'зам+ок', forms: ['замка', 'замке'] }), [])
  assert.deepEqual(entryIssues({ from: '', to: 'x' }).map(issue => issue.code), ['from-invalid'])
  assert.deepEqual(entryIssues({ from: 'ok', to: '' }).map(issue => issue.code), ['to-empty'])
  assert.deepEqual(entryIssues({ from: 'ok', to: 'я'.repeat(257) }).map(issue => issue.code), ['to-long'])
  assert.deepEqual(entryIssues({ from: 'ok', to: 'x+' }).map(issue => issue.code), ['stress-invalid'])
  assert.deepEqual(
    entryIssues({ from: 'docker', to: 'докер', forms: ['dockers'] }).map(issue => issue.code),
    ['forms-latin-only'],
  )
  assert.deepEqual(
    entryIssues({ from: 'замок', to: 'зам+ок', forms: ['замок', 'замка'] }).map(issue => issue.code),
    ['form-duplicate'],
  )
  assert.deepEqual(
    entryIssues({ from: 'замок', to: 'зам+ок', forms: ['zámok'] }).map(issue => issue.code),
    ['form-invalid'],
  )
})

test('dictionary issues reject duplicate words and form collisions', () => {
  const duplicate = dictionaryIssues([
    { from: 'GitHub', to: 'гитхаб' },
    { from: 'github', to: 'гитхаб два' },
  ])
  assert.deepEqual(duplicate.map(issue => issue.code), ['from-duplicate'])

  const collision = dictionaryIssues([
    { from: 'замок', to: 'зам+ок', forms: ['замка'] },
    { from: 'замка', to: 'другое' },
  ])
  assert.ok(collision.some(issue => issue.code === 'form-collision' && issue.entry === 0))

  const sharedForm = dictionaryIssues([
    { from: 'замок', to: 'зам+ок', forms: ['замка'] },
    { from: 'дворец', to: 'двор+ец', forms: ['замка'] },
  ])
  assert.ok(sharedForm.some(issue => issue.code === 'form-collision' && issue.entry === 1))
})

test('decodeDictionaryConfig keeps valid entries and reports unusable text', () => {
  assert.deepEqual(decodeDictionaryConfig(''), { entries: [], malformed: false, dropped: 0 })
  assert.deepEqual(decodeDictionaryConfig('   '), { entries: [], malformed: false, dropped: 0 })
  assert.deepEqual(decodeDictionaryConfig('{not json'), { entries: [], malformed: true, dropped: 0 })
  assert.deepEqual(decodeDictionaryConfig('{"from":"GitHub"}'), { entries: [], malformed: true, dropped: 0 })

  const decoded = decodeDictionaryConfig(JSON.stringify([
    { from: 'GitHub', to: 'гитхаб' },
    { from: 'not a token', to: 'x' },
    { from: 'замок', to: 'зам+ок', forms: ['замка', 'замке'] },
    { from: 'broken', to: 'x', forms: 'замка' },
  ]))
  assert.equal(decoded.malformed, false)
  assert.equal(decoded.dropped, 2)
  assert.deepEqual(decoded.entries, [
    { from: 'GitHub', to: 'гитхаб' },
    { from: 'замок', to: 'зам+ок', forms: ['замка', 'замке'] },
  ])
})

test('decodeDictionaryConfig keeps the last duplicate word and drops form collisions', () => {
  const duplicate = decodeDictionaryConfig(JSON.stringify([
    { from: 'GitHub', to: 'первый' },
    { from: 'github', to: 'второй' },
  ]))
  assert.deepEqual(duplicate.entries, [{ from: 'github', to: 'второй' }])
  assert.equal(duplicate.dropped, 1)

  const collision = decodeDictionaryConfig(JSON.stringify([
    { from: 'замок', to: 'зам+ок', forms: ['замка'] },
    { from: 'дворец', to: 'двор+ец', forms: ['замка'] },
  ]))
  assert.deepEqual(collision.entries, [{ from: 'замок', to: 'зам+ок', forms: ['замка'] }])
  assert.equal(collision.dropped, 1)
})

test('serializeDictionary canonicalizes entries and omits empty forms', () => {
  const text = serializeDictionary([
    { from: 'GitHub', to: 'гитхаб', forms: [] },
    { from: 'замок', to: 'зам+ок', forms: ['замка'] },
  ])
  assert.equal(text, '[{"from":"GitHub","to":"гитхаб"},{"from":"замок","to":"зам+ок","forms":["замка"]}]')
  assert.deepEqual(parseDictionaryConfig(text), [
    { from: 'GitHub', to: 'гитхаб' },
    { from: 'замок', to: 'зам+ок', forms: ['замка'] },
  ])
})
