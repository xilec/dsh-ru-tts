/**
 * Audio end-to-end: the real sidecar, the real model bundle, the real
 * plugin, a scripted model. Skipped unless the engine is installed.
 * @module dsh-ru-tts/e2e/engine
 */

import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  ENGINE_SKIP, Harness, WEB_BUNDLES, expectedSampleRate, hasEngine, wavInfo,
} from './harness.mjs'
import { SCRIPTS } from './mock-llm/index.mjs'

describe('audio end-to-end', { concurrency: false, skip: hasEngine() ? false : ENGINE_SKIP }, () => {
  it('the agent tool writes a playable WAV into the session workspace', async () => {
    const harness = new Harness({ profile: 'tool' })
    try {
      const run = await harness.headless('[[say]] озвучь проверку')
      assert.equal(run.code, 0, `${run.stderr}\n${run.stdout}`)
      assert.match(run.text, /Готово\./, run.stdout)

      // The tool writes the WAV into <cwd>/tts; the headless turn uses the
      // harness root as its working directory.
      const dir = join(harness.root, 'tts')
      const files = readdirSync(dir).filter(name => name.endsWith('.wav'))
      assert.equal(files.length, 1, 'the tool must write one WAV into the workspace')

      const wav = harness.wav(join(dir, files[0]))
      assert.equal(wav.channels, 1)
      assert.equal(wav.sampleRate, expectedSampleRate())
      assert.equal(wav.bits, 16)
      assert.ok(wav.seconds > 0.5, `expected audible audio, got ${wav.seconds}s`)
    } finally {
      await harness.dispose()
    }
  })

  it('the Web routes synthesize rich, short and long text', async () => {
    const harness = new Harness({ profile: 'web', bundles: WEB_BUNDLES })
    const client = await harness.web()
    try {
      const status = await client.json('/api/ru-tts/status')
      assert.equal(status.status, 200)
      assert.equal(typeof status.body.ready, 'boolean')

      const rich = await client.request('/api/ru-tts/synthesize', {
        method: 'POST',
        body: { text: SCRIPTS.rich },
      })
      assert.equal(rich.status, 200)
      assert.equal(rich.headers.get('content-type'), 'audio/wav')
      const richWav = wavInfo(Buffer.from(await rich.arrayBuffer()))
      assert.equal(richWav.sampleRate, expectedSampleRate())
      assert.ok(richWav.seconds > 0.5, `expected audible audio, got ${richWav.seconds}s`)

      // A long reply needs several engine chunks; the audio must outlast a
      // single short sentence instead of being cut at the first chunk.
      const short = await client.request('/api/ru-tts/synthesize', { method: 'POST', body: { text: SCRIPTS.short } })
      const long = await client.request('/api/ru-tts/synthesize', { method: 'POST', body: { text: SCRIPTS.long } })
      assert.equal(short.status, 200)
      assert.equal(long.status, 200)
      const shortWav = wavInfo(Buffer.from(await short.arrayBuffer()))
      const longWav = wavInfo(Buffer.from(await long.arrayBuffer()))
      assert.equal(shortWav.sampleRate, expectedSampleRate())
      assert.ok(longWav.seconds > shortWav.seconds * 2, `long ${longWav.seconds}s vs short ${shortWav.seconds}s`)
    } finally {
      await client.stop()
      await harness.dispose()
    }
  })
})
