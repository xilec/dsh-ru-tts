//! Wire contract of the sidecar: newline-delimited JSON on stdio.
//!
//! Requests carry an opaque id that every frame for that request echoes.
//! Diagnostics never touch stdout. The protocol revision is published by
//! `describe` and `warmup` so a Host with another revision can refuse the
//! service before it issues an engine call.

use serde::{Deserialize, Serialize};

/// Protocol revision understood by this build.
pub const PROTOCOL_VERSION: u32 = 1;

/// One user-dictionary entry: a source token, its spoken form and optional
/// Russian inflected forms. The service validates it with RuVox's rules before
/// the pipeline applies it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct DictionaryEntrySpec {
    /// Source token: one Latin or Russian word, internal hyphens allowed.
    pub from: String,
    /// Spoken replacement; may carry one `+` stress mark before a vowel.
    pub to: String,
    /// Additional Russian inflected forms sharing the replacement.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub forms: Vec<String>,
}

/// One inbound request line.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "method", rename_all = "kebab-case")]
pub enum Request {
    /// Report identity and readiness without loading the model.
    Describe,
    /// Load the bundle and answer with the same shape as `describe`.
    Warmup,
    /// Synthesize one text.
    Synthesize {
        /// Text already prepared by the Host.
        text: String,
        /// Selected voice id.
        voice: String,
        /// Per-call duration multiplier; protocol v1 refuses any value.
        #[serde(default, rename = "durationScale")]
        duration_scale: Option<f32>,
        /// Emit PCM frames as produced instead of one complete WAV.
        #[serde(default)]
        stream: bool,
        /// Fenced-code reading mode from the configuration card.
        #[serde(default, rename = "code_block_mode")]
        code_block_mode: Option<String>,
        /// English prose reading mode from the configuration card.
        #[serde(default, rename = "english_reading")]
        english_reading: Option<String>,
        /// User pronunciation overrides; empty keeps every built-in reading.
        #[serde(default)]
        dictionary: Vec<DictionaryEntrySpec>,
    },

    /// Signal a running synthesis to stop.
    Cancel {
        /// Id of the synthesis to cancel.
        target: String,
    },
    /// Flush queued work and exit.
    Shutdown,
}

/// Envelope shared by every request.
#[derive(Debug, Clone, Deserialize)]
pub struct Envelope {
    /// Caller-supplied request id.
    pub id: String,
    /// Method and its payload.
    #[serde(flatten)]
    pub request: Request,
}

/// One outbound response line.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum Response {
    /// Successful answer with a method-specific result.
    Ok {
        /// Echoed request id.
        id: String,
        /// Serialized result object.
        result: serde_json::Value,
    },
    /// Failure with a stable, operator-safe code.
    Err {
        /// Echoed request id.
        id: String,
        /// Stable failure code.
        code: ErrorCode,
        /// Human-readable detail.
        message: String,
    },
    /// One audio frame.
    Audio {
        /// Echoed request id.
        id: String,
        /// Zero-based frame number.
        seq: u32,
        /// Container of the payload.
        format: AudioFormat,
        /// Base64-encoded audio bytes.
        data: String,
    },
    /// Terminal marker of a synthesis.
    Done {
        /// Echoed request id.
        id: String,
        /// Total audio duration in seconds.
        duration_sec: f64,
        /// Words of the synthesis in reading order; empty when untimed.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        words: Vec<WordTiming>,
    },
}

/// One word of a timed synthesis.
///
/// `start`/`end` are media seconds; `start_char`/`end_char` are codepoint
/// offsets into the request text the sidecar synthesized, so a host can slice
/// the spoken token without re-running the normalization pipeline.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WordTiming {
    /// Start in seconds from the beginning of the utterance.
    pub start: f64,
    /// End in seconds.
    pub end: f64,
    /// Inclusive start codepoint in the request text.
    pub start_char: usize,
    /// Exclusive end codepoint in the request text.
    pub end_char: usize,
}

/// Stable failure codes; this union is part of the protocol.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    /// Line was not a request this service understands.
    BadRequest,
    /// Known method but unsupported request option or revision.
    Unsupported,
    /// Bundle directory is missing or invalid.
    BundleMissing,
    /// Engine or ONNX Runtime failure.
    EngineFailed,
    /// Unknown voice id.
    VoiceUnknown,
    /// Text the engine refuses.
    TextInvalid,
    /// Synthesis observed a cancellation.
    Cancelled,
    /// Request raced the shutdown.
    #[allow(dead_code)]
    ShuttingDown,
}

/// Audio container of a frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AudioFormat {
    /// Complete PCM16 WAV file.
    Wav,
    /// Raw PCM16 little-endian mono frames.
    Pcm,
}

/// Result of `describe` and `warmup`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DescribeResult {
    /// Protocol revision of this binary.
    pub protocol_version: u32,
    /// Crate version of the service.
    pub service_version: String,
    /// Engine identity, e.g. `terattsv2-distilled`.
    pub engine: String,
    /// Whether the model is loaded.
    pub ready: bool,
    /// Output sample rate in Hz.
    pub sample_rate: u32,
    /// Voices available in the loaded bundle.
    pub voices: Vec<VoiceInfo>,
    /// Why the engine is not ready, when it is not.
    pub detail: Option<String>,
    /// Absolute ffmpeg path for Opus streaming, when one was found.
    pub ffmpeg_path: Option<String>,
}

/// One selectable voice.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VoiceInfo {
    /// Voice id from the bundle manifest.
    pub id: String,
    /// Language tag of the voice.
    pub language: String,
}

impl Response {
    /// Build a successful answer from any serializable result.
    pub fn ok(id: impl Into<String>, result: impl Serialize) -> Self {
        Self::Ok {
            id: id.into(),
            result: serde_json::to_value(result).unwrap_or(serde_json::Value::Null),
        }
    }

    /// Build a failure with a stable code.
    pub fn err(id: impl Into<String>, code: ErrorCode, message: impl Into<String>) -> Self {
        Self::Err {
            id: id.into(),
            code,
            message: message.into(),
        }
    }
}

/// Parse one request line.
pub fn parse(line: &str) -> Result<Envelope, serde_json::Error> {
    serde_json::from_str(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describe_envelope_keeps_the_request_id() {
        let envelope = parse(r#"{"id":"7","method":"describe"}"#).expect("valid request");
        assert_eq!(envelope.id, "7");
        assert_eq!(envelope.request, Request::Describe);
    }

    #[test]
    fn synthesize_defaults_and_duration_scale() {
        let envelope = parse(
            r#"{"id":"s1","method":"synthesize","text":"Привет","voice":"ru_m5","stream":true}"#,
        )
        .expect("valid request");
        match envelope.request {
            Request::Synthesize {
                text,
                voice,
                duration_scale,
                stream,
                ..
            } => {
                assert_eq!(text, "Привет");
                assert_eq!(voice, "ru_m5");
                assert_eq!(duration_scale, None);
                assert!(stream);
            }
            other => panic!("unexpected request: {other:?}"),
        }
        let scaled = parse(
            r#"{"id":"s2","method":"synthesize","text":"x","voice":"v","durationScale":1.2}"#,
        )
        .expect("valid request");
        match scaled.request {
            Request::Synthesize { duration_scale, .. } => assert_eq!(duration_scale, Some(1.2)),
            other => panic!("unexpected request: {other:?}"),
        }
    }

    #[test]
    fn parses_synthesize_with_dictionary() {
        let envelope = parse(
            r#"{"id":"s2","method":"synthesize","text":"GitHub","voice":"ru_m5","dictionary":[{"from":"GitHub","to":"гитхаб"},{"from":"замок","to":"зам+ок","forms":["замка","замке"]}]}"#,
        )
        .expect("valid request");
        match envelope.request {
            Request::Synthesize { dictionary, .. } => {
                assert_eq!(dictionary.len(), 2);
                assert_eq!(dictionary[0].from, "GitHub");
                assert_eq!(dictionary[0].to, "гитхаб");
                assert!(dictionary[0].forms.is_empty());
                assert_eq!(dictionary[1].forms, ["замка", "замке"]);
            }
            other => panic!("unexpected request: {other:?}"),
        }
    }

    #[test]
    fn a_dictionary_entry_serializes_without_empty_forms() {
        let entry = DictionaryEntrySpec {
            from: "GitHub".to_string(),
            to: "гитхаб".to_string(),
            forms: Vec::new(),
        };
        assert_eq!(
            serde_json::to_value(&entry).expect("serialize"),
            serde_json::json!({"from": "GitHub", "to": "гитхаб"}),
        );
    }

    #[test]
    fn cancel_and_shutdown_parse() {
        assert_eq!(
            parse(r#"{"id":"c","method":"cancel","target":"s1"}"#)
                .expect("cancel")
                .request,
            Request::Cancel {
                target: "s1".to_string()
            },
        );
        assert_eq!(
            parse(r#"{"id":"q","method":"shutdown"}"#)
                .expect("shutdown")
                .request,
            Request::Shutdown,
        );
    }

    #[test]
    fn malformed_lines_are_rejected_without_panicking() {
        for line in [
            "not json",
            "[]",
            r#"{"method":"describe"}"#,
            r#"{"id":7,"method":"describe"}"#,
            r#"{"id":"1","method":"unknown"}"#,
        ] {
            assert!(parse(line).is_err(), "line should fail: {line}");
        }
    }

    #[test]
    fn errors_and_frames_serialize_to_the_expected_shape() {
        let err = Response::err("s1", ErrorCode::VoiceUnknown, "unknown voice");
        assert_eq!(
            serde_json::to_value(&err).expect("serialize"),
            serde_json::json!({"type": "err", "id": "s1", "code": "voice-unknown", "message": "unknown voice"}),
        );
        let frame = Response::Audio {
            id: "s1".to_string(),
            seq: 0,
            format: AudioFormat::Wav,
            data: "UklGRg==".to_string(),
        };
        let value = serde_json::to_value(&frame).expect("serialize");
        assert_eq!(value["type"], "audio");
        assert_eq!(value["format"], "wav");
        assert_eq!(value["seq"], 0);
    }

    #[test]
    fn done_carries_word_timings_only_when_timed() {
        let timed = Response::Done {
            id: "s1".to_string(),
            duration_sec: 1.5,
            words: vec![WordTiming {
                start: 0.0,
                end: 0.5,
                start_char: 0,
                end_char: 6,
            }],
        };
        let value = serde_json::to_value(&timed).expect("serialize");
        assert_eq!(value["type"], "done");
        assert_eq!(value["words"][0]["start_char"], 0);
        assert_eq!(value["words"][0]["end_char"], 6);
        assert_eq!(value["words"][0]["start"], 0.0);
        let untimed = Response::Done {
            id: "s1".to_string(),
            duration_sec: 1.0,
            words: Vec::new(),
        };
        let value = serde_json::to_value(&untimed).expect("serialize");
        assert!(
            value.get("words").is_none(),
            "an untimed done stays compatible"
        );
    }

    #[test]
    fn describe_result_publishes_the_protocol_revision() {
        let result = DescribeResult {
            protocol_version: PROTOCOL_VERSION,
            service_version: "0.1.0".to_string(),
            engine: "terattsv2-distilled".to_string(),
            ready: false,
            sample_rate: 44_100,
            voices: vec![VoiceInfo {
                id: "ru_m5".to_string(),
                language: "ru".to_string(),
            }],
            detail: Some("bundle not loaded".to_string()),
            ffmpeg_path: None,
        };

        let value = serde_json::to_value(Response::ok("1", &result)).expect("serialize");
        assert_eq!(value["type"], "ok");
        assert_eq!(value["result"]["protocol_version"], 1);
        assert_eq!(value["result"]["sample_rate"], 44_100);
        assert_eq!(value["result"]["voices"][0]["id"], "ru_m5");
        assert_eq!(value["result"]["ffmpeg_path"], serde_json::Value::Null);
    }

    #[test]
    fn reading_options_and_encoder_path_use_the_wire_names() {
        let envelope = parse(
            r#"{"id":"r1","method":"synthesize","text":"Привет","voice":"ru_m5","code_block_mode":"full","english_reading":"narrated"}"#,
        )
        .expect("valid request");
        match envelope.request {
            Request::Synthesize {
                code_block_mode,
                english_reading,
                ..
            } => {
                assert_eq!(code_block_mode.as_deref(), Some("full"));
                assert_eq!(english_reading.as_deref(), Some("narrated"));
            }
            other => panic!("unexpected request: {other:?}"),
        }

        let result = DescribeResult {
            protocol_version: PROTOCOL_VERSION,
            service_version: "0.1.0".to_string(),
            engine: "terattsv2-distilled".to_string(),
            ready: true,
            sample_rate: 44_100,
            voices: vec![VoiceInfo {
                id: "ru_m5".to_string(),
                language: "ru".to_string(),
            }],
            detail: None,
            ffmpeg_path: Some("/usr/bin/ffmpeg".to_string()),
        };
        let value = serde_json::to_value(Response::ok("1", &result)).expect("serialize");
        assert_eq!(value["result"]["ffmpeg_path"], "/usr/bin/ffmpeg");
    }
}
