import assert from 'node:assert/strict'
import test from 'node:test'
import { DocumentError, readDocumentText, selectionTextOf } from '../lib/node/client/document-text.js'
import { DOCUMENT_MAX_CHARS } from '../lib/node/settings.js'

/** A files face that serves scripted pages and records every request. */
function face(pages) {
  const reads = []
  return {
    reads,
    async read(sessionId, path, range, signal) {
      reads.push({ sessionId, path, ...range })
      if (signal?.aborted === true) throw new Error('the read ran after the abort')
      const page = pages.shift()
      return page === undefined
        ? { ok: true, value: { text: '', lines: 0, eof: true } }
        : { ok: true, value: page }
    },
  }
}

test('pages are joined in file order and the last one ends the read', async () => {
  const files = face([
    { text: 'a\nb', lines: 2, eof: false },
    { text: 'c', lines: 1, eof: true },
  ])
  const read = await readDocumentText(files, 's1', '/w/docs/a.md', new AbortController().signal)
  assert.equal(read.text, 'a\nb\nc')
  assert.equal(read.truncated, false)
  assert.deepEqual(files.reads.map(read => read.offset), [1, 3])
  // The page size stays the Host's choice: the reader sends no limit.
  assert.deepEqual(files.reads.map(read => read.limit), [undefined, undefined])
  assert.equal(files.reads[0].sessionId, 's1')
  assert.equal(files.reads[0].path, '/w/docs/a.md')
})

test('a document larger than the budget is cut and stops being read', async () => {
  const files = face([
    { text: 'x'.repeat(DOCUMENT_MAX_CHARS + 25), lines: 1, eof: false },
    { text: 'never asked', lines: 1, eof: true },
  ])
  const read = await readDocumentText(files, 's1', '/w/docs/big.txt', new AbortController().signal)
  assert.equal(read.text.length, DOCUMENT_MAX_CHARS)
  assert.equal(read.truncated, true)
  assert.equal(files.reads.length, 1)
})

test('an empty page ends the read instead of looping', async () => {
  const files = face([{ text: '', lines: 0, eof: false }])
  const read = await readDocumentText(files, 's1', '/w/docs/empty.txt', new AbortController().signal)
  assert.equal(read.text, '')
  assert.equal(read.truncated, false)
  assert.equal(files.reads.length, 1)
})

test('a refused read fails with the host code', async () => {
  const read = async () => ({ ok: false, error: { code: 'workspace-file/not-found', message: 'no entry' } })
  await assert.rejects(
    readDocumentText({ read }, 's1', '/w/docs/gone.md', new AbortController().signal),
    error => error instanceof DocumentError
      && error.message.includes('workspace-file/not-found'),
  )
})

test('an aborted take stops before asking again', async () => {
  const files = face([{ text: 'a', lines: 1, eof: false }])
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    readDocumentText(files, 's1', '/w/docs/a.md', controller.signal),
    error => error.name === 'AbortError',
  )
  assert.equal(files.reads.length, 0)
})

test('a selection inside the content is read and trimmed', () => {
  const node = {}
  const content = { contains: candidate => candidate === node }
  const selection = {
    isCollapsed: false,
    rangeCount: 1,
    getRangeAt: () => ({ commonAncestorContainer: node, toString: () => '  выбранный текст  ' }),
  }
  assert.equal(selectionTextOf(content, selection), 'выбранный текст')
})

test('a collapsed or elsewhere selection is ignored', () => {
  const node = {}
  const content = { contains: () => false }
  const collapsed = { isCollapsed: true, rangeCount: 1, getRangeAt: () => ({ commonAncestorContainer: node, toString: () => 'x' }) }
  assert.equal(selectionTextOf(content, collapsed), null)
  assert.equal(selectionTextOf(content, null), null)
  const elsewhere = {
    isCollapsed: false,
    rangeCount: 1,
    getRangeAt: () => ({ commonAncestorContainer: node, toString: () => 'x' }),
  }
  assert.equal(selectionTextOf(content, elsewhere), null)
  const blank = {
    isCollapsed: false,
    rangeCount: 1,
    getRangeAt: () => ({ commonAncestorContainer: node, toString: () => '   ' }),
  }
  assert.equal(selectionTextOf({ contains: () => true }, blank), null)
})

test('a page that is already the whole file reports its truncation', async () => {
  const files = face([{ text: 'x'.repeat(DOCUMENT_MAX_CHARS + 50), lines: 3, eof: true }])
  const read = await readDocumentText(files, 's1', '/w/docs/big.txt', new AbortController().signal)
  assert.equal(read.text.length, DOCUMENT_MAX_CHARS)
  assert.equal(read.truncated, true, 'the cut is reported even on the last page')
  assert.equal(files.reads.length, 1)
})
