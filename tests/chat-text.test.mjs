import test from 'node:test'
import assert from 'node:assert/strict'
import { selectedModelOf, speakableTextFor, speechModelFor, speechQueue } from '../lib/node/client/chat-text.js'

/** Build one assistant-step Chat node as the ui-chat contract materializes it. */
function assistantNode({ anchorSeq, turn, messageId, blocks, visibility = 'visible', requestConfig, providerMetadata }) {
  return {
    kind: 'assistant-step',
    target: 'chat',
    anchorSeq,
    visibility,
    location: { kind: 'turn', turn: { turn } },
    data: {
      status: 'settled',
      turn,
      step: 0,
      blocks,
      time: 0,
      finalNode: {
        kind: 'assistant',
        seq: anchorSeq,
        messageId,
        time: 0,
        turn,
        step: 0,
        blocks,
        ...(requestConfig === undefined ? {} : { requestConfig }),
        ...(providerMetadata === undefined ? {} : { providerMetadata }),
      },
    },
  }
}

const blocks = [
  { kind: 'text', text: '第一段。' },
  { kind: 'reasoning', text: '内部推理不应被朗读。' },
  { kind: 'tool-call', callId: 'c1', name: 'bash', argsRaw: '{}' },
  { kind: 'text', text: '第二段。' },
]

test('speakableTextFor returns only the message prose', () => {
  const node = assistantNode({ anchorSeq: 10, turn: 1, messageId: 'm1', blocks })
  const snapshot = { nodes: { values: () => [node] } }
  assert.equal(speakableTextFor(snapshot, 'm1'), '第一段。\n第二段。')
})

test('speakableTextFor ignores reasoning and tool blocks and other messages', () => {
  const mine = assistantNode({ anchorSeq: 10, turn: 1, messageId: 'm1', blocks })
  const other = assistantNode({ anchorSeq: 4, turn: 1, messageId: 'm0', blocks: [{ kind: 'text', text: '别人的。' }] })
  const snapshot = { nodes: { values: () => [other, mine] } }
  assert.equal(speakableTextFor(snapshot, 'm1'), '第一段。\n第二段。')
})

test('speakableTextFor returns undefined for a message outside the loaded window', () => {
  const node = assistantNode({ anchorSeq: 10, turn: 1, messageId: 'm1', blocks })
  const snapshot = { nodes: { values: () => [node] } }
  assert.equal(speakableTextFor(snapshot, 'missing'), undefined)
})

test('speakableTextFor prefers the visible rendering of a duplicated message', () => {
  const hidden = assistantNode({ anchorSeq: 10, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: '折叠的。' }], visibility: 'hidden' })
  const visible = assistantNode({ anchorSeq: 11, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: '可见的。' }] })
  const snapshot = { nodes: { values: () => [hidden, visible] } }
  assert.equal(speakableTextFor(snapshot, 'm1'), '可见的。')
})

test('speechQueue lists answers once, in transcript order', () => {
  const first = assistantNode({ anchorSeq: 2, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: 'Первый ответ.' }] })
  const folded = assistantNode({
    anchorSeq: 9,
    turn: 2,
    messageId: 'm2',
    blocks: [{ kind: 'text', text: 'Свёрнутый.' }],
    visibility: 'hidden',
  })
  const visible = assistantNode({ anchorSeq: 10, turn: 2, messageId: 'm2', blocks: [{ kind: 'text', text: 'Второй ответ.' }] })
  const snapshot = { nodes: { values: () => [visible, first, folded] } }
  assert.deepEqual(speechQueue(snapshot).map(entry => [entry.messageId, entry.text]), [
    ['m1', 'Первый ответ.'],
    ['m2', 'Второй ответ.'],
  ])
})

test('speechQueue skips messages without speakable prose', () => {
  const node = assistantNode({
    anchorSeq: 1,
    turn: 1,
    messageId: 'm1',
    blocks: [{ kind: 'reasoning', text: '内部推理。' }],
  })
  assert.deepEqual(speechQueue({ nodes: { values: () => [node] } }), [])
})

test('speechQueue carries the model that produced each answer', () => {
  const configured = assistantNode({
    anchorSeq: 1,
    turn: 1,
    messageId: 'm1',
    blocks: [{ kind: 'text', text: 'Первый.' }],
    requestConfig: { provider: 'p', model: 'model-a' },
  })
  const metadataOnly = assistantNode({
    anchorSeq: 2,
    turn: 1,
    messageId: 'm2',
    blocks: [{ kind: 'text', text: 'Второй.' }],
    providerMetadata: { provider: 'p', model: 'model-b' },
  })
  const neither = assistantNode({ anchorSeq: 3, turn: 1, messageId: 'm3', blocks: [{ kind: 'text', text: 'Третий.' }] })
  const entries = speechQueue({ nodes: { values: () => [configured, metadataOnly, neither] } })
  assert.deepEqual(entries.map(entry => [entry.messageId, entry.model]), [
    ['m1', 'model-a'],
    ['m2', 'model-b'],
    ['m3', undefined],
  ])
})

test('the request config model wins over the provider metadata one', () => {
  const node = assistantNode({
    anchorSeq: 1,
    turn: 1,
    messageId: 'm1',
    blocks: [{ kind: 'text', text: 'Ответ.' }],
    requestConfig: { provider: 'p', model: 'model-a' },
    providerMetadata: { provider: 'p', model: 'model-b' },
  })
  const snapshot = { nodes: { values: () => [node] } }
  assert.equal(speechModelFor(snapshot, 'm1'), 'model-a')
  assert.equal(speechModelFor(snapshot, 'missing'), undefined)
})

test('a hidden duplicate supplies the model when the visible copy lacks one', () => {
  const hidden = assistantNode({
    anchorSeq: 10,
    turn: 1,
    messageId: 'm1',
    blocks: [{ kind: 'text', text: 'Свёрнутый.' }],
    visibility: 'hidden',
    requestConfig: { provider: 'p', model: 'model-a' },
  })
  const visible = assistantNode({ anchorSeq: 11, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: 'Видимый.' }] })
  const snapshot = { nodes: { values: () => [hidden, visible] } }
  assert.equal(speechModelFor(snapshot, 'm1'), 'model-a')
  assert.equal(speechQueue(snapshot)[0].model, 'model-a')
})

test('a Chat record without model metadata falls back to the Session selection', () => {
  const node = assistantNode({ anchorSeq: 1, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: 'Ответ.' }] })
  const snapshot = { nodes: { values: () => [node] } }
  assert.equal(speechModelFor(snapshot, 'm1', ' model-b '), 'model-b')
  assert.equal(speechModelFor(snapshot, 'm1'), undefined)
})

test('a message outside the window never borrows the Session selection', () => {
  const node = assistantNode({ anchorSeq: 1, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: 'Ответ.' }] })
  const snapshot = { nodes: { values: () => [node] } }
  assert.equal(speechModelFor(snapshot, 'missing', 'model-b'), undefined)
})

test('speechQueue fills answers without metadata with the Session selection', () => {
  const withModel = assistantNode({
    anchorSeq: 1,
    turn: 1,
    messageId: 'm1',
    blocks: [{ kind: 'text', text: 'Первый.' }],
    requestConfig: { provider: 'p', model: 'model-a' },
  })
  const withoutModel = assistantNode({
    anchorSeq: 2,
    turn: 1,
    messageId: 'm2',
    blocks: [{ kind: 'text', text: 'Второй.' }],
  })
  const entries = speechQueue({ nodes: { values: () => [withModel, withoutModel] } }, ' model-b ')
  assert.deepEqual(entries.map(entry => [entry.messageId, entry.model]), [
    ['m1', 'model-a'],
    ['m2', 'model-b'],
  ])
})

test('a single-turn usage route identifies the exact closing answer model', () => {
  const answer = assistantNode({ anchorSeq: 1, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: 'Ответ.' }] })
  const tail = {
    kind: 'turn-tail',
    anchorSeq: 2,
    visibility: 'visible',
    data: {
      turn: 1,
      closing: { finalNode: { messageId: 'm1' } },
      tokenUsage: { routes: [{ provider: 'p', model: ' model-b ' }] },
    },
  }
  const snapshot = { nodes: { values: () => [answer, tail] } }
  assert.equal(speechModelFor(snapshot, 'm1', 'model-fallback'), 'model-b')
  assert.equal(speechQueue(snapshot, 'model-fallback')[0].model, 'model-b')
})

test('several usage routes leave the closing answer to the Session selection', () => {
  const answer = assistantNode({ anchorSeq: 1, turn: 1, messageId: 'm1', blocks: [{ kind: 'text', text: 'Ответ.' }] })
  const tail = {
    kind: 'turn-tail',
    anchorSeq: 2,
    visibility: 'visible',
    data: {
      turn: 1,
      closing: { finalNode: { messageId: 'm1' } },
      tokenUsage: { routes: [{ provider: 'p', model: 'model-b' }, { provider: 'p', model: 'model-c' }] },
    },
  }
  const snapshot = { nodes: { values: () => [answer, tail] } }
  assert.equal(speechModelFor(snapshot, 'm1', 'model-fallback'), 'model-fallback')
})

test('the Session selection prefers the last used model and trims it', () => {
  assert.equal(selectedModelOf({ lastUsed: { model: ' model-a ' }, next: { model: 'model-b' } }), 'model-a')
  assert.equal(selectedModelOf({ lastUsed: null, next: { model: ' model-b ' } }), 'model-b')
  assert.equal(selectedModelOf({ lastUsed: { model: '  ' } }), undefined)
  assert.equal(selectedModelOf(undefined), undefined)
})
