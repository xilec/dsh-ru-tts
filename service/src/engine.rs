//! Thin adapter around the RuVox engine crates.
//!
//! Inference and text normalization live in RuVox; this module only feeds the
//! normalized text and its spans to the shared engine contract, collects the
//! streamed samples and converts them to the wire formats. No engine or
//! normalization code is duplicated here.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};

use teratts::Engine;
use tts_contract::TextProfile;
use tts_engine::{CancelToken, Error, Result, StreamingEngine, Summary, SynthesisInput};
use tts_normalize::dictionary::{
    DictionaryEntry, DictionaryError, UserDictionary, validate_entry_with_forms,
    validate_no_form_collisions,
};
use tts_normalize::pipeline::EnglishReading;
use tts_normalize::pipeline::normalizers::code_blocks::CodeBlockMode;
use tts_normalize::pipeline::{Span, TTSPipeline};

use crate::protocol::{DictionaryEntrySpec, VoiceInfo};

const PCM16_SCALE: f32 = i16::MAX as f32;

/// One buffered synthesis result, ready for the WAV wire frame.
pub struct BufferedSynthesis {
    pub wav: Vec<u8>,
    pub duration_sec: f64,
}

/// One loaded model and the text pipeline feeding it.
pub struct SynthEngine {
    engine: Box<dyn StreamingEngine>,
    profile: &'static TextProfile,
    pipeline: Mutex<TTSPipeline>,
}

impl SynthEngine {
    /// Open the ONNX sessions from an installed bundle.
    pub fn load(bundle: &Path) -> Result<Self> {
        Ok(Self {
            engine: Box::new(Engine::load(bundle)?),
            profile: &teratts::profile::PROFILE,
            pipeline: Mutex::new(TTSPipeline::new()),
        })
    }

    /// Voices advertised by the bundle manifest.
    pub fn voices(&self) -> Vec<VoiceInfo> {
        self.engine
            .voices()
            .iter()
            .map(|voice| VoiceInfo {
                id: voice.id.clone(),
                language: voice.language.clone(),
            })
            .collect()
    }

    /// Output sample rate of the engine.
    pub fn sample_rate(&self) -> u32 {
        self.engine.sample_rate().get()
    }

    /// Install the user pronunciation dictionary for the next synthesis.
    ///
    /// Entries arrive with each request, so a saved dictionary applies without
    /// restarting the sidecar. RuVox owns validation and matching; this method
    /// only converts the wire type and hands the map to the pipeline.
    pub fn apply_dictionary(
        &self,
        entries: &[DictionaryEntrySpec],
    ) -> std::result::Result<(), DictionaryError> {
        let mut pipeline = self.pipeline();
        apply_dictionary_to(&mut pipeline, entries)
    }

    fn pipeline(&self) -> MutexGuard<'_, TTSPipeline> {
        self.pipeline
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Normalize and synthesize one buffered WAV.
    pub fn synthesize(
        &mut self,
        text: &str,
        voice: &str,
        cancelled: &AtomicBool,
        code_block_mode: Option<&str>,
        english_reading: Option<&str>,
    ) -> Result<BufferedSynthesis> {
        let (text, spans) = self.prepare(text, code_block_mode, english_reading);
        let input = SynthesisInput::new(&text, &spans);
        let bridge = CancelBridge::new(cancelled);
        let mut samples = Vec::new();
        let summary = self
            .engine
            .synthesize(&input, voice, bridge.token(), &mut |part| {
                if bridge.stopped() {
                    return;
                }
                samples.extend_from_slice(part);
            })?;
        if bridge.stopped() {
            return Err(Error::Cancelled);
        }
        let wav = teratts::synth::encode_wav(&samples)?;
        let sample_rate = f64::from(summary.sample_rate.get());
        Ok(BufferedSynthesis {
            wav,
            duration_sec: samples.len() as f64 / sample_rate,
        })
    }

    /// Normalize and synthesize, emitting PCM16 frames as they arrive.
    pub fn synthesize_stream(
        &mut self,
        text: &str,
        voice: &str,
        cancelled: &AtomicBool,
        code_block_mode: Option<&str>,
        english_reading: Option<&str>,
        emit: &mut dyn FnMut(&[u8]) -> Result<()>,
    ) -> Result<Summary> {
        let (text, spans) = self.prepare(text, code_block_mode, english_reading);
        let input = SynthesisInput::new(&text, &spans);
        let bridge = CancelBridge::new(cancelled);
        let mut frame = Vec::new();
        let mut emit_failed = false;
        let summary = self
            .engine
            .synthesize(&input, voice, bridge.token(), &mut |part| {
                if emit_failed || bridge.stopped() {
                    return;
                }
                frame.clear();
                encode_pcm16(part, &mut frame);
                if emit(&frame).is_err() {
                    emit_failed = true;
                    bridge.token().cancel();
                }
            })?;
        if emit_failed || bridge.stopped() {
            return Err(Error::Cancelled);
        }
        Ok(summary)
    }

    fn prepare(
        &self,
        text: &str,
        code_block_mode: Option<&str>,
        english_reading: Option<&str>,
    ) -> (String, Vec<Span>) {
        let mut pipeline = self.pipeline();
        if let Some(value) = code_block_mode {
            // The card says `full`; the pipeline's canonical name is `read`.
            let value = if value == "full" { "read" } else { value };
            pipeline.set_code_block_mode(CodeBlockMode::from_config(value));
        }
        if let Some(value) = english_reading {
            pipeline.set_english_reading(EnglishReading::from_config(value));
        }
        let processed = pipeline.process_for_engine(text, self.profile);
        (processed.text, processed.spans)
    }
}
/// Validate dictionary entries before the engine is loaded.
///
/// The worker refuses a bad dictionary up front: a hand-edited entry must
/// answer `bad-request` instead of a bundle error or a partial audio frame.
pub fn validate_dictionary(
    entries: &[DictionaryEntrySpec],
) -> std::result::Result<(), DictionaryError> {
    let parsed = dictionary_entries(entries);
    for entry in &parsed {
        validate_entry_with_forms(&entry.from, &entry.to, &entry.forms)?;
    }
    validate_no_form_collisions(&parsed)
}

/// Operator-safe reason for a refused dictionary, with no raw entry text.
pub fn dictionary_error_message(error: &DictionaryError) -> &'static str {
    match error {
        DictionaryError::InvalidFrom => "the source word must be one token",
        DictionaryError::InvalidTo => "the spoken form is empty or too long",
        DictionaryError::InvalidStress => "the stress mark must precede a Russian vowel",
        DictionaryError::InvalidForm => "an inflected form is invalid or duplicated",
        DictionaryError::FormCollision(_) => "an inflected form belongs to another entry",
        _ => "the pronunciation dictionary is invalid",
    }
}

/// Convert wire entries into RuVox's dictionary type.
fn dictionary_entries(entries: &[DictionaryEntrySpec]) -> Vec<DictionaryEntry> {
    entries
        .iter()
        .map(|entry| DictionaryEntry {
            from: entry.from.clone(),
            to: entry.to.clone(),
            forms: entry.forms.clone(),
        })
        .collect()
}

/// Build a user dictionary from the wire entries and install it on `pipeline`.
///
/// An empty list clears the dictionary, which keeps built-in readings; every
/// entry is validated with RuVox's own rules before the pipeline sees it.
fn apply_dictionary_to(
    pipeline: &mut TTSPipeline,
    entries: &[DictionaryEntrySpec],
) -> std::result::Result<(), DictionaryError> {
    validate_dictionary(entries)?;
    let mut dictionary = UserDictionary::default();
    if !entries.is_empty() {
        dictionary.replace_all(dictionary_entries(entries));
    }
    pipeline.set_user_dictionary(dictionary);
    Ok(())
}

/// Bridges the protocol's cancellation flag to the shared token.
///
/// The wire protocol cancels through an `AtomicBool` shared with the worker;
/// the engine contract takes a [`CancelToken`]. The bridge starts the token
/// cancelled when the flag is already set, and the sink calls [`Self::stopped`]
/// before forwarding each part, which also flips the token when the caller
/// cancelled meanwhile.
struct CancelBridge<'a> {
    host: &'a AtomicBool,
    token: CancelToken,
}

impl<'a> CancelBridge<'a> {
    fn new(host: &'a AtomicBool) -> Self {
        let token = CancelToken::new();
        if host.load(Ordering::Relaxed) {
            token.cancel();
        }
        Self { host, token }
    }

    fn token(&self) -> &CancelToken {
        &self.token
    }

    fn stopped(&self) -> bool {
        if self.host.load(Ordering::Relaxed) {
            self.token.cancel();
            true
        } else {
            false
        }
    }
}

/// Convert f32 samples to little-endian PCM16, clamping out-of-range values.
fn encode_pcm16(samples: &[f32], out: &mut Vec<u8>) {
    out.reserve(samples.len() * 2);
    for sample in samples {
        let value = (sample.clamp(-1.0, 1.0) * PCM16_SCALE).round() as i16;
        out.extend_from_slice(&value.to_le_bytes());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dictionary_entry_changes_normalized_text() {
        let mut pipeline = TTSPipeline::new();
        let entries = [
            DictionaryEntrySpec {
                from: "GitHub".to_string(),
                to: "гитхаб".to_string(),
                forms: Vec::new(),
            },
            DictionaryEntrySpec {
                from: "замок".to_string(),
                to: "зам+ок".to_string(),
                forms: vec!["замка".to_string()],
            },
        ];
        apply_dictionary_to(&mut pipeline, &entries).expect("valid dictionary");
        let processed = pipeline.process_for_engine("GitHub и замка", &teratts::profile::PROFILE);
        assert!(
            processed.text.contains("гитхаб"),
            "normalized text: {}",
            processed.text
        );
        assert!(
            processed.text.contains("зам+ок"),
            "normalized text: {}",
            processed.text
        );
    }

    #[test]
    fn invalid_dictionary_entry_is_rejected() {
        let mut pipeline = TTSPipeline::new();
        let entries = [DictionaryEntrySpec {
            from: "not a token".to_string(),
            to: "x".to_string(),
            forms: Vec::new(),
        }];
        assert!(apply_dictionary_to(&mut pipeline, &entries).is_err());
    }

    #[test]
    fn dictionary_errors_never_echo_the_rejected_text() {
        let error = DictionaryError::FormCollision("private-form".to_string());
        let message = dictionary_error_message(&error);
        assert!(!message.contains("private-form"));
        assert!(!message.is_empty());
    }

    #[test]
    fn pipeline_output_feeds_the_contract_input() {
        let mut pipeline = TTSPipeline::new();
        let processed = pipeline.process_for_engine("Привет мир", &teratts::profile::PROFILE);
        let input = SynthesisInput::new(&processed.text, &processed.spans);
        assert!(!input.text.is_empty());
        assert_eq!(input.spans.len(), processed.spans.len());
        assert!(input.text.chars().any(char::is_alphanumeric));
    }

    #[test]
    fn a_cancelled_host_flag_cancels_the_token() {
        let flag = AtomicBool::new(false);
        let bridge = CancelBridge::new(&flag);
        assert!(!bridge.token().is_cancelled());
        assert!(!bridge.stopped());

        flag.store(true, Ordering::Relaxed);
        assert!(bridge.stopped(), "the sink must observe the host flag");
        assert!(
            bridge.token().is_cancelled(),
            "the engine polls the token, not the host flag"
        );
    }

    #[test]
    fn a_pre_cancelled_request_never_starts_the_engine() {
        let flag = AtomicBool::new(true);
        let bridge = CancelBridge::new(&flag);
        assert!(bridge.token().is_cancelled());
        assert!(bridge.stopped());
    }

    #[test]
    fn pcm16_clamps_and_uses_little_endian() {
        let mut out = Vec::new();
        encode_pcm16(&[0.0, 1.0, -1.0, 2.0], &mut out);
        assert_eq!(out.len(), 8);
        assert_eq!(i16::from_le_bytes([out[0], out[1]]), 0);
        assert_eq!(i16::from_le_bytes([out[2], out[3]]), i16::MAX);
        assert_eq!(i16::from_le_bytes([out[4], out[5]]), -i16::MAX);
        assert_eq!(i16::from_le_bytes([out[6], out[7]]), i16::MAX);
    }
}
