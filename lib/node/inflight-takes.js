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
/** A table of shared work keyed by string. */
export class InFlightTakes {
    entries = new Map();
    /** Number of keys currently in flight; exposed for tests and diagnostics. */
    get size() {
        return this.entries.size;
    }
    /**
     * Join the work for `key`, starting it only when no live entry exists.
     * @param key - identity of the work (a cache filename in this plugin).
     * @param start - begin the work with the shared cancellation signal.
     * @returns the shared promise and a release handle for this caller.
     */
    join(key, start) {
        const live = this.entries.get(key);
        if (live !== undefined) {
            live.subscribers += 1;
            return this.lease(key, live, false);
        }
        const controller = new AbortController();
        const entry = {
            controller,
            value: new Promise(() => undefined),
            subscribers: 1,
            settled: false,
        };
        let started;
        try {
            started = start(controller.signal);
        }
        catch (error) {
            started = Promise.reject(error);
        }
        entry.value = started.then((value) => { entry.settled = true; return value; }, (error) => {
            entry.settled = true;
            if (this.entries.get(key) === entry)
                this.entries.delete(key);
            throw error;
        });
        // Nobody may be waiting yet; a rejection must not become an unhandled
        // promise error between `start` and the caller attaching a handler.
        void entry.value.catch(() => undefined);
        this.entries.set(key, entry);
        return this.lease(key, entry, true);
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
    subscribe(key) {
        const live = this.entries.get(key);
        if (live === undefined)
            return null;
        live.subscribers += 1;
        return this.lease(key, live, false);
    }
    /** Build one caller's release handle. */
    lease(key, entry, leader) {
        let released = false;
        return {
            leader,
            value: entry.value,
            signal: entry.controller.signal,
            release: () => {
                if (released)
                    return;
                released = true;
                entry.subscribers -= 1;
                if (entry.subscribers > 0)
                    return;
                if (!entry.settled)
                    entry.controller.abort();
                if (this.entries.get(key) === entry)
                    this.entries.delete(key);
            },
        };
    }
}
//# sourceMappingURL=inflight-takes.js.map