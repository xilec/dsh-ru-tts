/**
 * Agent tool `ru-tts-say`: synthesize text and write the WAV into the
 * session workspace. The tool only produces a file; delivering it as a voice
 * message belongs to the channel's own tools.
 * @module dsh-ru-tts/tool
 */

import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Tool name. */
export const SAY_TOOL = 'ru-tts-say'

/** Workspace subdirectory receiving the WAV files. */
export const SPEECH_DIR = 'tts'

/** Synthesis request accepted by the tool. */
export interface SayRequest {
  text: string
  voice?: string | undefined
  /** LLM model id that produced the answer; selects its voice-map entry. */
  model?: string | undefined
}

/** Dependencies supplied by the Host plugin. */
export interface SayToolDeps {
  synthesize(request: SayRequest): Promise<Uint8Array>
  log?(message: string): void
}

/** The shape of the execution context fields this tool reads. */
interface ToolExec {
  agent?: { session?: { header?: { cwd?: string } } }
  signal?: { throwIfAborted?(): void }
}

/** Tool result. */
export interface SayResult {
  path: string
  bytes: number
  durationMs: number
}

/**
 * File name `speech-<UTC stamp>-<8 hex>.wav`.
 * @param now - epoch milliseconds.
 * @param id - unique id.
 * @returns a collision-resistant, sortable file name.
 */
export function speechFileName(now: number = Date.now(), id: string = randomUUID()): string {
  const stamp = new Date(now).toISOString().replace(/\.\d{3}Z$/, '').replace(/[-:]/g, '').replace('T', '-')
  return `speech-${stamp}-${id.replace(/-/g, '').slice(0, 8)}.wav`
}

/**
 * Duration of a canonical 44-byte-header PCM16 WAV, in milliseconds.
 * @param bytes - WAV file bytes.
 * @returns the duration, or 0 for a layout this tool cannot read.
 */
export function wavDurationMs(bytes: Uint8Array): number {
  if (bytes.length < 44) return 0
  const ascii = (offset: number, text: string): boolean =>
    [...text].every((character, index) => bytes[offset + index] === character.charCodeAt(0))
  if (!ascii(0, 'RIFF') || !ascii(8, 'WAVE') || !ascii(36, 'data')) return 0
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const channels = view.getUint16(22, true)
  const sampleRate = view.getUint32(24, true)
  const bits = view.getUint16(34, true)
  const dataSize = view.getUint32(40, true)
  if (channels === 0 || sampleRate === 0 || bits === 0 || dataSize === 0) return 0
  return Math.round((dataSize / ((bits / 8) * channels) / sampleRate) * 1000)
}

/**
 * Build the tool definition around one synthesis function.
 * @param deps - synthesis operation and optional diagnostic sink.
 * @returns the tool registration object.
 */
export function createSayTool(deps: SayToolDeps): {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: Record<string, unknown>
  execute(args: unknown, exec: unknown): Promise<SayResult>
} {
  return {
    name: SAY_TOOL,
    description:
      'Synthesize text with the local Russian engine, write the WAV into the session workspace `tts/` directory, '
      + 'and return its path, byte count and duration. Use when the user asks for a voice reply or an audio file. '
      + 'The file is not sent anywhere; hand the path to the channel voice-message tool to deliver it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: {
          type: 'string',
          description: 'Text to speak. Markdown decoration is stripped and long text is clamped to the configured budget.',
        },
        voice: { type: 'string', description: 'Optional voice id for this call.' },
        model: { type: 'string', description: 'Optional LLM model id whose voice-map entry selects voice and reading modes.' },
      },
      required: ['text'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          bytes: { type: 'number' },
          durationMs: { type: 'number' },
        },
        required: ['path', 'bytes', 'durationMs'],
      },
      render: (_args: unknown, value: SayResult) => [{
        type: 'text',
        text: `Synthesized speech: ${value.path} (${value.bytes} bytes, about ${(value.durationMs / 1000).toFixed(1)} s).`,
      }],
    },
    async execute(args: unknown, exec: unknown): Promise<SayResult> {
      const context = (exec ?? {}) as ToolExec
      const cwd = context.agent?.session?.header?.cwd
      if (typeof cwd !== 'string' || cwd === '') {
        throw new Error('No session workspace is available, so the speech file has nowhere to go.')
      }
      const input = (args ?? {}) as Record<string, unknown>
      const text = typeof input.text === 'string' ? input.text.trim() : ''
      if (text === '') throw new Error('Missing the text to speak (`text`).')
      const voice = typeof input.voice === 'string' && input.voice.trim() !== ''
        ? input.voice.trim()
        : undefined
      const model = typeof input.model === 'string' && input.model.trim() !== ''
        ? input.model.trim()
        : undefined
      context.signal?.throwIfAborted?.()

      const wav = await deps.synthesize({
        text, ...(voice === undefined ? {} : { voice }),
        ...(model === undefined ? {} : { model }),
      })
      context.signal?.throwIfAborted?.()
      try {
        const directory = join(cwd, SPEECH_DIR)
        await mkdir(directory, { recursive: true })
        const path = join(directory, speechFileName())
        await writeFile(path, wav)
        deps.log?.(`speech written: ${path}`)
        return { path, bytes: wav.length, durationMs: wavDurationMs(wav) }
      } catch (error) {
        throw new Error(`could not write the speech file: ${error instanceof Error ? error.message : String(error)}`)
      }
    },
  }
}
