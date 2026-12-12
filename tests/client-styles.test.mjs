import assert from 'node:assert/strict'
import test from 'node:test'
import { CSS } from '../lib/node/client/styles.js'

test('the current-word paint is one registry rule and adds no node styles', () => {
  assert.match(CSS, /::highlight\(ru-tts-current-word\) \{[^}]*background-color:[^}]*\}/)
  assert.doesNotMatch(CSS, /\.ru-tts-currentWord/, 'the paint never adds a DOM node')
})
test('the dock follows the composer width and the chat text size', () => {
  const dock = CSS.match(/\.ru-tts-dock \{[\s\S]*?\n\}/)?.[0] ?? ''
  assert.match(dock, /--dsh-composer-card-max-width/)
  assert.match(dock, /--dsh-composer-side-clearance/)
  assert.match(dock, /--dsh-content-font-size/)
  for (const selector of ['dockOrdinal', 'dockExcerpt', 'time', 'option', 'dockError']) {
    const rule = CSS.match(new RegExp(`\\.ru-tts-${selector} \\{[^}]*\\}`))?.[0] ?? ''
    assert.doesNotMatch(rule, /font-size:\s*\d+px/, `ru-tts-${selector} must inherit`)
  }
})

test('the speak action stays directly before the message clock', () => {
  assert.match(CSS, /\[data-clock='end'\]:has\(\.ru-tts-root\) > :last-child \{ order: 2; \}/)
  assert.match(CSS, /\.ru-tts-root \{[^}]*order: 1; \}/)
})
