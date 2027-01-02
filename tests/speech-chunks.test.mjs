/**
 * Document speech travels as several request-sized chunks.
 *
 * The sidecar runs one job at a time and every request carries a deadline, so
 * one long synthesis would both time out and hold the worker against the
 * requests queued behind it. The splitter keeps the text intact and the
 * streamed path replays the chunks in order.
 */

import assert from 'node:assert/strict'
import test from 'node:test'

import { chunkSpeech } from '../lib/node/speech-chunks.js'
import { resolveEngineConfig, synthesizeSpeechStream } from '../lib/node/tts.js'

/** @returns a client double that records the requests it saw. */
function recordingClient() {
  const requests = []
  return {
    requests,
    describe: async () => ({ voices: [{ id: 'ru_m5' }] }),
    synthesizeStream: async (request, consume) => {
      requests.push(request)
      consume(new Uint8Array([request.text.length]))
      return { durationSec: request.text.length / 10 }
    },
  }
}

/** Engine configuration whose request budget is small enough to split. */
function config(maxChars = 40) {
  return resolveEngineConfig({
    engine: 'teratts', servicePath: '/svc', bundlePath: '/bundle', onnxRuntimePath: '',
    voice: '', codeBlockMode: 'brief', englishReading: 'auto', tableMode: 'full',
    modelVoiceMap: '{}', dictionary: '[]', maxChars, timeoutMs: 120_000,
  })
}

test('a short text stays one request', async () => {
  const client = recordingClient()
  await synthesizeSpeechStream(config(), { text: 'Короткая фраза.', format: 'text' }, () => undefined, { client })
  assert.equal(client.requests.length, 1)
  assert.equal(client.requests[0].text, 'Короткая фраза.')
})

test('a document is split at sentence ends and the frames still arrive in order', async () => {
  const text = [
    'Первое предложение документа.',
    'Второе предложение, тоже не короткое.',
    'Третье предложение завершает текст.',
  ].join(' ')
  const client = recordingClient()
  const chunks = []
  await synthesizeSpeechStream(config(40), { text, format: 'text', budget: 'document' }, chunk => { chunks.push(chunk) }, { client })
  assert.ok(client.requests.length > 1, 'the document travels as several requests')
  assert.equal(client.requests.map(request => request.text).join(''), text)
  for (const request of client.requests) {
    assert.ok(request.text.length <= 40, JSON.stringify(request.text))
    assert.match(request.text, /[.!?…](\s|$)$/, 'chunks end at a sentence where one fits')
  }
  assert.equal(chunks.length, client.requests.length, 'every request consumed its frame')
})

test('the streamed durations add up', async () => {
  const text = 'А'.repeat(120)
  const client = recordingClient()
  const answer = await synthesizeSpeechStream(config(40), { text, format: 'text', budget: 'document' }, () => undefined, { client })
  const total = client.requests.reduce((sum, request) => sum + request.text.length / 10, 0)
  assert.equal(answer.durationSec, total)
})

test('word timings shift onto the whole text clock', async () => {
  const text = 'Первое предложение. Второе предложение. Третье предложение.'
  const client = {
    describe: async () => ({ voices: [{ id: 'ru_m5' }] }),
    synthesizeStream: async (request) => {
      const start = request.text.trimEnd().length
      return {
        durationSec: request.text.length / 10,
        words: [{ start: 0.1, end: 0.5, startChar: 0, endChar: start }],
      }
    },
  }
  const answer = await synthesizeSpeechStream(
    config(40), { text, format: 'text', budget: 'document' }, () => undefined, { client },
  )
  const chunks = chunkSpeech(text, 40)
  assert.ok(chunks.length > 1)
  let charOffset = 0
  let timeOffset = 0
  answer.words.forEach((word, index) => {
    assert.equal(word.startChar, charOffset, 'char offset follows the chunk start')
    assert.equal(word.endChar, charOffset + chunks[index].trimEnd().length)
    assert.equal(word.start, timeOffset + 0.1, 'time offset follows the previous chunks')
    assert.equal(word.end, timeOffset + 0.5)
    charOffset += chunks[index].length
    timeOffset += chunks[index].length / 10
  })
  assert.equal(answer.text, text)
})

test('a break at the window edge never exceeds the budget', () => {
  const edge = `${'a'.repeat(40)}\n${'b'.repeat(10)}`
  for (const chunk of chunkSpeech(edge, 40)) assert.ok(chunk.length <= 40, chunk.length)
  assert.equal(chunkSpeech(edge, 40).join(''), edge)
})

test('the text survives the split without loss or addition', () => {
  const text = ['Абзац один. Абзац два!', '', 'Абзац три?', 'И хвост без точки'].join('\n')
  for (const maxChars of [1, 5, 12, 40, 1000]) {
    assert.equal(chunkSpeech(text, maxChars).join(''), text, `maxChars ${maxChars}`)
  }
})

test('a sentence longer than the budget breaks after a word', () => {
  const text = 'слово '.repeat(30).trim()
  const chunks = chunkSpeech(text, 40)
  assert.ok(chunks.length > 1)
  assert.equal(chunks.join(''), text)
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 40, JSON.stringify(chunk))
    assert.doesNotMatch(chunk, /^\S* \S*$/, 'no chunk ends mid-word')
  }
})

test('a single word longer than the budget is cut hard', () => {
  const text = 'а'.repeat(100)
  const chunks = chunkSpeech(text, 40)
  assert.deepEqual(chunks.map(chunk => chunk.length), [40, 40, 20])
  assert.equal(chunks.join(''), text)
})

test('empty text needs no request', () => {
  assert.deepEqual(chunkSpeech(''), [])
  assert.throws(() => chunkSpeech('текст', 0), RangeError)
})
test('the streamed path gives the first chunk a short warm-up budget', async () => {
  const text = Array.from({ length: 12 }, (_, index) => `Предложение номер ${index + 1}.`).join(' ')
  const client = recordingClient()
  await synthesizeSpeechStream(
    config(40), { text, format: 'text', budget: 'document' }, () => undefined, { client },
  )
  assert.ok(client.requests.length > 1, 'a long text still travels as several requests')
  assert.ok(client.requests[0].text.length <= 40, 'the warm-up budget never exceeds maxChars')
  assert.equal(client.requests.map(request => request.text).join(''), text)
  for (const request of client.requests.slice(1)) {
    assert.ok(request.text.length <= 40, JSON.stringify(request.text))
  }
})

test('the first chunk budget is a separate parameter and keeps the text whole', () => {
  const text = ['Первое предложение. ', 'Второе предложение. ', 'Третье предложение.'].join('')
  const progressive = chunkSpeech(text, 40, 25)
  assert.ok(progressive[0].length <= 25, progressive[0])
  assert.ok(progressive.length > 1)
  assert.equal(progressive.join(''), text)
  for (const chunk of progressive.slice(1)) assert.ok(chunk.length <= 40, chunk)
  assert.deepEqual(chunkSpeech(text, 40), chunkSpeech(text, 40, 40), 'the default keeps the full budget')
  assert.deepEqual(chunkSpeech('Коротко.', 40, 25), ['Коротко.'], 'a short text stays one chunk')
  assert.throws(() => chunkSpeech('текст', 40, 0), RangeError)
})

test('a warm-up budget larger than maxChars is capped by maxChars', () => {
  const text = 'а'.repeat(100)
  assert.deepEqual(chunkSpeech(text, 40, 1000).map(chunk => chunk.length), [40, 40, 20])
})

test('warm-up budgets grow toward maxChars instead of jumping after the first chunk', () => {
  // No sentence ends, line breaks or spaces: every cut lands on the budget.
  const text = 'а'.repeat(10000)
  const chunks = chunkSpeech(text, 4000, 120)
  assert.deepEqual(chunks.map(chunk => chunk.length), [120, 480, 1920, 4000, 3480])
  assert.equal(chunks.join(''), text)
})

test('streamed synthesis reports cumulative timings per chunk', async () => {
  const text = 'Первое предложение. Второе предложение. Третье предложение.'
  const client = {
    describe: async () => ({ voices: [{ id: 'ru_m5' }] }),
    synthesizeStream: async (request) => ({
      durationSec: request.text.length / 10,
      words: [{ start: 0.1, end: 0.5, startChar: 0, endChar: request.text.trimEnd().length }],
    }),
  }
  const updates = []
  await synthesizeSpeechStream(
    config(40), { text, format: 'text', budget: 'document' }, () => undefined,
    { client, onTimings: update => { updates.push(update) } },
  )
  assert.ok(updates.length > 1, 'one update per chunk with words')
  updates.forEach((update, index) => {
    assert.equal(update.text, text)
    assert.equal(update.complete, index === updates.length - 1)
    assert.ok(update.words.length >= 1)
    if (index > 0) {
      assert.ok(update.words.length >= updates[index - 1].words.length, 'words accumulate across chunks')
    }
  })
  assert.equal(updates.at(-1).complete, true)
  assert.equal(updates.at(-1).words.length, updates.at(-2).words.length, 'the final update repeats the complete list')
  assert.ok(updates.at(-1).words.every((word, index, all) => index === 0 || word.startChar > all[index - 1].startChar))
})

test('streamed synthesis reports one final update when the engine has no words', async () => {
  const client = recordingClient()
  const updates = []
  await synthesizeSpeechStream(
    config(40), { text: 'Короткая фраза.', format: 'text' }, () => undefined,
    { client, onTimings: update => { updates.push(update) } },
  )
  assert.deepEqual(updates, [{ text: 'Короткая фраза.', words: [], complete: true }])
})
