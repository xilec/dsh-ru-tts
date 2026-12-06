import test from 'node:test'
import assert from 'node:assert/strict'
import { OPUS_CONTENT_TYPE, opusEncoderArgs } from '../lib/node/opus-stream.js'

test('opusEncoderArgs asks ffmpeg for a live Opus WebM stream', () => {
  const args = opusEncoderArgs(44_100)
  assert.equal(OPUS_CONTENT_TYPE, 'audio/webm; codecs=opus')
  assert.deepEqual(args.slice(0, 2), ['-hide_banner', '-loglevel'])
  assert.deepEqual(args.slice(args.indexOf('-f'), args.indexOf('-f') + 2), ['-f', 's16le'])
  assert.deepEqual(args.slice(args.indexOf('-ar'), args.indexOf('-ar') + 2), ['-ar', '44100'])
  assert.deepEqual(args.slice(args.indexOf('-ac'), args.indexOf('-ac') + 2), ['-ac', '1'])
  assert.ok(args.includes('libopus'))
  assert.deepEqual(args.slice(args.indexOf('-f', 4), args.indexOf('-f', 4) + 2), ['-f', 'webm'])
  assert.ok(args.includes('-live'))
  assert.ok(args.includes('-flush_packets'))
  assert.equal(args[args.indexOf('-cluster_time_limit') + 1], '200')
  assert.equal(args.at(-1), 'pipe:1')
})
