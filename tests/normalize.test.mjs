import assert from 'node:assert/strict'
import test from 'node:test'
import { clampText, prepareSpeechText, toSpeakableText } from '../lib/node/normalize.js'
import { DEFAULT_MAX_CHARS, DOCUMENT_MAX_CHARS } from '../lib/node/settings.js'

test('presentation markdown is not spoken', () => {
  assert.equal(toSpeakableText('# Привет\n\n**мир**'), 'Привет\nмир')
  assert.equal(toSpeakableText('- item\n- other'), 'item\nother')
  assert.equal(toSpeakableText('> quote'), 'quote')
})

test('code fences and inline code lose their markers', () => {
  assert.equal(toSpeakableText('before\n```ts\nconst x = 1\n```\nafter'), 'before\nКод пропущен.\nafter')
  assert.equal(toSpeakableText('use `npm ci` now'), 'use npm ci now')
})

test('links keep their labels and images are dropped', () => {
  assert.equal(toSpeakableText('see [docs](https://example.com)'), 'see docs')
  assert.equal(toSpeakableText('![alt](pic.png) done'), 'done')
})

test('table modes read, announce or omit the rows', () => {
  const markdown = '| a | b |\n|---|---|\n| 1 | 2 |'
  assert.equal(toSpeakableText(markdown, { tableMode: 'full' }), 'a, b.\n1, 2.')
  assert.equal(toSpeakableText(markdown, { tableMode: 'announce' }), 'Далее таблица.')
  assert.equal(toSpeakableText(markdown, { tableMode: 'skip' }), '')
})

test('whitespace collapses without merging lines', () => {
  assert.equal(toSpeakableText('  a   b  \n\n  c  '), 'a b\nc')
})

test('clamping prefers a sentence boundary and otherwise cuts at the budget', () => {
  assert.equal(clampText('Привет. Мир!', 8), 'Привет.')
  assert.equal(clampText('abcdefghijk', 5), 'abcde')
  assert.equal(clampText('short', 100), 'short')
})

test('blank normalization is rejected by the engine layer', () => {
  assert.equal(toSpeakableText('# \n** **'), '')
})

test('plain text keeps its characters and a document read gets the document budget', () => {
  const markup = '# Привет\n\n**мир**'
  assert.equal(prepareSpeechText(markup, { format: 'text', maxChars: 100 }), markup)
  assert.equal(prepareSpeechText(markup, { maxChars: 100 }), 'Привет\nмир')

  const long = 'слово '.repeat(1200).trim()
  assert.equal(prepareSpeechText(long, { maxChars: DEFAULT_MAX_CHARS }).length, DEFAULT_MAX_CHARS)
  assert.equal(prepareSpeechText(long, { maxChars: DEFAULT_MAX_CHARS, budget: 'document' }), long)
  assert.equal(prepareSpeechText(long, { maxChars: DEFAULT_MAX_CHARS, budget: 'document' }).length < DOCUMENT_MAX_CHARS, true)
})

test('a document read still ends at its own budget', () => {
  const long = `${'слово '.repeat(30_000)}.`.padEnd(DOCUMENT_MAX_CHARS + 10, 'x')
  const prepared = prepareSpeechText(long, { maxChars: DEFAULT_MAX_CHARS, budget: 'document' })
  assert.equal(prepared.length <= DOCUMENT_MAX_CHARS, true)
  assert.equal(prepared.length > DOCUMENT_MAX_CHARS / 2, true)
})

test('text that normalizes to nothing is prepared as empty', () => {
  assert.equal(prepareSpeechText('  \n\t ', { format: 'text', maxChars: 100 }), '')
  assert.equal(prepareSpeechText('   ', { maxChars: 100 }), '')
  assert.equal(prepareSpeechText('# Заголовок\n\n', { format: 'text', maxChars: 100 }), '# Заголовок\n\n')
})
