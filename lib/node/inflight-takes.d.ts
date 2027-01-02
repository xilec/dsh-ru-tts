/**
 * Subscriber-counted joins for identical work in one Host process.
 *
 * One entry per key owns the work's promise and one abort controller. Joining
 * callers (subscribers) share that promise; the work is cancelled only after
 * the last subscriber releases its stake. A failed entry is dropped so the
 * next caller starts fresh, while a settled entry can still hand its result
 * to a caller that joined just before release.
 * @module dsh-ru-tts/inflight-takes
 */
/** One caller's stake in shared work. */
export interface SharedTake<T, P = unknown> {
    /** True when this caller started the work and owns its streaming surface. */
    readonly leader: boolean;
    /** The shared result; every subscriber sees the same take. */
    readonly value: Promise<T>;
    /** Signal cancelled only when the last subscriber leaves. */
    readonly signal: AbortSignal;
    /**
     * Listen to progress published by the leader. The latest published value is
     * replayed immediately, so a late subscriber catches up before waiting.
     * @param listener - receives every published value in order.
     * @returns unsubscribe handle; safe to call more than once.
     */
    onProgress(listener: (progress: P) => void): () => void;
    /** Give up this caller's stake. Safe to call more than once. */
    release(): void;
}
/** A table of shared work keyed by string. */
export declare class InFlightTakes<T, P = unknown> {
    private readonly entries;
    /** Number of keys currently in flight; exposed for tests and diagnostics. */
    get size(): number;
    /**
     * Join the work for `key`, starting it only when no live entry exists.
     * @param key - identity of the work (a cache filename in this plugin).
     * @param start - begin the work with the shared cancellation signal.
     * @returns the shared promise and a release handle for this caller.
     */
    join(key: string, start: (signal: AbortSignal, publish: (progress: P) => void) => Promise<T>): SharedTake<T, P>;
    /**
     * Join work that is already running, without starting any.
     *
     * A consumer that only reads the result (the timings side channel) must not
     * become the leader: a missing entry means nothing is running, so it can
     * answer immediately instead of synthesizing again.
     * @param key - identity of the work.
     * @returns the shared promise and a release handle, or null when nothing runs.
     */
    subscribe(key: string): SharedTake<T, P> | null;
    /** Build one caller's release handle. */
    private lease;
}
