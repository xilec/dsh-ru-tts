import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSayTool, SAY_TOOL, speechFileName, SPEECH_DIR, wavDurationMs } from '../lib/node/tool.js'

/** Canonical 44-byte PCM16 WAV with 44100 samples of silence (1 second). */
function wav() {
  const bytes = Buffer.alloc(44 + 44100 * 2)
  bytes.write('RIFF', 0, 'ascii')
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVE', 8, 'ascii')
  bytes.write('fmt ', 12, 'ascii')
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(44100, 24)
  bytes.writeUInt32LE(88200, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36, 'ascii')
  bytes.writeUInt32LE(44100 * 2, 40)
  return new Uint8Array(bytes)
}

test('the tool writes the WAV under <cwd>/tts and reports path, bytes and duration', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-say-'))
  const tool = createSayTool({ synthesize: async () => wav() })
  assert.equal(tool.name, SAY_TOOL)
  const result = await tool.execute({ text: 'Привет' }, { agent: { session: { header: { cwd } } } })
  assert.ok(result.path.startsWith(join(cwd, SPEECH_DIR)))
  assert.match(result.path, /speech-.*\.wav$/)
  assert.equal(result.bytes, wav().length)
  assert.equal(result.durationMs, 1000)
  assert.deepEqual(readdirSync(join(cwd, SPEECH_DIR)), [result.path.split('/').at(-1)])
  assert.deepEqual(readFileSync(result.path), Buffer.from(wav()))
})

test('a missing workspace fails the tool before synthesis', async () => {
  let calls = 0
  const tool = createSayTool({ synthesize: async () => { calls += 1; return wav() } })
  await assert.rejects(tool.execute({ text: 'x' }, {}), /No session workspace/)
  assert.equal(calls, 0)
})

test('a failed write fails the tool instead of returning a path', async () => {
  const tool = createSayTool({ synthesize: async () => wav() })
  const blocked = join(mkdtempSync(join(tmpdir(), 'dsh-ru-tts-say-')), 'a-file')
  writeFileSync(blocked, 'not a directory')
  await assert.rejects(
    tool.execute({ text: 'x' }, { agent: { session: { header: { cwd: blocked } } } }),
    /could not write the speech file/,
  )
})

test('empty text is refused', async () => {
  const tool = createSayTool({ synthesize: async () => wav() })
  await assert.rejects(tool.execute({ text: '  ' }, { agent: { session: { header: { cwd: '/tmp' } } } }), /Missing the text/)
})

test('file names are sortable and collision-resistant', () => {
  assert.match(speechFileName(0, 'abcdefgh-ijkl'), /^speech-19700101-000000-abcdefgh\.wav$/)
})

test('wavDurationMs refuses a non-canonical header', () => {
  assert.equal(wavDurationMs(new Uint8Array([1, 2, 3])), 0)
})
