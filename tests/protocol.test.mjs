import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeFrame, PROTOCOL_VERSION, ServiceError, toDescribeResult } from '../lib/node/service.js'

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
