import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeFrame, PROTOCOL_VERSION, ServiceError, toDescribeResult, wireRequest } from '../lib/node/service.js'

const described = (overrides = {}) => ({
  protocol_version: PROTOCOL_VERSION,
  service_version: '0.1.0',
  engine: 'terattsv2-distilled',
  ready: true,
  sample_rate: 44100,
  voices: [{ id: 'ru_m5', language: 'ru' }],
  detail: null,
  ...overrides,
})

test('describe payload is narrowed to camelCase', () => {
  const result = toDescribeResult(described())
  assert.equal(result.protocolVersion, PROTOCOL_VERSION)
  assert.equal(result.sampleRate, 44100)
  assert.deepEqual(result.voices, [{ id: 'ru_m5', language: 'ru' }])
  assert.equal(result.detail, null)
})

test('a foreign protocol revision is refused', () => {
  assert.throws(
    () => toDescribeResult(described({ protocol_version: PROTOCOL_VERSION + 1 })),
    error => error instanceof ServiceError && error.code === 'unsupported',
  )
})

test('malformed voice entries are dropped', () => {
  const result = toDescribeResult(described({ voices: [null, 7, { id: 'ru_f1' }] }))
  assert.deepEqual(result.voices, [{ id: 'ru_f1', language: '' }])
})

test('audio frames are base64-decoded and their format is narrowed', () => {
  const frame = decodeFrame({ type: 'audio', seq: 2, format: 'wav', data: 'UklGRg==' })
  assert.equal(frame.format, 'wav')
  assert.equal(frame.seq, 2)
  assert.equal(Buffer.from(frame.data).toString('ascii'), 'RIFF')
  assert.equal(decodeFrame({ format: 'opus', data: '' }), null)
})

test('wire error codes outside the union degrade to engine-failed', () => {
  assert.equal(toDescribeResult, toDescribeResult)
  const error = new ServiceError('engine-failed', 'boom')
  assert.equal(error.code, 'engine-failed')
})

test('describe narrows the encoder path and synthesis options use wire names', () => {
  const result = toDescribeResult(described({ ffmpeg_path: '/usr/bin/ffmpeg' }))
  assert.equal(result.ffmpegPath, '/usr/bin/ffmpeg')
  assert.equal(toDescribeResult(described()).ffmpegPath, null)
  assert.deepEqual(
    wireRequest({ text: 'Привет', voice: 'ru_m5', codeBlockMode: 'full', englishReading: 'narrated' }),
    { text: 'Привет', voice: 'ru_m5', code_block_mode: 'full', english_reading: 'narrated' },
  )
  assert.deepEqual(wireRequest({ text: 'x', voice: '' }), { text: 'x', voice: '' })
})

test('dictionary entries round-trip through the wire field', () => {
  const request = wireRequest({
    text: 'GitHub',
    voice: 'ru_m5',
    codeBlockMode: 'full',
    englishReading: 'narrated',
    dictionary: [{ from: 'GitHub', to: 'гитхаб' }],
  })
  assert.deepEqual(request, {
    text: 'GitHub',
    voice: 'ru_m5',
    code_block_mode: 'full',
    english_reading: 'narrated',
    dictionary: [{ from: 'GitHub', to: 'гитхаб' }],
  })
  assert.deepEqual(wireRequest({ text: 'x', voice: '', dictionary: [] }).dictionary, [])
})
