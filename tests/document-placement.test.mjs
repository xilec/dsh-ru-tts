import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clearancePadding, openPanelOf, previewContentOf, previewRootOf,
} from '../lib/node/client/document-placement.js'

/** A panel-shaped node the lookups understand. */
function panel(sessionId, { hidden = false, open = 'true' } = {}) {
  return {
    dataset: { sidebarRightSession: sessionId },
    getAttribute: attribute => (attribute === 'data-sidebar-right-open' ? open : null),
    closest: selector => (hidden && selector === '[hidden]' ? {} : null),
  }
}

function scope(panels) {
  return { querySelectorAll: () => panels }
}

test('the open panel of the wanted session is found', () => {
  const first = panel('s1')
  const second = panel('s2')
  assert.equal(openPanelOf('s2', scope([first, second])), second)
  assert.equal(openPanelOf('s3', scope([first, second])), null)
  assert.equal(openPanelOf('s1', scope([])), null)
})

test('a retained but hidden session panel is skipped', () => {
  const hidden = panel('s1', { hidden: true })
  assert.equal(openPanelOf('s1', scope([hidden])), null)
})

test('a panel that reports itself closed is skipped', () => {
  const closed = panel('s1', { open: 'false' })
  assert.equal(openPanelOf('s1', scope([closed])), null)
})

test('the preview root is the nearest marked ancestor', () => {
  const root = { kind: 'preview' }
  const anchor = { closest: selector => (selector === '[data-textpreview-state]' ? root : null) }
  assert.equal(previewRootOf(anchor), root)
  assert.equal(previewRootOf({ closest: () => null }), null)
  assert.equal(previewRootOf(null), null)
})

test('only a text preview draws a content row', () => {
  const content = { kind: 'content' }
  const text = { dataset: { textpreviewState: 'text' }, querySelector: () => content }
  assert.equal(previewContentOf(text), content)
  const other = { dataset: { textpreviewState: 'unsupported' }, querySelector: () => content }
  assert.equal(previewContentOf(other), null)
  const empty = { dataset: { textpreviewState: 'text' }, querySelector: () => null }
  assert.equal(previewContentOf(empty), null)
  assert.equal(previewContentOf(null), null)
})

test('the clearance is the measured height rounded up', () => {
  assert.equal(clearancePadding(63.2), '64px')
  assert.equal(clearancePadding(72), '72px')
  assert.equal(clearancePadding(0), '')
  assert.equal(clearancePadding(-4), '')
  assert.equal(clearancePadding(Number.NaN), '')
})
