/**
 * Current-word highlight over the rendered answer.
 *
 * The plugin does not own the answer DOM, so the paint is a CSS Custom
 * Highlight registry entry: a `Range` over the rendered text plus the
 * `::highlight(ru-tts-current-word)` rule. Nothing is added, split or edited in
 * the answer, and every teardown deletes the same registry name, so a missed
 * frame cannot leave a mark.
 *
 * The controller owns the take's timings, a codepoint index over the rendered
 * row, the alignment between spoken and rendered tokens, and one
 * `requestAnimationFrame` loop driven by the media element's `currentTime`.
 * @module dsh-ru-tts/client/word-highlight
 */

import type { TakeTimings, WordTiming } from '../word-timings.ts'

/** Registry name of the one highlight this plugin paints. */
export const HIGHLIGHT_NAME = 'ru-tts-current-word'

/** Row selector the speak overlay already depends on. */
const ROW_SELECTOR = '[data-chat-flow-kind="assistant-step"]'

/** Plugin-owned controls that never carry spoken words. */
const SKIP_SELECTOR = '.ru-tts-root, .ru-tts-answerOverlay, button, [aria-hidden="true"]'

/** Elements that start a new text block, so adjacent blocks never fuse words. */
const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET',
  'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER',
  'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TBODY', 'TD', 'TFOOT',
  'TH', 'THEAD', 'TR', 'UL',
])

/** Fraction of the spoken tokens that must align before anything is painted. */
const MIN_ALIGNMENT = 0.5

/**
 * Ceiling on the alignment's quadratic step; a larger row skips alignment and
 * stays unpainted while a word is selected.
 */
const ALIGNMENT_BUDGET = 9_000_000

/** One token with its codepoint range. */
export interface Token {
  text: string
  start: number
  end: number
}

/** One text node and the codepoint range it covers. */
export interface TextSegment {
  node: Text
  start: number
  end: number
}

/** The rendered answer text as tokens plus the map back to its text nodes. */
export interface RenderedIndex {
  tokens: Token[]
  segments: TextSegment[]
  /** Total codepoints in the index. */
  length: number
}

/** Everything the painter reads from the session. */
export interface HighlightSource {
  /** @returns the visible row of the active answer, or null when unmounted. */
  row(): HTMLElement | null
  /** @returns the active take's playback position in media seconds. */
  position(): number
  /** @returns the active take's timings, or null while they are missing. */
  timings(): TakeTimings | null
}

/** Minimal shape of the CSS Custom Highlight registry. */
export interface HighlightRegistryLike {
  set(name: string, highlight: unknown): void
  delete(name: string): boolean
  /** Browsers expose `get`; an injected double may omit it. */
  get?(name: string): unknown
}

/** Injectable browser surface; tests drive the loop without a browser. */
export interface HighlightEnv {
  /** Registry override; `null` means "this platform cannot paint". */
  registry?: HighlightRegistryLike | null | undefined
  /** Highlight constructor override; `null` means "cannot paint". */
  createHighlight?: ((range: Range) => unknown) | null | undefined
  requestFrame?: ((callback: () => void) => number) | null | undefined
  cancelFrame?: ((handle: number) => void) | null | undefined
}

/** Resolve `CSS.highlights` on a platform that has one. */
function resolveRegistry(): HighlightRegistryLike | null {
  const css = (globalThis as { CSS?: { highlights?: unknown } }).CSS
  const registry = css?.highlights
  if (registry === undefined || registry === null || typeof registry !== 'object') return null
  const candidate = registry as Partial<HighlightRegistryLike>
  return typeof candidate.set === 'function' && typeof candidate.delete === 'function'
    ? candidate as HighlightRegistryLike
    : null
}

/** Build one browser `Highlight` around a range. */
function createBrowserHighlight(range: Range): unknown {
  const ctor = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight
  return ctor === undefined ? null : new ctor(range)
}

/**
 * @returns whether this browser can paint without touching the answer DOM.
 *
 * The constructor must be callable: WebKitGTK gates the registry before the
 * `Highlight` constructor exists, and calling `new Highlight(...)` there would
 * throw instead of reporting the platform as unable to paint.
 */
export function supportsHighlight(): boolean {
  return resolveRegistry() !== null
    && typeof (globalThis as { Highlight?: unknown }).Highlight === 'function'
}

/** @returns the number of Unicode codepoints in a string. */
export function codepointLength(text: string): number {
  let count = 0
  for (const _char of text) count += 1
  return count
}

/** Strip punctuation, symbols, spaces and case so Markdown artifacts do not block a match. */
export function normalizeToken(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

/**
 * Split text into whitespace-delimited tokens with codepoint ranges.
 * @param text - rendered or spoken text.
 * @returns the tokens in reading order.
 */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let current = ''
  let start = 0
  let position = 0
  for (const char of text) {
    if (/\s/u.test(char)) {
      if (current !== '') tokens.push({ text: current, start, end: position })
      current = ''
    } else {
      if (current === '') start = position
      current += char
    }
    position += 1
  }
  if (current !== '') tokens.push({ text: current, start, end: position })
  return tokens
}

/**
 * Rebuild the spoken tokens of a take from its text and codepoint ranges.
 * @param timings - the take's timings.
 * @returns one token per timed word that covers visible text.
 */
export function spokenTokens(timings: TakeTimings): Token[] {
  return spokenWordTokens(timings).tokens
}

/**
 * Rebuild the spoken tokens and keep the timed word behind each one.
 * @param timings - the take's timings.
 * @returns the visible tokens and their indices in `timings.words`.
 */
function spokenWordTokens(timings: TakeTimings): { tokens: Token[]; origins: number[] } {
  const chars = [...timings.text]
  const tokens: Token[] = []
  const origins: number[] = []
  for (const [origin, word] of timings.words.entries()) {
    const start = Math.max(0, Math.min(chars.length, word.startChar))
    const end = Math.max(start, Math.min(chars.length, word.endChar))
    const text = chars.slice(start, end).join('').trim()
    if (text !== '') {
      tokens.push({ text, start, end })
      origins.push(origin)
    }
  }
  return { tokens, origins }
}

/**
 * Align spoken tokens to rendered tokens with a monotonic global match.
 *
 * Speech preparation drops whole rendered regions — a table in announce mode
 * becomes one note, a code fence in brief mode does, a link loses its target —
 * so the sequences differ by long runs that only one side carries. A fixed
 * lookahead cannot cross such a run: the cursor strands before it and every
 * later word is dropped. The alignment is therefore the longest common
 * subsequence of the normalized tokens. It skips runs that only one side has,
 * in either direction, keeps the reading order, and still drops a token with
 * no counterpart instead of guessing.
 *
 * Only tokens present on both sides can join that subsequence, so both
 * sequences are filtered to the shared vocabulary first: the quadratic step
 * then scales with the text that can align, not with omitted markup.
 * @param spoken - tokens of the take's text.
 * @param rendered - tokens of the rendered answer.
 * @returns one rendered index per spoken token, null when it was dropped.
 */
export function alignTokens(spoken: readonly Token[], rendered: readonly Token[]): (number | null)[] {
  const aligned: (number | null)[] = spoken.map(() => null)
  const spokenKeys = spoken.map(token => normalizeToken(token.text))
  const renderedKeys = rendered.map(token => normalizeToken(token.text))
  const spokenVocabulary = new Set(spokenKeys.filter(key => key !== ''))
  const renderedVocabulary = new Set(renderedKeys.filter(key => key !== ''))
  const ids = new Map<string, number>()
  const idOf = (key: string): number => {
    const known = ids.get(key)
    if (known !== undefined) return known
    const next = ids.size
    ids.set(key, next)
    return next
  }
  const spokenOrigins: number[] = []
  const spokenIds: number[] = []
  const renderedOrigins: number[] = []
  const renderedIds: number[] = []
  for (let index = 0; index < spokenKeys.length; index += 1) {
    const key = spokenKeys[index]
    if (key === '' || !renderedVocabulary.has(key)) continue
    spokenOrigins.push(index)
    spokenIds.push(idOf(key))
  }
  for (let index = 0; index < renderedKeys.length; index += 1) {
    const key = renderedKeys[index]
    if (key === '' || !spokenVocabulary.has(key)) continue
    renderedOrigins.push(index)
    renderedIds.push(idOf(key))
  }
  if (spokenIds.length === 0 || renderedIds.length === 0) return aligned
  if (spokenIds.length * renderedIds.length > ALIGNMENT_BUDGET) return aligned
  const pairs: Array<[number, number]> = []
  appendCommonSubsequence(
    Int32Array.from(spokenIds), 0, spokenIds.length,
    Int32Array.from(renderedIds), 0, renderedIds.length,
    pairs,
  )
  for (const [spokenIndex, renderedIndex] of pairs) {
    const origin = spokenOrigins[spokenIndex]
    const target = renderedOrigins[renderedIndex]
    aligned[origin] = target
  }
  return aligned
}

/**
 * Append the longest common subsequence of two id sequences to `pairs`.
 *
 * Hirschberg's divide and conquer: split the left sequence in half, find the
 * split of the right one that keeps both halves optimal, then recurse. Only
 * two score rows per level stay alive, so the memory is linear in the right
 * sequence instead of a full matrix.
 */
function appendCommonSubsequence(
  left: Int32Array, leftStart: number, leftEnd: number,
  right: Int32Array, rightStart: number, rightEnd: number,
  pairs: Array<[number, number]>,
): void {
  if (leftStart >= leftEnd || rightStart >= rightEnd) return
  if (leftEnd - leftStart === 1) {
    const id = left[leftStart]
    for (let index = rightStart; index < rightEnd; index += 1) {
      if (right[index] === id) {
        pairs.push([leftStart, index])
        return
      }
    }
    return
  }
  const middle = (leftStart + leftEnd) >> 1
  const split = bestSplit(left, leftStart, middle, leftEnd, right, rightStart, rightEnd)
  appendCommonSubsequence(left, leftStart, middle, right, rightStart, split, pairs)
  appendCommonSubsequence(left, middle, leftEnd, right, split, rightEnd, pairs)
}

/**
 * Find the right-sequence split that keeps both halves of the left one optimal.
 * @returns the split position as an absolute index into `right`.
 */
function bestSplit(
  left: Int32Array, leftStart: number, middle: number, leftEnd: number,
  right: Int32Array, rightStart: number, rightEnd: number,
): number {
  const width = rightEnd - rightStart
  // forward[split] scores the first left half against the right prefix.
  let previous = new Uint32Array(width + 1)
  let current = new Uint32Array(width + 1)
  for (let index = leftStart; index < middle; index += 1) {
    const id = left[index]
    for (let offset = 0; offset < width; offset += 1) {
      current[offset + 1] = right[rightStart + offset] === id
        ? previous[offset] + 1
        : Math.max(previous[offset + 1], current[offset])
    }
    const swap = previous
    previous = current
    current = swap
  }
  const forward = previous
  // backward[split] scores the second left half against the right suffix.
  previous = new Uint32Array(width + 1)
  current = new Uint32Array(width + 1)
  for (let index = leftEnd - 1; index >= middle; index -= 1) {
    const id = left[index]
    for (let offset = width - 1; offset >= 0; offset -= 1) {
      current[offset] = right[rightStart + offset] === id
        ? previous[offset + 1] + 1
        : Math.max(previous[offset], current[offset + 1])
    }
    const swap = previous
    previous = current
    current = swap
  }
  const backward = previous
  let split = 0
  let score = -1
  for (let index = 0; index <= width; index += 1) {
    const total = forward[index] + backward[index]
    if (total > score) {
      score = total
      split = index
    }
  }
  return rightStart + split
}

/**
 * Accept an alignment only when it covers enough of the spoken tokens.
 * @param spoken - tokens of the take's text.
 * @param aligned - output of {@link alignTokens}.
 * @returns the alignment, or null when the answer must not highlight.
 */
export function acceptAlignment(
  spoken: readonly Token[],
  aligned: readonly (number | null)[],
): (number | null)[] | null {
  if (spoken.length === 0) return null
  const matched = aligned.filter(value => value !== null).length
  return matched / spoken.length >= MIN_ALIGNMENT ? [...aligned] : null
}

/**
 * Resolve the word at a playback position.
 * @param words - sorted, non-overlapping timings.
 * @param position - media position in seconds.
 * @returns the word index: 0 before the first word's start, or -1 for an
 *   empty list, a negative/unknown position or a position past the last word.
 */
export function activeWord(words: readonly WordTiming[], position: number): number {
  if (words.length === 0 || !Number.isFinite(position) || position < 0) return -1
  if (position < (words[0]?.start ?? 0)) return 0
  let low = 0
  let high = words.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if ((words[middle]?.start ?? 0) <= position) low = middle
    else high = middle - 1
  }
  const word = words[low]
  if (word === undefined) return -1
  if (position < word.end) return low
  return low + 1 < words.length ? low + 1 : -1
}

/** @returns the nearest block ancestor of a node, or null inside inline markup. */
function blockOwner(node: Node): Element | null {
  let element = node.parentElement
  while (element !== null) {
    if (BLOCK_TAGS.has(element.tagName)) return element
    element = element.parentElement
  }
  return null
}

/** @returns whether the element is actually rendered, not folded or hidden. */
function hasLayout(element: Element): boolean {
  const candidate = element as Element & {
    checkVisibility?: (options?: { checkOpacity?: boolean; checkVisibilityCSS?: boolean }) => boolean
  }
  if (typeof candidate.checkVisibility === 'function') return candidate.checkVisibility()
  return element.getClientRects().length > 0
}

/** @returns whether the element belongs to the plugin rather than the answer. */
function isSkipped(element: Element): boolean {
  return element.closest(SKIP_SELECTOR) !== null
}

/**
 * Build the codepoint index of one rendered answer row.
 *
 * Block boundaries become one separator, inline boundaries none, so a word
 * split by `**cur**rent` stays one token while two paragraphs never fuse.
 * @param root - the answer row (or a subtree of it).
 * @returns tokens plus the segment map used to build ranges.
 */
export function buildRenderedIndex(root: Element): RenderedIndex {
  const segments: TextSegment[] = []
  let text = ''
  let length = 0
  let lastBlock: Element | null = null
  let started = false

  const separator = (): void => {
    if (!started || text.endsWith('\n')) return
    text += '\n'
    length += 1
  }

  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text
      const parent = textNode.parentElement
      if (textNode.data === '' || parent === null || isSkipped(parent) || !hasLayout(parent)) return
      const block = blockOwner(textNode)
      if (started && block !== lastBlock) separator()
      lastBlock = block
      started = true
      segments.push({ node: textNode, start: length, end: length + codepointLength(textNode.data) })
      text += textNode.data
      length += codepointLength(textNode.data)
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const element = node as Element
    if (element.tagName === 'BR') {
      separator()
      return
    }
    if (isSkipped(element)) return
    for (const child of Array.from(element.childNodes)) visit(child)
  }

  visit(root)
  return { tokens: tokenize(text), segments, length }
}

/** @returns the UTF-16 offset of a codepoint offset inside one text node. */
export function codeUnitOffset(text: string, codepoints: number): number {
  if (codepoints <= 0) return 0
  let seen = 0
  let units = 0
  for (const char of text) {
    if (seen >= codepoints) break
    seen += 1
    units += char.length
  }
  return units
}

/**
 * Resolve one codepoint offset to a text node and a UTF-16 offset.
 *
 * A token boundary can be the end of one segment and the start of the next
 * (`**cur**rent`). `edge` picks which side a boundary belongs to, so the start
 * of a token lands in the node that actually holds the first character.
 * @param index - rendered index of the row.
 * @param offset - codepoint offset in the indexed text.
 * @param edge - whether this is a range start or a range end.
 * @returns the position, or null when the offset is outside the index.
 */
export function locateOffset(
  index: RenderedIndex,
  offset: number,
  edge: 'start' | 'end' = 'start',
): { node: Text; offset: number } | null {
  if (offset < 0 || offset > index.length) return null
  for (const segment of index.segments) {
    if (offset < segment.start) continue
    if (edge === 'start' ? offset >= segment.end : offset > segment.end) continue
    return { node: segment.node, offset: codeUnitOffset(segment.node.data, offset - segment.start) }
  }
  return null
}

/**
 * Build the DOM range that covers one token, across element splits.
 * @param index - rendered index of the row.
 * @param token - the rendered token to paint.
 * @returns the range, or null when the nodes cannot host it.
 */
export function rangeForToken(index: RenderedIndex, token: Token): Range | null {
  const start = locateOffset(index, token.start)
  const end = locateOffset(index, token.end, 'end')
  if (start === null || end === null) return null
  const range = document.createRange()
  try {
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
  } catch {
    return null
  }
  return range
}

/** @returns the platform frame scheduler, or null when unavailable. */
function defaultRequestFrame(): ((callback: () => void) => number) | null {
  const raf = (globalThis as { requestAnimationFrame?: (callback: FrameRequestCallback) => number })
    .requestAnimationFrame
  return raf === undefined ? null : callback => raf.call(globalThis, callback)
}

/** @returns the platform frame canceller, or null when unavailable. */
function defaultCancelFrame(): ((handle: number) => void) | null {
  const cancel = (globalThis as { cancelAnimationFrame?: (handle: number) => void }).cancelAnimationFrame
  return cancel === undefined ? null : handle => cancel.call(globalThis, handle)
}

/**
 * Paint the current word of one take.
 *
 * The controller never triggers a React render and never writes into the
 * answer: a frame reads the position, compares the resolved word with the
 * painted one and only then replaces the registry entry.
 */
export class WordHighlighter {
  private readonly source: HighlightSource
  private readonly env: HighlightEnv
  private enabled = false
  private frame: number | null = null
  private index: RenderedIndex | null = null
  private indexRow: HTMLElement | null = null
  private alignment: (number | null)[] | null = null
  /** Whether the alignment must be recomputed from the current timings. */
  private alignmentDirty = true
  private painted: number | null = null
  private range: Range | null = null
  /** Registry entry built around {@link range}; moved, never replaced. */
  private highlight: unknown | null = null

  /**
   * @param source - row, media position and timings of the active take.
   * @param env - browser surface overrides for tests.
   */
  constructor(source: HighlightSource, env: HighlightEnv = {}) {
    this.source = source
    this.env = env
  }

  /** Set the latch; turning it off stops the loop and clears the paint. */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      if (enabled) this.paint()
      return
    }
    this.enabled = enabled
    if (!enabled) {
      this.stop()
      this.clear()
      return
    }
    this.alignmentDirty = true
    this.paint()
    this.schedule()
  }

  /** Re-read the source after timings arrive or the row changed. */
  refresh(): void {
    if (!this.enabled) return
    this.alignmentDirty = true
    this.paint()
    this.schedule()
  }

  /**
   * Delete the registry entry; safe to call at any time and any number of times.
   *
   * Nothing painted means nothing to delete: the latch may sit on while the
   * answer row is not mounted, and a frame must not churn the registry then.
   * Collapsing first is load-bearing on WebKit: `delete()` alone can leave the
   * painted pixels of the old word behind (WebKit bug 305649).
   */
  clear(): void {
    if (this.range === null) return
    this.range.collapse(true)
    this.painted = null
    this.range = null
    this.highlight = null
    this.registry()?.delete(HIGHLIGHT_NAME)
  }

  /** Diagnostic probe for tests: @returns whether a word is painted right now. */
  hasPaint(): boolean {
    return this.range !== null
  }

  /** Stop the loop and delete the paint when the take closes or the plugin unloads. */
  dispose(): void {
    this.enabled = false
    this.stop()
    this.clear()
    this.index = null
    this.indexRow = null
    this.alignment = null
    this.alignmentDirty = true
  }

  /**
   * Scroll once to the painted word, or to the answer row when nothing is painted.
   * An already visible word stays put (`block: 'nearest'`); activation runs
   * once, not per frame.
   */
  scrollToCurrent(): boolean {
    const range = this.range
    if (range !== null && typeof range.getBoundingClientRect === 'function') {
      const rect = range.getBoundingClientRect()
      if (rect.width !== 0 || rect.height !== 0) {
        const viewport = typeof window === 'undefined' ? 0 : window.innerHeight
        if (rect.top < 0 || rect.bottom > viewport) {
          range.startContainer.parentElement?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
        }
        return true
      }
    }
    const target = range !== null && range.startContainer.isConnected
      ? range.startContainer.parentElement
      : this.source.row()
    if (target === null) return false
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    return true
  }

  /** @returns the text the registry currently paints, for tests and diagnostics. */
  paintedText(): string | null {
    return this.range === null ? null : this.range.toString()
  }

  private registry(): HighlightRegistryLike | null {
    return this.env.registry === undefined ? resolveRegistry() : this.env.registry
  }

  private buildHighlight(range: Range): unknown {
    const factory = this.env.createHighlight === undefined ? createBrowserHighlight : this.env.createHighlight
    return factory === null ? null : factory(range)
  }

  private schedule(): void {
    if (!this.enabled || this.frame !== null) return
    const request = this.env.requestFrame === undefined ? defaultRequestFrame() : this.env.requestFrame
    if (request === null) return
    this.frame = request(() => {
      this.frame = null
      this.tick()
    })
  }

  private stop(): void {
    if (this.frame === null) return
    const cancel = this.env.cancelFrame === undefined ? defaultCancelFrame() : this.env.cancelFrame
    cancel?.(this.frame)
    this.frame = null
  }

  private tick(): void {
    if (!this.enabled) {
      this.clear()
      return
    }
    this.paint()
    this.schedule()
  }

  /** Resolve the active word and replace the registry entry when it moved. */
  private paint(): void {
    const row = this.source.row()
    if (row === null) {
      this.clear()
      return
    }
    if (this.index === null || this.indexRow !== row || !this.attached()) this.rebuild(row)
    if (this.alignmentDirty) {
      this.alignment = this.index === null ? null : this.computeAlignment(this.index)
      this.alignmentDirty = false
    }
    const index = this.index
    if (index === null || index.tokens.length === 0) {
      this.clear()
      return
    }
    const timings = this.source.timings()
    const position = this.source.position()
    const word = timings === null ? -1 : activeWord(timings.words, position)
    // While the timings are still growing, a position past the last arrived
    // word holds that word: jumping back to the first word would flicker until
    // the next chunk's timings arrive.
    const lastWord = timings === null ? undefined : timings.words[timings.words.length - 1]
    const held = timings !== null && timings.complete === false && word < 0
      && Number.isFinite(position) && position >= 0
      && lastWord !== undefined && position >= lastWord.start
    const wordIndex = held ? timings.words.length - 1 : word
    // Before the first timed word the position selects word 0, but playback has
    // not started; treat it as a wordless state so the first rendered word is
    // marked even when the first spoken word has no rendered counterpart.
    const beforeFirst = timings !== null && Number.isFinite(position)
      && position < (timings.words[0]?.start ?? 0)
    const selected = wordIndex >= 0 && !beforeFirst
    const aligned = selected && this.alignment !== null ? this.alignment[wordIndex] : null
    // With no selected word — before playback, after the last word, an unknown
    // position or no timings — the paint rests on the first word of the answer
    // even when the alignment was rejected. A selected word the row does not
    // render, a rejected alignment or an over-budget row stays unpainted.
    const rendered = aligned ?? (selected ? null : 0)
    if (rendered === null) {
      this.clear()
      return
    }
    const token = index.tokens[rendered]
    if (token === undefined) {
      this.clear()
      return
    }
    const registry = this.registry()
    if (registry === null) {
      this.clear()
      return
    }
    const owns = registry.get === undefined || registry.get(HIGHLIGHT_NAME) === this.highlight
    if (this.painted === rendered && this.range !== null && this.attached() && owns) return
    const next = rangeForToken(index, token)
    if (next === null) {
      this.clear()
      return
    }
    // One registered Highlight around one long-lived Range: WebKit repaints a
    // live range when its boundaries move (bug 262168), while replacing the
    // entry through `set()` on a live name leaves the previous word painted
    // (bug 321567).
    if (this.range === null || this.highlight === null) {
      this.clear()
      const entry = this.buildHighlight(next)
      if (entry === null) return
      registry.set(HIGHLIGHT_NAME, entry)
      this.range = next
      this.highlight = entry
      this.painted = rendered
      return
    }
    if (!owns) {
      // The entry was removed or replaced under us: restore it, but never call
      // `set()` on a name that is live — that is the broken repaint path.
      this.range.collapse(true)
      registry.delete(HIGHLIGHT_NAME)
      registry.set(HIGHLIGHT_NAME, this.highlight)
    }
    this.range.setStart(next.startContainer, next.startOffset)
    this.range.setEnd(next.endContainer, next.endOffset)
    this.painted = rendered
  }

  /** @returns whether the painted range still points into the document. */
  private attached(): boolean {
    return this.range === null || this.range.startContainer.isConnected
  }

  /** Rebuild the index for a new DOM generation and mark the alignment stale. */
  private rebuild(row: HTMLElement): void {
    this.clear()
    this.index = buildRenderedIndex(row)
    this.indexRow = row
    this.alignmentDirty = true
  }

  /** @returns the spoken-to-rendered alignment, or null until timings arrive. */
  private computeAlignment(index: RenderedIndex): (number | null)[] | null {
    const timings = this.source.timings()
    if (timings === null || timings.words.length === 0) return null
    const { tokens, origins } = spokenWordTokens(timings)
    const compact = acceptAlignment(tokens, alignTokens(tokens, index.tokens))
    if (compact === null) return null
    // `alignTokens` walks the tokens that cover visible text; map each rendered
    // index back to the timed word it came from, so a word with an empty slice
    // cannot shift every later word by one.
    const aligned: (number | null)[] = timings.words.map(() => null)
    for (let position = 0; position < compact.length; position += 1) {
      aligned[origins[position]] = compact[position]
    }
    return aligned
  }
}

/** @returns the visible answer row that carries one message identity. */
export function visibleAnswerRow(messageId: string): HTMLElement | null {
  const holders = document.querySelectorAll<HTMLElement>(`[data-ru-tts-message="${CSS.escape(messageId)}"]`)
  for (const holder of holders) {
    const row = holder.closest<HTMLElement>(ROW_SELECTOR)
    if (row !== null && row.getClientRects().length > 0) return row
  }
  return null
}

/** Delete a paint left behind by a previous bundle instance. */
export function clearHighlightPaint(): void {
  resolveRegistry()?.delete(HIGHLIGHT_NAME)
}
