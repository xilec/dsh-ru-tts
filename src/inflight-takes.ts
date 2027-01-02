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
  readonly leader: boolean
  /** The shared result; every subscriber sees the same take. */
  readonly value: Promise<T>
  /** Signal cancelled only when the last subscriber leaves. */
  readonly signal: AbortSignal
  /**
   * Listen to progress published by the leader. The latest published value is
   * replayed immediately, so a late subscriber catches up before waiting.
   * @param listener - receives every published value in order.
   * @returns unsubscribe handle; safe to call more than once.
   */
  onProgress(listener: (progress: P) => void): () => void
  /** Give up this caller's stake. Safe to call more than once. */
  release(): void
}

/** Internal state of one key. */
interface Entry<T, P = unknown> {
  controller: AbortController
  value: Promise<T>
  subscribers: number
  settled: boolean
  /** Latest published progress; null until the leader publishes once. */
  progress: { value: P } | null
  readonly listeners: Set<(progress: P) => void>
}

/** Publish one progress value from the leader to current and late listeners. */
function publishProgress<T, P>(entry: Entry<T, P>, progress: P): void {
  entry.progress = { value: progress }
  for (const listener of [...entry.listeners]) {
    try {
      listener(progress)
    } catch {
      // A broken listener must not fail the shared work for the others.
    }
  }
}

/** A table of shared work keyed by string. */
export class InFlightTakes<T, P = unknown> {
  private readonly entries = new Map<string, Entry<T, P>>()

  /** Number of keys currently in flight; exposed for tests and diagnostics. */
  get size(): number {
    return this.entries.size
  }

  /**
   * Join the work for `key`, starting it only when no live entry exists.
   * @param key - identity of the work (a cache filename in this plugin).
   * @param start - begin the work with the shared cancellation signal.
   * @returns the shared promise and a release handle for this caller.
   */
  join(
    key: string,
    start: (signal: AbortSignal, publish: (progress: P) => void) => Promise<T>,
  ): SharedTake<T, P> {
    const live = this.entries.get(key)
    if (live !== undefined) {
      live.subscribers += 1
      return this.lease(key, live, false)
    }

    const controller = new AbortController()
    const entry: Entry<T, P> = {
      controller,
      value: new Promise<T>(() => undefined),
      subscribers: 1,
      settled: false,
      progress: null,
      listeners: new Set(),
    }
    const publish = (progress: P): void => { publishProgress(entry, progress) }
    let started: Promise<T>
    try {
      started = start(controller.signal, publish)
    } catch (error: unknown) {
      started = Promise.reject(error)
    }
    entry.value = started.then(
      (value: T) => { entry.settled = true; return value },
      (error: unknown) => {
        entry.settled = true
        if (this.entries.get(key) === entry) this.entries.delete(key)
        throw error
      },
    )
    // Nobody may be waiting yet; a rejection must not become an unhandled
    // promise error between `start` and the caller attaching a handler.
    void entry.value.catch(() => undefined)
    this.entries.set(key, entry)
    return this.lease(key, entry, true)
  }

  /**
   * Join work that is already running, without starting any.
   *
   * A consumer that only reads the result (the timings side channel) must not
   * become the leader: a missing entry means nothing is running, so it can
   * answer immediately instead of synthesizing again.
   * @param key - identity of the work.
   * @returns the shared promise and a release handle, or null when nothing runs.
   */
  subscribe(key: string): SharedTake<T, P> | null {
    const live = this.entries.get(key)
    if (live === undefined) return null
    live.subscribers += 1
    return this.lease(key, live, false)
  }

  /** Build one caller's release handle. */
  private lease(key: string, entry: Entry<T, P>, leader: boolean): SharedTake<T, P> {
    let released = false
    return {
      leader,
      value: entry.value,
      signal: entry.controller.signal,
      onProgress: (listener) => {
        entry.listeners.add(listener)
        if (entry.progress !== null) {
          try {
            listener(entry.progress.value)
          } catch {
            // A broken listener must not fail the shared work.
          }
        }
        return () => { entry.listeners.delete(listener) }
      },
      release: () => {
        if (released) return
        released = true
        entry.subscribers -= 1
        if (entry.subscribers > 0) return
        if (!entry.settled) entry.controller.abort()
        entry.listeners.clear()
        if (this.entries.get(key) === entry) this.entries.delete(key)
      },
    }
  }
}
