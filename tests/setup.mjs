// Isolate every unit test from the developer's real DSH home.
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'dsh-ru-tts-test-'))
process.env.DSH_HOME = home
for (const key of ['DSH_RU_TTS_SERVICE', 'DSH_RU_TTS_BUNDLE', 'DSH_RU_TTS_FFMPEG']) delete process.env[key]
process.env.XDG_DATA_HOME = join(home, 'data')
mkdirSync(process.env.XDG_DATA_HOME, { recursive: true })
