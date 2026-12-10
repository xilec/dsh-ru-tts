/**
 * End-to-end check of the real engine path: spawn the built
 * `dsh-ru-tts-service`, load the selected engine's bundle, synthesize a
 * sentence and write the WAV. This is the same client and protocol the plugin
 * uses at runtime, so a green run proves Host → sidecar → engine wiring.
 *
 * Needs a release service (`just service-build`) and a bundle; ONNX Runtime must
 * be visible through `ORT_DYLIB_PATH` unless the bundle ships its own library.
 * The default engine is GigaEdge; set `DSH_RU_TTS_ENGINE=teratts` for a
 * TeraTTSv2 run.
 *
 * Usage: node scripts/live-e2e.mjs [text] [output.wav]
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { resolveBundlePath, resolveServicePath, ServiceClient } from '../lib/node/service.js'

const text = process.argv[2] ?? 'Привет! Это проверка локального синтеза речи: один, два, три.'
const output = process.argv[3] ?? 'tmp/live-e2e.wav'

if ((process.env.ORT_DYLIB_PATH ?? '').trim() === '') {
  console.warn('live-e2e: ORT_DYLIB_PATH is not set; the sidecar will only start if the bundle ships ONNX Runtime.')
}

const engine = (process.env.DSH_RU_TTS_ENGINE ?? '').trim() === 'teratts' ? 'teratts' : 'gigaedge'
const bundle = resolveBundlePath('', engine)

const client = new ServiceClient({
  binary: resolveServicePath(''),
  bundleDir: bundle,
  engine,
  timeoutMs: 600_000,
  log: line => process.stderr.write(`${line}\n`),
})

try {
  // `describe` answers from the process state; `warmup` performs the load and
  // reports the same view once the bundle is in memory.
  const described = await client.warmup()
  console.log(`engine: ${described.engine} (protocol ${described.protocolVersion}, ${described.sampleRate} Hz)`)
  console.log(`bundle: ${bundle}, ready: ${described.ready}`)
  if (!described.ready) {
    console.error(`engine not ready: ${described.detail ?? 'unknown reason'}`)
    process.exitCode = 1
  } else {
    const voice = described.voices[0]?.id
    if (voice === undefined) throw new Error('the bundle lists no voices')
    const started = Date.now()
    const result = await client.synthesize({ text, voice })
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, result.wav)
    console.log(`voice: ${voice}, duration: ${result.durationSec.toFixed(2)} s, ${result.wav.length} bytes → ${output}`)
    console.log(`round-trip: ${((Date.now() - started) / 1000).toFixed(1)} s`)
  }
} finally {
  await client.shutdown()
}
