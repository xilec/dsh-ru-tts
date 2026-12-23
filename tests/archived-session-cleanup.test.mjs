import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cleanupArchivedSessionAudio } from '../lib/node/index.js'

test('cleanupArchivedSessionAudio removes the tts directory of a live session', async () => {
  const root = await mkdtemp(join(tmpdir(), 'archived-audio-'))
  const cwd = join(root, 'session')
  await mkdir(join(cwd, 'tts'), { recursive: true })
  await writeFile(join(cwd, 'tts', 'speech.wav'), 'data')
  const ctx = { sessions: { get: () => ({ header: { cwd } }) } }
  const logs = []
  await cleanupArchivedSessionAudio(ctx, 's1', { write: message => logs.push(message) })
  await assert.rejects(() => access(join(cwd, 'tts')))
  await rm(root, { recursive: true, force: true })
})

test('cleanupArchivedSessionAudio falls back to sessionPersistence for a cold session', async () => {
  const root = await mkdtemp(join(tmpdir(), 'archived-audio-'))
  const cwd = join(root, 'session')
  await mkdir(join(cwd, 'tts'), { recursive: true })
  await writeFile(join(cwd, 'tts', 'speech.wav'), 'data')
  const ctx = {
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async () => ({ header: { cwd } }) },
  }
  await cleanupArchivedSessionAudio(ctx, 's2')
  await assert.rejects(() => access(join(cwd, 'tts')))
  await rm(root, { recursive: true, force: true })
})

test('cleanupArchivedSessionAudio leaves an unknown session alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'archived-audio-'))
  const cwd = join(root, 'session')
  await mkdir(join(cwd, 'tts'), { recursive: true })
  await writeFile(join(cwd, 'tts', 'speech.wav'), 'data')
  const ctx = { sessions: { get: () => undefined }, sessionPersistence: { stat: async () => undefined } }
  await cleanupArchivedSessionAudio(ctx, 's3')
  await access(join(cwd, 'tts', 'speech.wav'))
  await rm(root, { recursive: true, force: true })
})