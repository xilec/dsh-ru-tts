import assert from 'node:assert/strict'
import test from 'node:test'
import { clampText, toSpeakableText } from '../lib/node/normalize.js'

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
