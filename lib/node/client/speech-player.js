/**
 * MediaSource-backed player for one Opus/WebM speech take.
 *
 * The Host sends one growing WebM file. The browser appends its chunks to a
 * `SourceBuffer`, so the native media element decodes Opus and its
 * `playbackRate` time-stretches without changing the voice pitch. The same
 * element remains seekable after the response ends and its duration is final.
 * @module dsh-ru-tts/client/speech-player
 */
import { openOpusSpeech, TtsClientError } from "./api.js";
import { clampRate, clampVolume } from "./player-prefs.js";
/** Media type the Host's encoder produces. */
export const OPUS_MIME = 'audio/webm; codecs=opus';
/**
 * Clamp a seek request to audio that exists.
 * @param requested - target in seconds.
 * @param buffered - buffered end while the take is live.
 * @param duration - final duration after the stream ends, or null while live.
 * @returns a target inside the playable audio.
 */
export function clampSeek(requested, buffered, duration) {
    const available = duration ?? buffered;
    if (!Number.isFinite(requested) || !Number.isFinite(available) || available <= 0)
        return 0;
    return Math.min(Math.max(0, requested), Math.max(0, available - 0.05));
}
/** Rough length used only while the track is still growing. */
export function estimateSpeechDuration(text) {
    const chars = text.trim().length;
    if (chars === 0)
        return 0;
    // Twelve characters per second is a conservative speaking-rate estimate.
    return Math.max(2, Math.round((chars / 12) * 10) / 10);
}
/** Build a snapshot from a media element and the player's known extents. */
function stateOf(audio, status, buffered, liveDuration, finalDuration, error, errorCode) {
    const duration = finalDuration ?? Math.max(buffered, liveDuration);
    return {
        status,
        playing: !audio.paused && !audio.ended && status !== 'error',
        ended: status === 'ended',
        currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
        duration: Math.max(0, duration),
        buffered: Math.max(0, buffered),
        buffering: status === 'playing' && audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
        error,
        errorCode,
    };
}
/** One MSE-backed take; the session owns at most a handful of these. */
export class SpeechPlayer {
    audio;
    options;
    abort = new AbortController();
    objectUrl = null;
    mediaSource = null;
    sourceBuffer = null;
    buffered = 0;
    expected = 0;
    finalDuration = null;
    status = 'loading';
    // A media element resets playbackRate when a new source is loaded, so the
    // requested rate has to survive source attachment and be re-applied.
    rate = 1;
    error = null;
    errorCode = null;
    playIntent = true;
    started = false;
    complete = false;
    closed = false;
    /** @param options - state sink, initial preferences and test factories. */
    constructor(options) {
        this.options = options;
        this.audio = (options.createAudio ?? (() => new Audio()))();
        this.audio.volume = clampVolume(options.volume ?? 1);
        this.audio.muted = options.muted === true;
        this.setRate(options.rate ?? 1);
        // Explicitly ask the element to keep the pitch when time-stretching.
        const pitch = this.audio;
        pitch.preservesPitch = true;
        pitch.mozPreservesPitch = true;
        pitch.webkitPreservesPitch = true;
        this.audio.addEventListener('timeupdate', () => { this.refresh(); });
        this.audio.addEventListener('progress', () => { this.refresh(); });
        this.audio.addEventListener('waiting', () => { this.refresh(); });
        this.audio.addEventListener('seeked', () => { this.refresh(); });
        this.audio.addEventListener('playing', () => {
            if (this.status !== 'error')
                this.status = 'playing';
            this.refresh();
        });
        this.audio.addEventListener('pause', () => {
            if (this.status !== 'ended' && this.status !== 'error')
                this.status = 'paused';
            this.refresh();
        });
        this.audio.addEventListener('ended', () => {
            this.status = 'ended';
            this.refresh();
        });
        this.audio.addEventListener('error', () => {
            this.fail('the browser could not decode the speech stream', 'engine-failed');
        });
    }
    /** @returns the current immutable view. */
    snapshot() {
        return stateOf(this.audio, this.status, this.buffered, this.expected, this.finalDuration, this.error, this.errorCode);
    }
    /** @returns whether the response ended and the element has a final duration. */
    get finished() { return this.complete && !this.closed; }
    /**
     * Synthesize one answer and append the encoded bytes as they arrive.
     * @param request - text and optional voice override.
     * @returns when the stream and playback have been set up, not when it ends.
     */
    async start(request) {
        if (this.started)
            return;
        this.started = true;
        try {
            this.expected = estimateSpeechDuration(request.text);
            await this.openSourceBuffer();
            if (this.closed)
                return;
            const speech = await openOpusSpeech(request, { signal: this.abort.signal });
            void this.fetchTimings(request);
            const reader = speech.chunks.getReader();
            for (;;) {
                const next = await reader.read();
                if (next.done)
                    break;
                if (this.closed)
                    return;
                if (next.value !== undefined && next.value.length > 0)
                    await this.append(next.value);
            }
            await this.finishStream();
        }
        catch (error) {
            if (this.closed || (error instanceof DOMException && error.name === 'AbortError'))
                return;
            const code = error instanceof TtsClientError ? error.code : 'generic';
            this.fail(error instanceof Error ? error.message : String(error), code);
        }
    }
    /**
     * Play a finished WAV when the browser cannot use a media source at all.
     * @param blob - complete audio from the one-shot route.
     */
    async playBlob(blob) {
        if (this.started && this.status !== 'error')
            return;
        this.started = true;
        this.status = 'loading';
        this.error = null;
        this.errorCode = null;
        try {
            this.objectUrl = URL.createObjectURL(blob);
            this.audio.src = this.objectUrl;
            this.applyRate();
            await new Promise((resolve) => {
                const onMeta = () => {
                    this.audio.removeEventListener('loadedmetadata', onMeta);
                    resolve();
                };
                this.audio.addEventListener('loadedmetadata', onMeta);
                this.audio.load();
                // A browser that never fires metadata still gets a usable player.
                setTimeout(resolve, 3000);
            });
            this.finalDuration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
            this.buffered = this.finalDuration;
            this.expected = this.finalDuration;
            this.complete = true;
            void this.playElement();
            this.refresh();
        }
        catch (error) {
            this.fail(error instanceof Error ? error.message : String(error), 'generic');
        }
    }
    /** Pause without dropping the buffered audio. */
    pause() {
        this.playIntent = false;
        this.audio.pause();
        // A pause before the element ever played emits no pause event, and "loading"
        // would stay on the card while fully buffered; the intent is paused.
        if (this.status === 'loading')
            this.status = 'paused';
        this.refresh();
    }
    /** Resume from the current position; a finished take restarts. */
    resume() {
        if (this.audio.ended)
            this.seek(0);
        this.playIntent = true;
        void this.playElement();
    }
    /** Toggle play and pause. */
    toggle() {
        if (this.audio.paused)
            this.resume();
        else
            this.pause();
    }
    /** @param seconds - absolute target, clamped to received audio. */
    seek(seconds) {
        const target = clampSeek(seconds, this.bufferedNow(), this.finalDuration);
        try {
            this.audio.currentTime = target;
        }
        catch {
            // A buffer being torn down cannot seek; keep the previous position.
        }
        if (this.status === 'ended' && target < (this.finalDuration ?? this.buffered)) {
            this.status = 'paused';
        }
        this.refresh();
    }
    /** @param rate - new pitch-preserving playback rate. */
    setRate(rate) {
        this.rate = clampRate(rate);
        this.applyRate();
    }
    /** Re-apply the requested rate after the element loads a new source. */
    applyRate() {
        this.audio.defaultPlaybackRate = this.rate;
        this.audio.playbackRate = this.rate;
    }
    /** @param volume - new output gain in [0, 1]. */
    setVolume(volume) {
        this.audio.volume = clampVolume(volume);
    }
    /** @param muted - whether output is muted. */
    setMuted(muted) {
        this.audio.muted = muted;
    }
    /** @returns the media position in seconds; the highlight's only clock. */
    position() {
        return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
    }
    /** Load the take's timings without ever failing the playback it belongs to. */
    async fetchTimings(request) {
        const load = this.options.loadTimings;
        if (load === undefined)
            return;
        const deliver = (timings) => {
            if (this.closed)
                return;
            this.options.onTimings?.(timings);
        };
        let timings = null;
        let streamed = false;
        try {
            timings = await load(request, (update) => {
                streamed = true;
                deliver(update);
            });
        }
        catch {
            timings = null;
        }
        // A loader that never reported an update (an old single-shot loader, or a
        // failure) still hands its result over once.
        if (!streamed)
            deliver(timings);
    }
    /** Cancel the request, stop audio and release all object URLs. */
    close() {
        if (this.closed)
            return;
        this.closed = true;
        this.abort.abort();
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
        if (this.objectUrl !== null)
            URL.revokeObjectURL(this.objectUrl);
        this.objectUrl = null;
        this.mediaSource = null;
        this.sourceBuffer = null;
    }
    /** Attach an empty media source and wait for its source buffer. */
    async openSourceBuffer() {
        if (typeof MediaSource === 'undefined'
            || !MediaSource.isTypeSupported(OPUS_MIME)) {
            throw new TtsClientError('unsupported', 'this browser cannot play Opus in WebM through MediaSource');
        }
        const source = (this.options.createMediaSource ?? (() => new MediaSource()))();
        this.mediaSource = source;
        this.objectUrl = URL.createObjectURL(source);
        this.audio.src = this.objectUrl;
        this.applyRate();
        if (source.readyState !== 'open') {
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    cleanup();
                    reject(new TtsClientError('generic', 'the media source did not open in time'));
                }, 15_000);
                const cleanup = () => {
                    clearTimeout(timer);
                    source.removeEventListener('sourceopen', onOpen);
                    source.removeEventListener('sourceclose', onClose);
                };
                const onOpen = () => { cleanup(); resolve(); };
                const onClose = () => {
                    cleanup();
                    reject(new TtsClientError('generic', 'the media source closed before it opened'));
                };
                source.addEventListener('sourceopen', onOpen);
                source.addEventListener('sourceclose', onClose);
            });
        }
        if (this.closed)
            throw new TtsClientError('cancelled', 'the player was closed');
        this.sourceBuffer = source.addSourceBuffer(OPUS_MIME);
    }
    /** Append one chunk and wait for the source buffer to accept the next. */
    async append(chunk) {
        const buffer = this.sourceBuffer;
        if (buffer === null)
            throw new TtsClientError('generic', 'the media buffer is not ready');
        await new Promise((resolve, reject) => {
            const onEnd = () => { buffer.removeEventListener('updateend', onEnd); resolve(); };
            const onError = () => {
                buffer.removeEventListener('error', onError);
                reject(new TtsClientError('engine-failed', 'the browser rejected a speech audio chunk'));
            };
            buffer.addEventListener('updateend', onEnd, { once: true });
            buffer.addEventListener('error', onError, { once: true });
            try {
                buffer.appendBuffer(chunk);
            }
            catch (error) {
                buffer.removeEventListener('updateend', onEnd);
                buffer.removeEventListener('error', onError);
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
        this.buffered = this.bufferedNow();
        this.maybePlay();
        this.refresh();
    }
    /** Mark the stream complete so playback becomes fully seekable. */
    async finishStream() {
        this.complete = true;
        const source = this.mediaSource;
        if (source !== null && source.readyState === 'open') {
            if (this.sourceBuffer?.updating === true) {
                await new Promise((resolve) => {
                    this.sourceBuffer?.addEventListener('updateend', () => resolve(), { once: true });
                });
            }
            try {
                source.endOfStream();
            }
            catch {
                // A closed source (abort) needs no end marker.
            }
        }
        this.buffered = this.bufferedNow();
        const duration = this.audio.duration;
        this.finalDuration = Number.isFinite(duration) && duration > 0 ? duration : this.buffered;
        if (this.audio.ended)
            this.status = 'ended';
        this.maybePlay();
        this.refresh();
    }
    /** Play only once the buffer actually holds media data. */
    maybePlay() {
        if (!this.playIntent || this.closed || this.bufferedNow() <= 0)
            return;
        void this.playElement();
    }
    async playElement() {
        if (this.closed)
            return;
        try {
            await this.audio.play();
            this.status = 'playing';
        }
        catch (error) {
            if (error instanceof DOMException && error.name === 'NotAllowedError') {
                this.playIntent = false;
                this.status = 'paused';
            }
            else if (!(error instanceof DOMException && error.name === 'AbortError') && !this.closed) {
                this.fail(error instanceof Error ? error.message : String(error));
            }
        }
        this.refresh();
    }
    /** @returns the end of the last buffered range, or the last known extent. */
    bufferedNow() {
        const ranges = this.audio.buffered;
        if (ranges.length === 0)
            return this.buffered;
        return ranges.end(ranges.length - 1);
    }
    refresh() {
        if (this.closed)
            return;
        if (this.status !== 'error' && this.status !== 'loading') {
            if (this.audio.ended && this.status !== 'paused')
                this.status = 'ended';
            else if (!this.audio.paused)
                this.status = 'playing';
            else if (this.status !== 'ended')
                this.status = 'paused';
        }
        if (this.status !== 'ended')
            this.buffered = this.bufferedNow();
        this.options.onChange(this.snapshot());
    }
    fail(message, code = 'generic') {
        if (this.closed)
            return;
        this.error = message;
        this.errorCode = code;
        this.status = 'error';
        this.abort.abort();
        this.audio.pause();
        this.options.onChange(this.snapshot());
    }
}
//# sourceMappingURL=speech-player.js.map