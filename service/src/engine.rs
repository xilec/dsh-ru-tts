//! Thin adapter around the RuVox engine crates.
//!
//! Inference and text normalization live in RuVox; this module only feeds the
//! normalized text and its spans to the shared engine contract, collects the
//! streamed samples and converts them to the wire formats. No engine or
//! normalization code is duplicated here.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};

use tts_engine::{CancelToken, Error, Result, Summary, SynthesisInput, TimedEngine, TimedWord};
use tts_normalize::dictionary::{
    DictionaryEntry, DictionaryError, UserDictionary, validate_entry_with_forms,
    validate_no_form_collisions,
};
use tts_normalize::pipeline::EnglishReading;
use tts_normalize::pipeline::normalizers::code_blocks::CodeBlockMode;
use tts_normalize::pipeline::{ProcessedText, TTSPipeline};

use crate::protocol::{DictionaryEntrySpec, VoiceInfo, WordTiming};

const PCM16_SCALE: f32 = i16::MAX as f32;

/// Contract identity the GigaEdge engine publishes.
pub const GIGAEDGE_ID: &str = "gigaedge-tts";
/// Contract identity the TeraTTSv2 engine publishes.
pub const TERATTS_ID: &str = "terattsv2-distilled";
/// Declared GigaEdge rate, published before the model loads.
pub const GIGAEDGE_SAMPLE_RATE: u32 = 24_000;
/// Declared TeraTTSv2 rate, published before the model loads.
pub const TERATTS_SAMPLE_RATE: u32 = 44_100;

/// Which RuVox engine this process serves.
///
/// The selection is fixed for the process lifetime: the host starts one
/// sidecar per choice, so there is no in-process switch and no second set of
/// ONNX sessions. `--engine` and `DSH_RU_TTS_ENGINE` carry the value; the
/// default is GigaEdge.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum EngineChoice {
    /// 24 kHz GigaEdge VITS, the default engine.
    #[default]
    GigaEdge,
    /// 44.1 kHz TeraTTSv2 with native English reading.
    TeraTts,
}

impl EngineChoice {
    /// Values accepted from the command line and the environment.
    pub const ACCEPTED: [&'static str; 2] = ["gigaedge", "teratts"];

    /// Parse a selection value; unknown values are refused.
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim() {
            "gigaedge" => Some(Self::GigaEdge),
            "teratts" => Some(Self::TeraTts),
            _ => None,
        }
    }

    /// Value used in diagnostics and in the environment.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::GigaEdge => "gigaedge",
            Self::TeraTts => "teratts",
        }
    }

    /// Contract identity published while the model is cold.
    pub fn engine_id(self) -> &'static str {
        match self {
            Self::GigaEdge => GIGAEDGE_ID,
            Self::TeraTts => TERATTS_ID,
        }
    }

    /// Declared sample rate published while the model is cold.
    pub fn declared_sample_rate(self) -> u32 {
        match self {
            Self::GigaEdge => GIGAEDGE_SAMPLE_RATE,
            Self::TeraTts => TERATTS_SAMPLE_RATE,
        }
    }

    /// Open the selected engine's sessions through the timed contract.
    pub fn load(self, bundle: &Path) -> Result<Box<dyn TimedEngine>> {
        match self {
            Self::GigaEdge => Ok(Box::new(gigaedge::Engine::load(bundle)?)),
            Self::TeraTts => Ok(Box::new(teratts::Engine::load(bundle)?)),
        }
    }
}

/// One buffered synthesis result, ready for the WAV wire frame.
///
/// The WAV route writes the header at the summary's own rate, so any
/// contract engine (44.1 kHz or 24 kHz) can answer it.
pub struct BufferedSynthesis {
    pub wav: Vec<u8>,
    pub duration_sec: f64,
}

/// One loaded model and the text pipeline feeding it.
pub struct SynthEngine {
    engine: Box<dyn TimedEngine>,
    pipeline: Mutex<TTSPipeline>,
}

impl SynthEngine {
    /// Open the ONNX sessions of the selected engine from an installed bundle.
    pub fn load(bundle: &Path, choice: EngineChoice) -> Result<Self> {
        Ok(Self {
            engine: choice.load(bundle)?,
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

    /// Stable engine identity from the shared contract.
    pub fn engine_id(&self) -> &'static str {
        self.engine.engine_id()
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
        // Answer a request cancelled before the call without normalizing or
        // touching the engine; the protocol expects `cancelled` first.
        if cancelled.load(Ordering::Relaxed) {
            return Err(Error::Cancelled);
        }
        let processed = self.prepare(text, code_block_mode, english_reading);
        let input = SynthesisInput::new(&processed.text, &processed.spans);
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
        let wav = crate::wav::encode_wav(&samples, summary.sample_rate.get())?;
        Ok(BufferedSynthesis {
            wav,
            duration_sec: duration_sec(&summary),
        })
    }

    /// Normalize and synthesize, emitting PCM16 frames as they arrive and
    /// returning the word timings of the same audio.
    pub fn synthesize_stream(
        &mut self,
        text: &str,
        voice: &str,
        cancelled: &AtomicBool,
        code_block_mode: Option<&str>,
        english_reading: Option<&str>,
        emit: &mut dyn FnMut(&[u8]) -> Result<()>,
    ) -> Result<StreamedSynthesis> {
        if cancelled.load(Ordering::Relaxed) {
            return Err(Error::Cancelled);
        }
        let processed = self.prepare(text, code_block_mode, english_reading);
        let input = SynthesisInput::new(&processed.text, &processed.spans);
        let bridge = CancelBridge::new(cancelled);
        let mut frame = Vec::new();
        let mut emit_failed = false;
        let mut timed = Vec::new();
        let summary = self.engine.synthesize_timed(
            &input,
            voice,
            bridge.token(),
            &mut |part| {
                if emit_failed || bridge.stopped() {
                    return;
                }
                frame.clear();
                encode_pcm16(part, &mut frame);
                if emit(&frame).is_err() {
                    emit_failed = true;
                    bridge.token().cancel();
                }
            },
            &mut timed,
            &mut |_, _| {},
        )?;
        if emit_failed || bridge.stopped() {
            return Err(Error::Cancelled);
        }
        let words = map_words(&processed, &timed, duration_sec(&summary));
        Ok(StreamedSynthesis { summary, words })
    }

    fn prepare(
        &self,
        text: &str,
        code_block_mode: Option<&str>,
        english_reading: Option<&str>,
    ) -> ProcessedText {
        let mut pipeline = self.pipeline();
        if let Some(value) = code_block_mode {
            // The card says `full`; the pipeline's canonical name is `read`.
            let value = if value == "full" { "read" } else { value };
            pipeline.set_code_block_mode(CodeBlockMode::from_config(value));
        }
        if let Some(value) = english_reading {
            pipeline.set_english_reading(EnglishReading::from_config(value));
        }
        let profile = self.engine.text_profile();
        pipeline.process_for_engine(text, profile)
    }
}

/// Wall-clock length of the audio a synthesis call reported.
pub(crate) fn duration_sec(summary: &Summary) -> f64 {
    summary.samples as f64 / f64::from(summary.sample_rate.get())
}

/// One streamed synthesis with the word timings of the same audio.
pub struct StreamedSynthesis {
    /// Samples and rate reported by the engine.
    pub summary: Summary,
    /// Word timings mapped onto the request text.
    pub words: Vec<WordTiming>,
}

/// Map engine word timings onto codepoint ranges of the request text.
///
/// `TimedWord` ranges index the normalized text; `ProcessedText.mapping` turns
/// them back into ranges of the text this process received. An entry that
/// cannot be mapped, or that would break the sorted, in-duration,
/// non-overlapping contract the protocol publishes, is dropped instead of
/// being clamped.
fn map_words(processed: &ProcessedText, timed: &[TimedWord], duration: f64) -> Vec<WordTiming> {
    let normalized_chars = processed.text.chars().count();
    let original_chars = processed.mapping.original.chars().count();
    let mut words = Vec::with_capacity(timed.len());
    let mut last_end = 0;
    let mut last_time_end = 0.0_f64;
    for word in timed {
        let usable = word.start.is_finite()
            && word.end.is_finite()
            && word.start + 1e-6 >= last_time_end
            && word.start < word.end
            && word.end <= duration + 1e-6
            && word.start_char < word.end_char
            && word.end_char <= normalized_chars;
        if !usable {
            continue;
        }
        let (start_char, end_char) = processed
            .mapping
            .get_original_range(word.start_char, word.end_char);
        if start_char >= end_char || end_char > original_chars || start_char < last_end {
            continue;
        }
        words.push(WordTiming {
            start: word.start,
            end: word.end,
            start_char,
            end_char,
        });
        last_time_end = word.end;
        last_end = end_char;
    }
    words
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
    use tts_engine::{SampleRate, StreamingEngine};
    use tts_normalize::pipeline::SpanKind;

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
        pipeline.set_english_reading(EnglishReading::Auto);
        let processed = pipeline.process_for_engine("Код Vec работает", &teratts::profile::PROFILE);
        assert_eq!(processed.text, "Код Vec работает");
        let span = processed
            .spans
            .iter()
            .find(|span| span.kind == SpanKind::ProseLatin)
            .expect("the English word must be annotated");
        assert_eq!(span.lang, Some("en"));
        assert_eq!((span.start, span.end), (4, 7));

        let input = SynthesisInput::new(&processed.text, &processed.spans);
        assert_eq!(input.text, processed.text);
        assert_eq!(input.spans.len(), processed.spans.len());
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

    struct FakeEngine {
        parts: Vec<Vec<f32>>,
        rate: u32,
    }

    impl StreamingEngine for FakeEngine {
        fn load(_bundle: &Path) -> Result<Self> {
            Err(Error::Synthesis(
                "the fake engine has no bundle".to_string(),
            ))
        }

        fn engine_id(&self) -> &'static str {
            "fake"
        }

        fn sample_rate(&self) -> SampleRate {
            SampleRate::new(self.rate).expect("the fake rate is non-zero")
        }

        fn voices(&self) -> &[tts_engine::Voice] {
            &[]
        }

        fn text_profile(&self) -> &'static tts_contract::TextProfile {
            &teratts::profile::PROFILE
        }

        fn paragraph_pause(&self) -> std::time::Duration {
            std::time::Duration::ZERO
        }

        fn synthesize(
            &mut self,
            _input: &SynthesisInput<'_>,
            _voice: &str,
            cancel: &CancelToken,
            sink: &mut dyn FnMut(&[f32]),
        ) -> Result<Summary> {
            let mut samples = 0u64;
            for part in &self.parts {
                if cancel.is_cancelled() {
                    return Err(Error::Cancelled);
                }
                sink(part);
                samples += part.len() as u64;
                if cancel.is_cancelled() {
                    return Err(Error::Cancelled);
                }
            }
            Ok(Summary {
                sample_rate: self.sample_rate(),
                samples,
            })
        }
    }

    impl TimedEngine for FakeEngine {
        fn synthesize_timed(
            &mut self,
            input: &SynthesisInput<'_>,
            voice: &str,
            cancel: &CancelToken,
            sink: &mut dyn FnMut(&[f32]),
            words: &mut Vec<TimedWord>,
            _progress: &mut dyn FnMut(u64, u64),
        ) -> Result<Summary> {
            let summary = self.synthesize(input, voice, cancel, sink)?;
            let chars: Vec<char> = input.text.chars().collect();
            let start_char = chars.iter().position(|ch| !ch.is_whitespace());
            let end_char = start_char.map(|start| {
                chars[start..]
                    .iter()
                    .position(|ch| ch.is_whitespace())
                    .map_or(chars.len(), |offset| start + offset)
            });
            if let (Some(start_char), Some(end_char)) = (start_char, end_char) {
                let duration = summary.samples as f64 / f64::from(summary.sample_rate.get());
                words.push(TimedWord {
                    word: chars[start_char..end_char].iter().collect(),
                    start: 0.0,
                    end: duration.min(0.5),
                    start_char,
                    end_char,
                });
            }
            Ok(summary)
        }
    }

    fn fake(parts: Vec<Vec<f32>>) -> SynthEngine {
        fake_at(parts, 44_100)
    }

    fn fake_at(parts: Vec<Vec<f32>>, rate: u32) -> SynthEngine {
        SynthEngine {
            engine: Box::new(FakeEngine { parts, rate }),
            pipeline: Mutex::new(TTSPipeline::new()),
        }
    }

    #[test]
    fn the_wav_route_collects_every_part() {
        let mut engine = fake(vec![vec![0.5; 100], vec![-0.5; 50]]);
        let flag = AtomicBool::new(false);
        let result = engine
            .synthesize("Привет", "any", &flag, None, None)
            .expect("the fake engine cannot fail");
        assert!(result.wav.starts_with(b"RIFF"));
        assert_eq!(result.wav.len(), 44 + 300, "44-byte header plus PCM16");
        let data_len = u32::from_le_bytes(result.wav[40..44].try_into().unwrap());
        assert_eq!(data_len, 300);
        assert!((result.duration_sec - 150.0 / 44_100.0).abs() < f64::EPSILON);
    }

    #[test]
    fn the_fake_engine_reports_its_contract_identity() {
        assert_eq!(fake(Vec::new()).engine_id(), "fake");
    }

    #[test]
    fn the_wav_route_writes_the_rate_the_engine_reports() {
        let mut engine = fake_at(vec![vec![0.1; 10]], 24_000);
        let flag = AtomicBool::new(false);
        let result = engine
            .synthesize("Привет", "any", &flag, None, None)
            .expect("the writer accepts every contract rate");
        assert!(result.wav.starts_with(b"RIFF"));
        assert_eq!(
            u32::from_le_bytes(result.wav[24..28].try_into().unwrap()),
            24_000
        );
    }

    #[test]
    fn the_stream_route_forwards_every_part_and_counts_samples() {
        let mut engine = fake(vec![vec![0.1; 10], vec![0.2; 20], vec![0.3; 30]]);
        let flag = AtomicBool::new(false);
        let mut frames: Vec<Vec<u8>> = Vec::new();
        let result = engine
            .synthesize_stream("Привет", "any", &flag, None, None, &mut |frame| {
                frames.push(frame.to_vec());
                Ok(())
            })
            .expect("the fake engine cannot fail");
        assert_eq!(frames.len(), 3);
        assert_eq!(
            frames.iter().map(Vec::len).collect::<Vec<_>>(),
            [20, 40, 60]
        );
        assert_eq!(result.summary.samples, 60);
        assert_eq!(result.summary.sample_rate.get(), 44_100);
        assert_eq!(result.words.len(), 1, "the fake engine reports one word");
        assert_eq!(result.words[0].start_char, 0);
        assert_eq!(result.words[0].end_char, 6);
    }

    #[test]
    fn word_ranges_map_back_to_the_request_text() {
        let mut pipeline = TTSPipeline::new();
        let processed = pipeline.process_for_engine("Цена 42 рубля.", &teratts::profile::PROFILE);
        let needle = "сорок";
        let byte_start = processed
            .text
            .find(needle)
            .expect("the pipeline expands the number");
        let start_char = processed.text[..byte_start].chars().count();
        let end_char = start_char + needle.chars().count();
        let timed = TimedWord {
            word: needle.to_string(),
            start: 0.2,
            end: 0.4,
            start_char,
            end_char,
        };
        let words = map_words(&processed, &[timed], 1.0);
        assert_eq!(words.len(), 1, "the expanded word maps back");
        let original: Vec<char> = processed.mapping.original.chars().collect();
        let mapped: String = original[words[0].start_char..words[0].end_char]
            .iter()
            .collect();
        assert_eq!(mapped, "42", "the range names the source digits");
        assert!((words[0].start - 0.2).abs() < f64::EPSILON);
    }

    #[test]
    fn unusable_and_overlapping_word_ranges_are_dropped() {
        let mut pipeline = TTSPipeline::new();
        let processed = pipeline.process_for_engine("Привет мир", &teratts::profile::PROFILE);
        let outside = TimedWord {
            word: "x".to_string(),
            start: 0.0,
            end: 0.1,
            start_char: 100,
            end_char: 110,
        };
        assert!(map_words(&processed, &[outside], 1.0).is_empty());
        let first = TimedWord {
            word: "Привет".to_string(),
            start: 0.0,
            end: 0.2,
            start_char: 0,
            end_char: 3,
        };
        let overlap = TimedWord {
            word: "мир".to_string(),
            start: 0.2,
            end: 0.4,
            start_char: 1,
            end_char: 5,
        };
        let words = map_words(&processed, &[first.clone(), overlap], 1.0);
        assert_eq!(words.len(), 1, "an overlapping range is not painted twice");
        assert_eq!(words[0].end_char, 3);

        let beyond_audio = TimedWord {
            word: "Привет".to_string(),
            start: 0.0,
            end: 3.0,
            start_char: 0,
            end_char: 3,
        };
        assert!(
            map_words(&processed, &[beyond_audio], 1.0).is_empty(),
            "a word that ends past the rendered audio is dropped"
        );

        let late = TimedWord {
            word: "мир".to_string(),
            start: 0.5,
            end: 0.6,
            start_char: 6,
            end_char: 9,
        };
        let earlier = TimedWord {
            word: "Привет".to_string(),
            start: 0.1,
            end: 0.2,
            start_char: 0,
            end_char: 3,
        };
        let words = map_words(&processed, &[late, earlier], 1.0);
        assert_eq!(
            words.len(),
            1,
            "a word that starts before its predecessor is dropped"
        );
        assert!((words[0].start - 0.5).abs() < f64::EPSILON);

        let half = TimedWord {
            word: "Привет".to_string(),
            start: 0.0,
            end: 0.5,
            start_char: 0,
            end_char: 3,
        };
        let overlapping_time = TimedWord {
            word: "мир".to_string(),
            start: 0.3,
            end: 0.6,
            start_char: 6,
            end_char: 9,
        };
        let words = map_words(&processed, &[half, overlapping_time], 1.0);
        assert_eq!(
            words.len(),
            1,
            "a word that overlaps its predecessor in time is dropped"
        );
    }

    #[test]
    fn the_stream_route_stops_after_the_host_cancels() {
        let mut engine = fake(vec![vec![0.1; 10], vec![0.2; 10], vec![0.3; 10]]);
        let flag = AtomicBool::new(false);
        let mut frames = 0usize;
        let result =
            engine.synthesize_stream("Привет", "any", &flag, None, None, &mut |_| {
                frames += 1;
                if frames == 1 {
                    flag.store(true, Ordering::Relaxed);
                }
                Ok(())
            });
        assert!(matches!(result, Err(Error::Cancelled)));
        assert_eq!(frames, 1, "no frame after the host cancels");
    }

    #[test]
    fn a_failed_emit_cancels_the_rest_of_the_stream() {
        let mut engine = fake(vec![vec![0.1; 10], vec![0.2; 10], vec![0.3; 10]]);
        let flag = AtomicBool::new(false);
        let mut frames = 0usize;
        let result =
            engine.synthesize_stream("Привет", "any", &flag, None, None, &mut |_| {
                frames += 1;
                Err(Error::Cancelled)
            });
        assert!(matches!(result, Err(Error::Cancelled)));
        assert_eq!(frames, 1, "the dead channel stops the next part");
    }

    #[test]
    fn a_cancelled_request_answers_before_validation() {
        let mut engine = fake(vec![vec![0.1; 10]]);
        let flag = AtomicBool::new(true);
        let result = engine.synthesize("!!!", "unknown", &flag, None, None);
        assert!(
            matches!(result, Err(Error::Cancelled)),
            "a cancelled request wins over text and voice validation"
        );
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

    #[test]
    fn engine_choice_parses_both_values_and_refuses_others() {
        assert_eq!(
            EngineChoice::parse("gigaedge"),
            Some(EngineChoice::GigaEdge)
        );
        assert_eq!(
            EngineChoice::parse(" teratts "),
            Some(EngineChoice::TeraTts)
        );
        assert_eq!(EngineChoice::parse("kokoro"), None);
        assert_eq!(EngineChoice::ACCEPTED, ["gigaedge", "teratts"]);
    }

    #[test]
    fn engine_choice_publishes_the_contract_identity_and_rate() {
        assert_eq!(EngineChoice::GigaEdge.engine_id(), "gigaedge-tts");
        assert_eq!(EngineChoice::TeraTts.engine_id(), "terattsv2-distilled");
        assert_eq!(EngineChoice::GigaEdge.declared_sample_rate(), 24_000);
        assert_eq!(EngineChoice::TeraTts.declared_sample_rate(), 44_100);
        assert_eq!(EngineChoice::default(), EngineChoice::GigaEdge);
    }
}
