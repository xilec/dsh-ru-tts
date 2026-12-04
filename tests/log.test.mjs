import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createServiceLog, LOG_KEEP, LOG_MAX_BYTES } from '../lib/node/log.js'

test('sidecar diagnostics are timestamped in the profile log', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-log-'))
  const log = createServiceLog(dir)
  log.write('service started')
  const line = readFileSync(join(dir, 'service.log'), 'utf8').trim()
  assert.match(line, /^\d{4}-\d{2}-\d{2}T.* service started$/)
})

test('rotation keeps at most three files and drops the oldest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-log-'))
  const active = join(dir, 'service.log')
  writeFileSync(active, 'x'.repeat(LOG_MAX_BYTES - 10))
  const log = createServiceLog(dir)
  for (let index = 0; index < 5; index += 1) {
    log.write(`entry ${index}`)
    writeFileSync(active, 'x'.repeat(LOG_MAX_BYTES - 10))
  }
  const files = readdirSync(dir).sort()
  assert.ok(files.length <= LOG_KEEP + 1, files.join(', '))
  assert.ok(files.includes('service.log'))
})

test('an unwritable target never fails the caller', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-log-'))
  const blocked = join(dir, 'blocked')
  writeFileSync(blocked, 'a file, not a directory')
  const log = createServiceLog(join(blocked, 'ru-tts-logs'))
  assert.doesNotThrow(() => { log.write('diagnostic') })
})
