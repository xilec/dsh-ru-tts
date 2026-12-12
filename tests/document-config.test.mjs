import assert from 'node:assert/strict'
import test from 'node:test'
import {
  documentAddress, documentFormat, documentTitle, fileNameOf, isDocumentPath, sameDocumentPath,
} from '../lib/node/client/document-config.js'

test('only .md and .txt names are documents', () => {
  assert.equal(isDocumentPath('/w/docs/notes.md'), true)
  assert.equal(isDocumentPath('/w/docs/notes.TXT'), true)
  assert.equal(isDocumentPath('notes.md'), true)
  assert.equal(isDocumentPath('/w/docs/report.pdf'), false)
  assert.equal(isDocumentPath('/w/docs/notes.md.bak'), false)
  assert.equal(isDocumentPath('/w/docs/md'), false)
  assert.equal(isDocumentPath(''), false)
})

test('a path is titled and formatted by its last segment', () => {
  assert.equal(fileNameOf('/w/a/b/readme.md'), 'readme.md')
  assert.equal(fileNameOf('C:\\w\\b\\notes.txt'), 'notes.txt')
  assert.equal(fileNameOf('/w/a/'), 'a')
  assert.equal(documentTitle('/w/docs/notes.md'), 'notes.md')
  assert.equal(documentFormat('/w/docs/notes.md'), 'markdown')
  assert.equal(documentFormat('/w/docs/NOTES.MD'), 'markdown')
  assert.equal(documentFormat('/w/docs/notes.txt'), 'text')
})

test('the address keeps an absolute path absolute and encodes its segments', () => {
  assert.equal(
    documentAddress('s1', '/home/u/docs/notes.md'),
    'dsh-resource://file/session/s1//home/u/docs/notes.md',
  )
  assert.equal(
    documentAddress('s 1', 'docs/my notes.md'),
    'dsh-resource://file/session/s%201/docs/my%20notes.md',
  )
  assert.equal(
    documentAddress('s1', './docs/a#b.md'),
    'dsh-resource://file/session/s1/docs/a%23b.md',
  )
})

test('two spellings compare equal only at a path boundary', () => {
  assert.equal(sameDocumentPath('/w/docs/notes.md', '/w/docs/notes.md'), true)
  assert.equal(sameDocumentPath('docs/notes.md', '/w/docs/notes.md'), true)
  assert.equal(sameDocumentPath('/w/docs/notes.md/', '/w/docs/notes.md'), true)
  assert.equal(sameDocumentPath('notes.md', '/w/docs/notes.md'), true)
  assert.equal(sameDocumentPath('hernotes.md', '/w/docs/notes.md'), false)
  assert.equal(sameDocumentPath('other.md', '/w/docs/notes.md'), false)
})
