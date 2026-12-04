/**
 * Agent tool `ru-tts-say`: synthesize text and write the WAV into the
 * session workspace. The tool only produces a file; delivering it as a voice
 * message belongs to the channel's own tools.
 * @module dsh-ru-tts/tool
 */
/** Tool name. */
export declare const SAY_TOOL = "ru-tts-say";
/** Workspace subdirectory receiving the WAV files. */
export declare const SPEECH_DIR = "tts";
/** Synthesis request accepted by the tool. */
export interface SayRequest {
    text: string;
    voice?: string | undefined;
    /** LLM model id that produced the answer; selects its voice-map entry. */
    model?: string | undefined;
}
/** Dependencies supplied by the Host plugin. */
export interface SayToolDeps {
    synthesize(request: SayRequest): Promise<Uint8Array>;
    log?(message: string): void;
}
/** Tool result. */
export interface SayResult {
    path: string;
    bytes: number;
    durationMs: number;
}
/**
 * File name `speech-<UTC stamp>-<8 hex>.wav`.
 * @param now - epoch milliseconds.
 * @param id - unique id.
 * @returns a collision-resistant, sortable file name.
 */
export declare function speechFileName(now?: number, id?: string): string;
/**
 * Duration of a canonical 44-byte-header PCM16 WAV, in milliseconds.
 * @param bytes - WAV file bytes.
 * @returns the duration, or 0 for a layout this tool cannot read.
 */
export declare function wavDurationMs(bytes: Uint8Array): number;
/**
 * Build the tool definition around one synthesis function.
 * @param deps - synthesis operation and optional diagnostic sink.
 * @returns the tool registration object.
 */
export declare function createSayTool(deps: SayToolDeps): {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    output: Record<string, unknown>;
    execute(args: unknown, exec: unknown): Promise<SayResult>;
};
