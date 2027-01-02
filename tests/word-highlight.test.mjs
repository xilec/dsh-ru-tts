/**
 * Current-word highlight: the tokenizer, the alignment, the active-word rule
 * and the controller's clearing contract. The DOM range itself is exercised by
 * the browser suite; here only the pure input and the registry effects.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acceptAlignment, activeWord, alignTokens, clearHighlightPaint, codeUnitOffset,
  HIGHLIGHT_NAME, normalizeToken, spokenTokens, supportsHighlight, tokenize, WordHighlighter,
  buildRenderedIndex, locateOffset,
} from '../lib/node/client/word-highlight.js'

const words = [
  { start: 0.1, end: 0.4, startChar: 0, endChar: 6 },
  { start: 0.4, end: 0.7, startChar: 7, endChar: 10 },
  { start: 0.8, end: 1.2, startChar: 11, endChar: 16 },
]

test('normalizeToken ignores case, punctuation and symbols', () => {
  assert.equal(normalizeToken('Привет,'), 'привет')
  assert.equal(normalizeToken('**мир**'), 'мир')
  assert.equal(normalizeToken('42.'), '42')
  assert.equal(normalizeToken('—'), '')
})

test('tokenize keeps codepoint ranges for surrogate pairs', () => {
  const text = 'a😀 b'
  assert.deepEqual(tokenize(text).map(token => token.text), ['a😀', 'b'])
  assert.deepEqual(tokenize(text).map(token => [token.start, token.end]), [[0, 2], [3, 4]])
  assert.deepEqual(tokenize('   '), [])
})


/** A minimal DOM node for the index builder: text or an element with children. */
function fakeText(data) {
  return { nodeType: 3, data, parentElement: null }
}

function fakeElement(tag, children = []) {
  const element = {
    nodeType: 1,
    tagName: tag,
    childNodes: children,
    parentElement: null,
    checkVisibility: () => true,
    closest: () => null,
    getClientRects: () => [{}],
  }
  for (const child of children) child.parentElement = element
  return element
}

test('buildRenderedIndex joins inline splits and separates blocks', () => {
  const savedNode = globalThis.Node
  globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 }
  try {
    const inline = fakeText('мир!')
    const root = fakeElement('DIV', [
      fakeElement('P', [fakeText('Привет, '), fakeElement('STRONG', [inline])]),
      fakeElement('P', [fakeText('Второй')]),
    ])
    const index = buildRenderedIndex(root)
    assert.equal(index.length, 19)
    assert.deepEqual(index.tokens.map(token => token.text), ['Привет,', 'мир!', 'Второй'])
    assert.deepEqual(index.tokens.map(token => [token.start, token.end]), [[0, 7], [8, 12], [13, 19]])
    assert.deepEqual(locateOffset(index, 8), { node: inline, offset: 0 }, 'a start boundary lands in the next node')
    assert.deepEqual(locateOffset(index, 7, 'end'), { node: index.segments[0].node, offset: 7 })
    assert.deepEqual(locateOffset(index, 12, 'end'), { node: inline, offset: 4 })
    assert.equal(locateOffset(index, 20), null)
  } finally {
    globalThis.Node = savedNode
  }
})

test('spokenTokens slices the take text by the timed ranges', () => {
  assert.deepEqual(spokenTokens({ text: 'Привет мир', words }), [
    { text: 'Привет', start: 0, end: 6 },
    { text: 'мир', start: 7, end: 10 },
  ])
  assert.deepEqual(spokenTokens({ text: 'коротко', words }), [
    { text: 'коротк', start: 0, end: 6 },
  ], 'ranges past the text are clamped, then dropped when empty')
  assert.deepEqual(spokenTokens({ text: 'x', words: [{ start: 0, end: 1, startChar: 5, endChar: 9 }] }), [])
})

test('alignTokens follows the rendered reading order across omitted text', () => {
  const spoken = tokenize('Привет мир снова')
  const rendered = tokenize('Код пропущен. Привет мир снова')
  assert.deepEqual(alignTokens(spoken, rendered), [2, 3, 4])

  const dotted = alignTokens(tokenize('Привет мир'), tokenize('Привет, мир!'))
  assert.deepEqual(dotted, [0, 1])

  const lost = alignTokens(tokenize('раз два'), tokenize('совсем другое'))
  assert.deepEqual(lost, [null, null])
})

test('alignTokens resumes after a rendered run the speech omitted', () => {
  // Announce mode replaces a whole table with one note while the answer still
  // renders the table, so the rendered stream gains a run no spoken token owns.
  const spoken = tokenize('До таблицы. Далее таблица. Alt остаётся живым.')
  const rendered = tokenize([
    'До таблицы.',
    'Режим', 'Пропускать', 'Описание', 'Описание', 'и', 'ссылка',
    'Схема', 'зала', 'a.png', 'Схема', 'без', 'описания', 'a.png',
    'Alt остаётся живым.',
  ].join(' '))
  const aligned = alignTokens(spoken, rendered)
  const alt = rendered.findIndex(token => token.text === 'Alt')
  assert.ok(alt > 8, 'the omitted table is longer than a small lookahead')
  assert.deepEqual(aligned, [0, 1, null, null, alt, alt + 1, alt + 2])
  assert.deepEqual(acceptAlignment(spoken, aligned), [0, 1, null, null, alt, alt + 1, alt + 2])
})

test('alignTokens keeps the exact alignment budget boundary', () => {
  const make = count => Array.from({ length: count }, () => ({ text: 'a', start: 0, end: 1 }))
  const atBudget = alignTokens(make(3000), make(3000))
  assert.equal(atBudget.filter(value => value !== null).length, 3000, 'the exact budget still aligns')
  const overBudget = alignTokens(make(3001), make(3001))
  assert.equal(overBudget.filter(value => value !== null).length, 0, 'one pair over the budget is skipped')
})

test('acceptAlignment rejects an answer that agrees too little', () => {
  const spoken = tokenize('a b c d')
  const half = acceptAlignment(spoken, [0, 1, null, null])
  assert.deepEqual(half, [0, 1, null, null])
  assert.equal(acceptAlignment(spoken, [0, null, null, null]), null)
  assert.equal(acceptAlignment([], []), null)
})

test('activeWord keeps the current word through a gap and stops after the last', () => {
  assert.equal(activeWord([], 1), -1)
  assert.equal(activeWord(words, -0.1), -1)
  assert.equal(activeWord(words, 0.05), 0, 'before the first word paints it')
  assert.equal(activeWord(words, 0.1), 0)
  assert.equal(activeWord(words, 0.39), 0)
  assert.equal(activeWord(words, 0.5), 1)
  assert.equal(activeWord(words, 0.75), 2, 'a gap resolves to the upcoming word')
  assert.equal(activeWord(words, 1.2), -1, 'past the last word selects none')
  assert.equal(activeWord(words, Number.NaN), -1)
})

test('codeUnitOffset converts codepoints to UTF-16 offsets', () => {
  assert.equal(codeUnitOffset('abc', 0), 0)
  assert.equal(codeUnitOffset('a😀b', 2), 3)
  assert.equal(codeUnitOffset('abc', 10), 3)
})

test('the node test environment cannot paint and the controller is inert', () => {
  assert.equal(supportsHighlight(), false)
  clearHighlightPaint()

  const deleted = []
  const highlighter = new WordHighlighter({
    row: () => null,
    position: () => 0,
    timings: () => ({ text: 'Привет', words }),
  }, {
    registry: { set: () => { throw new Error('must not paint') }, delete: name => { deleted.push(name); return true } },
    createHighlight: () => ({}),
  })
  highlighter.setEnabled(true)
  assert.deepEqual(deleted, [], 'no row means nothing to paint or clear')
  assert.equal(highlighter.paintedText(), null)
  assert.equal(highlighter.hasPaint(), false)
  highlighter.setEnabled(false)
  highlighter.clear()
  highlighter.clear()
  assert.equal(deleted.length, 0, 'clearing an absent paint never touches the registry')
  highlighter.dispose()
})

test('the controller moves one live range and every exit collapses before deleting', () => {
  const savedNode = globalThis.Node
  const savedDocument = globalThis.document
  globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 }
  const textNode = fakeText('Привет мир')
  textNode.isConnected = true
  const row = fakeElement('P', [textNode])
  const calls = []
  globalThis.document = {
    createRange: () => ({
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      setStart(node, offset) { this.startContainer = node; this.startOffset = offset },
      setEnd(node, offset) { this.endContainer = node; this.endOffset = offset },
      collapse() {
        calls.push('collapse')
        this.endContainer = this.startContainer
        this.endOffset = this.startOffset
      },
      toString() { return this.startContainer.data.slice(this.startOffset, this.endOffset) },
    }),
  }
  try {
    const painted = new Map()
    const registry = {
      set: (name, value) => { calls.push(`set:${name}`); painted.set(name, value) },
      delete: name => { calls.push(`delete:${name}`); return painted.delete(name) },
      get: name => painted.get(name),
    }
    let position = 0.2
    let timings = { text: 'Привет мир', words }
    const highlighter = new WordHighlighter({
      row: () => row,
      position: () => position,
      timings: () => timings,
    }, { registry, createHighlight: range => ({ range }), requestFrame: () => 1, cancelFrame: () => {} })

    highlighter.setEnabled(true)
    const entry = painted.get(HIGHLIGHT_NAME)
    assert.equal(highlighter.hasPaint(), true)
    assert.equal(highlighter.paintedText(), 'Привет')
    assert.ok(entry !== undefined)

    // A word change must move the live range, not replace the registry entry:
    // WebKit leaves the previous word painted when `set()` replaces it.
    position = 0.5
    highlighter.refresh()
    assert.equal(painted.get(HIGHLIGHT_NAME), entry, 'the registry entry is reused')
    assert.equal(highlighter.paintedText(), 'мир')

    // The entry going away under us is repaired, not ignored.
    painted.delete(HIGHLIGHT_NAME)
    highlighter.refresh()
    assert.equal(painted.get(HIGHLIGHT_NAME), entry)

    // Past the last word, an unknown position and a take without timings keep
    // the first word marked instead of leaving the answer unmarked.
    position = 5
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'Привет')
    position = Number.NaN
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'Привет')
    highlighter.setEnabled(false)
    timings = null
    highlighter.setEnabled(true)
    assert.equal(highlighter.paintedText(), 'Привет')

    // Timings arriving after the press must move the paint without another.
    timings = { text: 'Привет мир', words }
    position = 0.5
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'мир')

    // A timed word with an empty slice must not shift the alignment indices.
    timings = {
      text: 'Привет мир',
      words: [
        { start: 0, end: 0.4, startChar: 0, endChar: 0 },
        { start: 0.4, end: 0.8, startChar: 7, endChar: 10 },
      ],
    }
    position = 0.6
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'мир')

    // A wordless position marks the first rendered word even when the coverage
    // was rejected, while a selected word with rejected coverage stays blank.
    timings = {
      text: 'совсем другое',
      words: [
        { start: 0.1, end: 0.6, startChar: 0, endChar: 6 },
        { start: 0.6, end: 1.1, startChar: 7, endChar: 13 },
      ],
    }
    position = 5
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'Привет', 'a wordless position still marks the first word')
    position = 0.5
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), null, 'rejected coverage hides a selected word')

    // Before playback the first timed word may be an unrendered note; the
    // press still marks the first rendered word, then follows the alignment.
    timings = {
      text: 'Код пропущен Привет мир',
      words: [
        { start: 0.1, end: 0.2, startChar: 0, endChar: 3 },
        { start: 0.2, end: 0.3, startChar: 4, endChar: 12 },
        { start: 0.3, end: 0.4, startChar: 13, endChar: 19 },
        { start: 0.4, end: 0.5, startChar: 20, endChar: 23 },
      ],
    }
    position = 0
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'Привет', 'before playback the first rendered word is marked')
    position = 0.45
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'мир', 'the aligned word is painted once playback starts')

    // Delete alone can leave pixels behind (WebKit bug 305649): collapse first.
    calls.length = 0
    highlighter.clear()
    assert.deepEqual(calls, ['collapse', `delete:${HIGHLIGHT_NAME}`])
    assert.equal(highlighter.hasPaint(), false)
    assert.equal(painted.size, 0)

    highlighter.setEnabled(true)
    highlighter.setEnabled(false)
    assert.equal(painted.size, 0, 'turning the latch off clears the paint')
    highlighter.dispose()
  } finally {
    globalThis.Node = savedNode
    globalThis.document = savedDocument
  }
})

test('an oversized alignment is skipped instead of scanning the budget', () => {
  const savedNode = globalThis.Node
  const savedDocument = globalThis.document
  globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 }
  // 3001 identical tokens exceed the 9,000,000-pair alignment budget.
  const count = 3001
  const text = Array.from({ length: count }, () => 'a').join(' ')
  const timedWords = Array.from({ length: count }, (_, index) => ({
    start: index * 0.5,
    end: index * 0.5 + 0.5,
    startChar: index * 2,
    endChar: index * 2 + 1,
  }))
  const textNode = fakeText(text)
  textNode.isConnected = true
  const row = fakeElement('P', [textNode])
  const painted = new Map()
  globalThis.document = {
    createRange: () => ({
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      setStart(node, offset) { this.startContainer = node; this.startOffset = offset },
      setEnd(node, offset) { this.endContainer = node; this.endOffset = offset },
      collapse() { this.endContainer = this.startContainer; this.endOffset = this.startOffset },
      toString() { return this.startContainer.data.slice(this.startOffset, this.endOffset) },
    }),
  }
  try {
    let position = 0.5
    const timings = { text, words: timedWords }
    const highlighter = new WordHighlighter({
      row: () => row,
      position: () => position,
      timings: () => timings,
    }, {
      registry: {
        set: (name, value) => { painted.set(name, value) },
        delete: name => painted.delete(name),
        get: name => painted.get(name),
      },
      createHighlight: range => ({ range }),
      requestFrame: () => 1,
      cancelFrame: () => {},
    })

    highlighter.setEnabled(true)
    assert.equal(highlighter.paintedText(), null, 'an over-budget row shows no played word')
    assert.equal(painted.size, 0)

    // The first-word fallback still holds when no timed word is selected.
    position = -1
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'a')
    highlighter.dispose()
  } finally {
    globalThis.Node = savedNode
    globalThis.document = savedDocument
  }
})
test('incomplete timings hold the last arrived word until they complete', () => {
  const savedNode = globalThis.Node
  const savedDocument = globalThis.document
  globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 }
  const textNode = fakeText('Привет мир ещё')
  textNode.isConnected = true
  const row = fakeElement('P', [textNode])
  const painted = new Map()
  globalThis.document = {
    createRange: () => ({
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      setStart(node, offset) { this.startContainer = node; this.startOffset = offset },
      setEnd(node, offset) { this.endContainer = node; this.endOffset = offset },
      collapse() { this.endContainer = this.startContainer; this.endOffset = this.startOffset },
      toString() { return this.startContainer.data.slice(this.startOffset, this.endOffset) },
    }),
  }
  try {
    let position = 0.2
    let timings = { text: 'Привет мир ещё', words: [words[0], words[1]], complete: false }
    const highlighter = new WordHighlighter({
      row: () => row,
      position: () => position,
      timings: () => timings,
    }, {
      registry: {
        set: (name, value) => { painted.set(name, value) },
        delete: name => painted.delete(name),
        get: name => painted.get(name),
      },
      createHighlight: range => ({ range }),
      requestFrame: () => 1,
      cancelFrame: () => {},
    })

    highlighter.setEnabled(true)
    assert.equal(highlighter.paintedText(), 'Привет')
    position = 0.5
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'мир')

    // Past the last arrived word while the list is incomplete: hold it.
    position = 5
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'мир', 'the last known word is held')

    // The next chunk completes the list; the position now selects the third word.
    timings = { text: 'Привет мир ещё', words, complete: false }
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'ещё', 'new words move the paint at once')

    // Completed timings keep the documented past-the-last-word fallback.
    timings = { text: 'Привет мир ещё', words, complete: true }
    position = 5
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'Привет', 'complete timings mark the first word past the end')

    // An unknown or negative position still marks the first word while partial.
    timings = { text: 'Привет мир ещё', words: [words[0]], complete: false }
    position = Number.NaN
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'Привет')
    position = -1
    highlighter.refresh()
    assert.equal(highlighter.paintedText(), 'Привет')
    highlighter.dispose()
  } finally {
    globalThis.Node = savedNode
    globalThis.document = savedDocument
  }
})
