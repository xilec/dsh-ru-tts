/**
 * ffmpeg-backed Opus/WebM encoder for progressive speech playback.
 *
 * The sidecar produces raw PCM16 frames. This module owns one encoder process
 * per take: its stdin accepts the samples, its stdout is the growing WebM file
 * the browser appends to a media source. The muxer writes its header before
 * the first audio frame, so a response can start without buffering a take.
 * @module dsh-ru-tts/opus-stream
 */
import { spawn } from 'node:child_process';
/** Exact media type the browser's media source needs. */
export const OPUS_CONTENT_TYPE = 'audio/webm; codecs=opus';
/** Speech bitrate: clear voice without wasting bandwidth. */
const BITRATE = '48k';
/** Opus decodes at 48 kHz regardless of the engine's output rate. */
const OUTPUT_RATE = 48_000;
/**
 * Build the ffmpeg arguments for one PCM16 input stream.
 * @param sampleRate - input sample rate from the service description.
 * @returns the argument vector, excluding the binary path.
 */
export function opusEncoderArgs(sampleRate) {
    return [
        '-hide_banner', '-loglevel', 'error',
        '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', 'pipe:0',
        '-c:a', 'libopus', '-b:a', BITRATE, '-ar', String(OUTPUT_RATE),
        '-f', 'webm', '-live', '1', '-flush_packets', '1',
        '-cluster_time_limit', '200', '-cluster_size_limit', '32768',
        'pipe:1',
    ];
}
/** One supervised ffmpeg process. */
export class OpusEncoder {
    child;
    exited;
    stderrTail = '';
    lastError = null;
    /**
     * Start the encoder. The caller must consume stdout.
     * @param binary - absolute ffmpeg path reported by the service.
     * @param sampleRate - input PCM sample rate.
     */
    constructor(binary, sampleRate) {
        this.child = spawn(binary, opusEncoderArgs(sampleRate), { stdio: ['pipe', 'pipe', 'pipe'] });
        // Capture 'close' in the constructor: a killed process may have closed
        // before a caller starts waiting for it.
        this.exited = new Promise((resolve) => {
            this.child.once('close', (code) => { resolve(code ?? -1); });
        });
        this.child.on('error', (error) => { this.lastError = error.message; });
        this.child.stdin.on('error', (error) => { this.lastError = error.message; });
        this.child.stderr.setEncoding('utf8');
        this.child.stderr.on('data', (chunk) => {
            this.stderrTail = `${this.stderrTail}${chunk}`.slice(-4096);
        });
    }
    /** @returns the encoder's stdout stream. */
    get stdout() { return this.child.stdout; }
    /** Write one PCM frame. */
    write(chunk) {
        return this.child.stdin.write(Buffer.from(chunk));
    }
    /** Signal the end of PCM input so ffmpeg can flush the tail. */
    end() {
        if (!this.child.stdin.destroyed)
            this.child.stdin.end();
    }
    /** Stop the process; safe after a normal exit. */
    kill() {
        if (this.child.exitCode === null && !this.child.killed)
            this.child.kill('SIGKILL');
    }
    /** @returns spawn or pipe diagnostics, or an empty string. */
    get diagnostics() { return this.lastError ?? this.stderrTail.trim(); }
    /** @returns the process exit code, or -1 when it was killed by a signal. */
    waitForExit() { return this.exited; }
}
//# sourceMappingURL=opus-stream.js.map