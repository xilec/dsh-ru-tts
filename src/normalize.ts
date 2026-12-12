/**
 * Prepare request text for the speech pipeline.
 *
 * Presentation markup is not words: fences, headings, emphasis, tables and
 * link targets are reduced to their spoken content before the text reaches
 * the sidecar. A request may instead declare plain text, which passes through
 * unchanged, and a document read is measured against its own budget. The
 * normalization is intentionally shallow — the RuVox pipeline owns numbers,
 * abbreviations and pronunciation.
 * @module dsh-ru-tts/normalize
 */

import { DOCUMENT_MAX_CHARS } from './settings.ts'
import type { SpeechBudget, SpeechTextFormat } from './settings.ts'

/** Spoken note standing in for a fenced code block in `brief` mode. */
const CODE_NOTE = 'Код пропущен.'

/** Spoken note standing in for a Markdown table in `announce` mode. */
const TABLE_NOTE = 'Далее таблица.'

/** Placeholder used while the rest of the Markdown is normalized. */
const CODE_PLACEHOLDER = '\u0000ru-tts-code-'

/** How fenced code blocks are read. */
export type CodeBlockMode = 'brief' | 'full'

/** How Markdown tables are read. */
export type TableMode = 'full' | 'announce' | 'skip'

/** Reading preferences that change what the pipeline receives. */
export interface SpeakableTextOptions {
  codeBlockMode?: CodeBlockMode | undefined
  tableMode?: TableMode | undefined
}

export function toSpeakableText(
  markdown: string,
  options: SpeakableTextOptions = {},
): string {
  const codeMode = options.codeBlockMode ?? 'brief'
  const tableMode = options.tableMode ?? 'full'
  const fences: string[] = []
  let text = markdown
  text = text.replace(/(?:```|~~~)[\s\S]*?(?:```|~~~)/g, (fence) => {
    if (codeMode === 'brief') return `\n${CODE_NOTE}\n`
    fences.push(fence)
    return `\n${CODE_PLACEHOLDER}${fences.length - 1}\u0000\n`
  })

  text = text.replace(/`([^`\n]*)`/g, '$1')
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  text = text.replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
  text = text.replace(/^\[[^\]]*\]:[^\n]*$/gmu, '')
  text = text.replace(/<[^>\n]+>/g, '')
  text = text.replace(/^\s{0,3}#{1,6}\s+/gmu, '')
  text = text.replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gmu, '')
  text = text.replace(/^\s{0,3}>\s?/gmu, '')
  text = text.replace(/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/gmu, '\n')
  text = transformTables(text, tableMode)

  text = text.replace(/\s*\|\s*/g, ', ')
  text = text.replace(/(\*\*|__|~~)/g, '')
  text = text.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '$1')
  text = text.replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '$1')
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
  text = text.replace(/[ \t]+/g, ' ')
  let result = text.split('\n').map(line => line.trim()).filter(line => line !== '').join('\n').trim()
  if (fences.length > 0) {
    result = result.replace(/\u0000ru-tts-code-(\d+)\u0000/g, (_, index: string) => fences[Number(index)] ?? '')
  }
  return result
}

/**
 * Replace each detected Markdown table block according to the mode.
 * @param text - Markdown with fenced blocks parked.
 * @param mode - full reads rows, announce says a table follows, skip omits it.
 * @returns text with table blocks transformed.
 */
function transformTables(text: string, mode: TableMode): string {
  const lines = text.split('\n')
  const output: string[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const next = lines[index + 1] ?? ''
    if (!isTableRow(line) || !isTableSeparator(next)) {
      output.push(line)
      continue
    }
    const rows = [line]
    index += 1
    while (index + 1 < lines.length && isTableRow(lines[index + 1] ?? '')) {
      index += 1
      rows.push(lines[index] ?? '')
    }
    if (mode === 'announce') output.push(TABLE_NOTE)
    else if (mode === 'full') output.push(...rows.map(tableRowToText))
  }
  return output.join('\n')
}

/** @returns whether a line has the pipe structure of a Markdown table row. */
function isTableRow(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.includes('|') && trimmed.split('|').length >= 2
}

/** @returns whether a line is the alignment separator of a Markdown table. */
function isTableSeparator(line: string): boolean {
  if (!isTableRow(line)) return false
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells = inner.split('|').map(cell => cell.trim())
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell))
}

/** @returns one table row read as a sentence of its non-empty cells. */
function tableRowToText(line: string): string {
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '')
    .split('|').map(cell => cell.trim())
    .filter(cell => cell !== '' && !/^[-: ]+$/.test(cell))
  return cells.length === 0 ? '' : `${cells.join(', ')}.`
}


/**
 * Clamp text to a character budget, preferring the last sentence boundary.
 * @param text - normalized text.
 * @param maxChars - positive character budget.
 * @returns the whole text or a prefix ending near the budget.
 */
export function clampText(text: string, maxChars: number): string {
  if (!Number.isFinite(maxChars) || maxChars <= 0 || text.length <= maxChars) return text
  const prefix = text.slice(0, maxChars)
  const boundary = Math.max(
    prefix.lastIndexOf('.'),
    prefix.lastIndexOf('!'),
    prefix.lastIndexOf('?'),
    prefix.lastIndexOf('…'),
  )
  return boundary > maxChars / 2 ? prefix.slice(0, boundary + 1) : prefix
}

/** How one request declares its text and the budget it is measured against. */
export interface SpeechPreparationOptions extends SpeakableTextOptions {
  /** Markup form of the text; `markdown` when omitted. */
  format?: SpeechTextFormat | undefined
  /** Budget to clamp to; `reply` when omitted. */
  budget?: SpeechBudget | undefined
  /** Reply budget from the settings; ignored for a document read. */
  maxChars: number
}

/**
 * Prepare one request's text: reduce presentation Markdown unless the request
 * declares plain text, then clamp it to the budget its kind allows.
 * @param text - request text as the caller sent it.
 * @param options - format, budget, reply budget and Markdown reading modes.
 * @returns text ready for the sidecar; empty when nothing speakable is left.
 */
export function prepareSpeechText(text: string, options: SpeechPreparationOptions): string {
  const speakable = options.format === 'text' ? text : toSpeakableText(text, options)
  const budget = options.budget === 'document' ? DOCUMENT_MAX_CHARS : options.maxChars
  const clamped = clampText(speakable, budget)
  // Plain text skips the Markdown reducer, so it needs the empty check itself:
  // the routes reject an empty preparation before the sidecar is contacted.
  return clamped.trim() === '' ? '' : clamped
}
