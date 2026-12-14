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
import type { TakeTimings, WordTiming } from '../word-timings.ts';
/** Registry name of the one highlight this plugin paints. */
export declare const HIGHLIGHT_NAME = "ru-tts-current-word";
/** One token with its codepoint range. */
export interface Token {
    text: string;
    start: number;
    end: number;
}
/** One text node and the codepoint range it covers. */
export interface TextSegment {
    node: Text;
    start: number;
    end: number;
}
/** The rendered answer text as tokens plus the map back to its text nodes. */
export interface RenderedIndex {
    tokens: Token[];
    segments: TextSegment[];
    /** Total codepoints in the index. */
    length: number;
}
/** Everything the painter reads from the session. */
export interface HighlightSource {
    /** @returns the visible row of the active answer, or null when unmounted. */
    row(): HTMLElement | null;
    /** @returns the active take's playback position in media seconds. */
    position(): number;
    /** @returns the active take's timings, or null while they are missing. */
    timings(): TakeTimings | null;
}
/** Minimal shape of the CSS Custom Highlight registry. */
export interface HighlightRegistryLike {
    set(name: string, highlight: unknown): void;
    delete(name: string): boolean;
    /** Browsers expose `get`; an injected double may omit it. */
    get?(name: string): unknown;
}
/** Injectable browser surface; tests drive the loop without a browser. */
export interface HighlightEnv {
    /** Registry override; `null` means "this platform cannot paint". */
    registry?: HighlightRegistryLike | null | undefined;
    /** Highlight constructor override; `null` means "cannot paint". */
    createHighlight?: ((range: Range) => unknown) | null | undefined;
    requestFrame?: ((callback: () => void) => number) | null | undefined;
    cancelFrame?: ((handle: number) => void) | null | undefined;
}
/**
 * @returns whether this browser can paint without touching the answer DOM.
 *
 * The constructor must be callable: WebKitGTK gates the registry before the
 * `Highlight` constructor exists, and calling `new Highlight(...)` there would
 * throw instead of reporting the platform as unable to paint.
 */
export declare function supportsHighlight(): boolean;
/** @returns the number of Unicode codepoints in a string. */
export declare function codepointLength(text: string): number;
/** Strip punctuation, symbols, spaces and case so Markdown artifacts do not block a match. */
export declare function normalizeToken(text: string): string;
/**
 * Split text into whitespace-delimited tokens with codepoint ranges.
 * @param text - rendered or spoken text.
 * @returns the tokens in reading order.
 */
export declare function tokenize(text: string): Token[];
/**
 * Rebuild the spoken tokens of a take from its text and codepoint ranges.
 * @param timings - the take's timings.
 * @returns one token per timed word that covers visible text.
 */
export declare function spokenTokens(timings: TakeTimings): Token[];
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
export declare function alignTokens(spoken: readonly Token[], rendered: readonly Token[]): (number | null)[];
/**
 * Accept an alignment only when it covers enough of the spoken tokens.
 * @param spoken - tokens of the take's text.
 * @param aligned - output of {@link alignTokens}.
 * @returns the alignment, or null when the answer must not highlight.
 */
export declare function acceptAlignment(spoken: readonly Token[], aligned: readonly (number | null)[]): (number | null)[] | null;
/**
 * Resolve the word at a playback position.
 * @param words - sorted, non-overlapping timings.
 * @param position - media position in seconds.
 * @returns the word index: 0 before the first word's start, or -1 for an
 *   empty list, a negative/unknown position or a position past the last word.
 */
export declare function activeWord(words: readonly WordTiming[], position: number): number;
/**
 * Build the codepoint index of one rendered answer row.
 *
 * Block boundaries become one separator, inline boundaries none, so a word
 * split by `**cur**rent` stays one token while two paragraphs never fuse.
 * @param root - the answer row (or a subtree of it).
 * @returns tokens plus the segment map used to build ranges.
 */
export declare function buildRenderedIndex(root: Element): RenderedIndex;
/** @returns the UTF-16 offset of a codepoint offset inside one text node. */
export declare function codeUnitOffset(text: string, codepoints: number): number;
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
export declare function locateOffset(index: RenderedIndex, offset: number, edge?: 'start' | 'end'): {
    node: Text;
    offset: number;
} | null;
/**
 * Build the DOM range that covers one token, across element splits.
 * @param index - rendered index of the row.
 * @param token - the rendered token to paint.
 * @returns the range, or null when the nodes cannot host it.
 */
export declare function rangeForToken(index: RenderedIndex, token: Token): Range | null;
/**
 * Paint the current word of one take.
 *
 * The controller never triggers a React render and never writes into the
 * answer: a frame reads the position, compares the resolved word with the
 * painted one and only then replaces the registry entry.
 */
export declare class WordHighlighter {
    private readonly source;
    private readonly env;
    private enabled;
    private frame;
    private index;
    private indexRow;
    private alignment;
    /** Whether the alignment must be recomputed from the current timings. */
    private alignmentDirty;
    private painted;
    private range;
    /** Registry entry built around {@link range}; moved, never replaced. */
    private highlight;
    /**
     * @param source - row, media position and timings of the active take.
     * @param env - browser surface overrides for tests.
     */
    constructor(source: HighlightSource, env?: HighlightEnv);
    /** Set the latch; turning it off stops the loop and clears the paint. */
    setEnabled(enabled: boolean): void;
    /** Re-read the source after timings arrive or the row changed. */
    refresh(): void;
    /**
     * Delete the registry entry; safe to call at any time and any number of times.
     *
     * Nothing painted means nothing to delete: the latch may sit on while the
     * answer row is not mounted, and a frame must not churn the registry then.
     * Collapsing first is load-bearing on WebKit: `delete()` alone can leave the
     * painted pixels of the old word behind (WebKit bug 305649).
     */
    clear(): void;
    /** Diagnostic probe for tests: @returns whether a word is painted right now. */
    hasPaint(): boolean;
    /** Stop the loop and delete the paint when the take closes or the plugin unloads. */
    dispose(): void;
    /**
     * Scroll once to the painted word, or to the answer row when nothing is painted.
     * An already visible word stays put (`block: 'nearest'`); activation runs
     * once, not per frame.
     */
    scrollToCurrent(): boolean;
    /** @returns the text the registry currently paints, for tests and diagnostics. */
    paintedText(): string | null;
    private registry;
    private buildHighlight;
    private schedule;
    private stop;
    private tick;
    /** Resolve the active word and replace the registry entry when it moved. */
    private paint;
    /** @returns whether the painted range still points into the document. */
    private attached;
    /** Rebuild the index for a new DOM generation and mark the alignment stale. */
    private rebuild;
    /** @returns the spoken-to-rendered alignment, or null until timings arrive. */
    private computeAlignment;
}
/** @returns the visible answer row that carries one message identity. */
export declare function visibleAnswerRow(messageId: string): HTMLElement | null;
/** Delete a paint left behind by a previous bundle instance. */
export declare function clearHighlightPaint(): void;
