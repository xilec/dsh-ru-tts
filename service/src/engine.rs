//! Thin adapter around the RuVox engine crates.
//!
//! Inference and text normalization live in RuVox; this module only prepares
//! language segments for the pipeline output and converts samples to PCM16.
//! No engine or normalization code is duplicated here.

use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, MutexGuard};

use teratts::{Engine, Language, Segment, StreamSummary, Synthesis};
use tts_contract::TextProfile;
use tts_normalize::EngineKind;
use tts_normalize::dictionary::{
    DictionaryEntry, DictionaryError, UserDictionary, validate_entry_with_forms,
    validate_no_form_collisions,
};
use tts_normalize::pipeline::EnglishReading;
use tts_normalize::pipeline::normalizers::code_blocks::CodeBlockMode;
use tts_normalize::pipeline::{Span, SpanKind, TTSPipeline};

use tts_normalize::profiles::profile_for;

use crate::protocol::{DictionaryEntrySpec, VoiceInfo};

const PCM16_SCALE: f32 = i16::MAX as f32;

/// One loaded model and the text pipeline feeding it.
pub struct SynthEngine {
    engine: Engine,
    profile: &'static TextProfile,
    pipeline: Mutex<TTSPipeline>,
}

impl SynthEngine {
    /// Open the ONNX sessions from an installed bundle.
    pub fn load(bundle: &Path) -> teratts::Result<Self> {
        Ok(Self {
            engine: Engine::load(bundle)?,
            profile: profile_for(EngineKind::TeraTts),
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
        teratts::SAMPLE_RATE
    }

    /// Install the user pronunciation dictionary for the next synthesis.
    ///
    /// Entries arrive with each request, so a saved dictionary applies without
    /// restarting the sidecar. RuVox owns validation and matching; this method
    /// only converts the wire type and hands the map to the pipeline.
    pub fn apply_dictionary(&self, entries: &[DictionaryEntrySpec]) -> Result<(), DictionaryError> {
        let mut pipeline = self.pipeline();
        apply_dictionary_to(&mut pipeline, entries)
    }

    fn pipeline(&self) -> MutexGuard<'_, TTSPipeline> {
        self.pipeline
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Normalize and synthesize one WAV.
    pub fn synthesize(
        &self,
        text: &str,
        voice: &str,
        cancelled: &AtomicBool,
        code_block_mode: Option<&str>,
        english_reading: Option<&str>,
    ) -> teratts::Result<Synthesis> {
        let (text, spans) = self.prepare(text, code_block_mode, english_reading);

        let segments = segments_for(&text, &spans);
        let policy = &self.profile.chunk;
        self.engine.synthesize_segments(
            &segments,
            voice,
            policy,
            cancelled,
            policy.pauses.segment_ms,
        )
    }

    /// Normalize and synthesize, emitting PCM16 frames as they arrive.
    pub fn synthesize_stream(
        &self,
        text: &str,
        voice: &str,
        cancelled: &AtomicBool,
        code_block_mode: Option<&str>,
        english_reading: Option<&str>,
        emit: &mut dyn FnMut(&[u8]) -> teratts::Result<()>,
    ) -> teratts::Result<StreamSummary> {
        let (text, spans) = self.prepare(text, code_block_mode, english_reading);

        let segments = segments_for(&text, &spans);
        let policy = &self.profile.chunk;
        let mut frame = Vec::new();
        self.engine.synthesize_stream(
            &segments,
            voice,
            policy,
            cancelled,
            policy.pauses.segment_ms,
            &mut |part| {
                frame.clear();
                encode_pcm16(part.samples, &mut frame);
                emit(&frame)
            },
        )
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
        (
            neutralize_code_markup(processed.text, &processed.spans),
            processed.spans,
        )
    }
}
/// Validate dictionary entries before the engine is loaded.
///
/// The worker refuses a bad dictionary up front: a hand-edited entry must
/// answer `bad-request` instead of a bundle error or a partial audio frame.
pub fn validate_dictionary(entries: &[DictionaryEntrySpec]) -> Result<(), DictionaryError> {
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
) -> Result<(), DictionaryError> {
    validate_dictionary(entries)?;
    let mut dictionary = UserDictionary::default();
    if !entries.is_empty() {
        dictionary.replace_all(dictionary_entries(entries));
    }
    pipeline.set_user_dictionary(dictionary);
    Ok(())
}

/// Split normalized text into language segments using the pipeline's spans.
/// Spans are sorted and non-overlapping, so one linear pass is enough.
fn segments_for<'a>(text: &'a str, spans: &[Span]) -> Vec<Segment<'a>> {
    let chars: Vec<char> = text.chars().collect();
    let offsets: Vec<usize> = text
        .char_indices()
        .map(|(byte, _)| byte)
        .chain(std::iter::once(text.len()))
        .collect();
    let count = chars.len();

    let mut segments = Vec::new();
    let mut push = |start: usize, end: usize, language: Language| {
        if start >= end {
            return;
        }
        let piece = &text[offsets[start]..offsets[end]];
        let Some(prefix) = piece
            .char_indices()
            .find(|(_, character)| character.is_alphanumeric())
            .map(|(byte, _)| byte)
        else {
            return;
        };
        segments.push(Segment {
            text: &piece[prefix..],
            language,
            text_start: start + piece[..prefix].chars().count(),
        });
    };

    let mut cursor = 0usize;
    for span in spans {
        let start = span.start.min(count);
        let end = span.end.min(count);
        if start > cursor {
            push(cursor, start, Language::Ru)
        }
        let language = if span.lang == Some("en") {
            Language::En
        } else {
            Language::Ru
        };
        push(cursor.max(start), end, language);
        cursor = cursor.max(end);
    }
    if cursor < count {
        push(cursor, count, Language::Ru)
    }
    if segments.is_empty() {
        segments.push(Segment {
            text,
            language: Language::Ru,
            text_start: 0,
        });
    }
    segments
}

/// Replace `<` and `>` inside code spans with spaces: the engine's text
/// frontend treats them as markup, while code legitimately contains both.
fn neutralize_code_markup(text: String, spans: &[Span]) -> String {
    let in_code = |index: usize| {
        spans
            .iter()
            .any(|span| span.kind == SpanKind::CodeBlock && span.start <= index && index < span.end)
    };
    let mut chars: Vec<char> = text.chars().collect();
    let mut replaced = false;
    for (index, character) in chars.iter_mut().enumerate() {
        if matches!(character, '<' | '>') && in_code(index) {
            *character = ' ';
            replaced = true;
        }
    }
    if replaced {
        chars.into_iter().collect()
    } else {
        text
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
        let processed =
            pipeline.process_for_engine("GitHub и замка", profile_for(EngineKind::TeraTts));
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

    fn span(start: usize, end: usize, lang: Option<&'static str>) -> Span {
        Span {
            kind: SpanKind::CodeBlock,
            lang,
            start,
            end,
        }
    }

    #[test]
    fn one_russian_segment_without_spans() {
        let segments = segments_for("Привет мир", &[]);
        assert_eq!(segments.len(), 1);
        assert_eq!(segments[0].text, "Привет мир");
        assert_eq!(segments[0].language, Language::Ru);
    }

    #[test]
    fn english_span_creates_two_boundaries() {
        let segments = segments_for("Код Vec работает", &[span(4, 7, Some("en"))]);
        assert_eq!(segments.len(), 3);
        assert_eq!(segments[1].text, "Vec");
        assert_eq!(segments[1].language, Language::En);
        assert_eq!(segments[1].text_start, 4);
    }

    #[test]
    fn punctuation_only_gaps_are_dropped() {
        let segments = segments_for("Привет. Hello", &[span(8, 13, Some("en"))]);
        assert!(
            segments
                .iter()
                .all(|item| item.text.chars().any(char::is_alphanumeric))
        );
    }

    #[test]
    fn code_markup_is_neutralized_without_shifting_spans() {
        let text = neutralize_code_markup("Vec<T>".to_string(), &[span(0, 6, Some("en"))]);
        assert_eq!(text, "Vec T ");
        assert_eq!(text.chars().count(), 6);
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
