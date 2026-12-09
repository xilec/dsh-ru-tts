//! Local TTS sidecar entry point.
//!
//! Stdin carries one JSON request per line; stdout carries protocol lines
//! only. A reader thread parses, a worker owns the engine, and a writer
//! serializes responses in order. Diagnostics go to stderr through tracing.

mod engine;
mod protocol;

use std::collections::HashMap;
use std::env;
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use tracing_subscriber::EnvFilter;

use engine::{SynthEngine, dictionary_error_message, validate_dictionary};
use protocol::{
    AudioFormat, DescribeResult, DictionaryEntrySpec, Envelope, ErrorCode, PROTOCOL_VERSION,
    Request, Response,
};

const ENGINE_ID: &str = "terattsv2-distilled";
const FFMPEG_ENV: &str = "DSH_RU_TTS_FFMPEG";
const BUNDLE_ENV: &str = "DSH_RU_TTS_BUNDLE";

type Cancels = Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>;
type Outbox = Sender<Response>;

/// One job executed in order by the engine-owning worker.
enum Job {
    Describe(String),
    Warmup(String),
    Synthesize {
        id: String,
        text: String,
        voice: String,
        duration_scale: Option<f32>,
        stream: bool,
        code_block_mode: Option<String>,
        english_reading: Option<String>,
        dictionary: Vec<DictionaryEntrySpec>,
    },

    Shutdown(String),
}

/// Reading modes from the configuration card, passed to the text pipeline.
#[derive(Clone, Copy)]
struct ReadingOptions<'a> {
    code_block_mode: Option<&'a str>,
    english_reading: Option<&'a str>,
}

fn main() -> io::Result<()> {
    let filter =
        EnvFilter::try_from_env("RUST_LOG").unwrap_or_else(|_| EnvFilter::new("info,ort=warn"));
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(io::stderr)
        .init();
    tracing::info!(bundle = %bundle_dir().display(), "service started");

    let (responses, received) = mpsc::channel::<Response>();
    let writer = thread::spawn(move || write_responses(received));
    let (jobs, queued) = mpsc::channel::<Job>();
    let cancels: Cancels = Arc::new(Mutex::new(HashMap::new()));
    let worker = {
        let cancels = Arc::clone(&cancels);
        let responses = responses.clone();
        thread::spawn(move || run_worker(bundle_dir(), queued, cancels, responses))
    };

    for line in io::stdin().lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let Envelope { id, request } = match protocol::parse(&line) {
            Ok(envelope) => envelope,
            Err(error) => {
                tracing::warn!(%error, "unparsable request line");
                if responses
                    .send(Response::err("", ErrorCode::BadRequest, error.to_string()))
                    .is_err()
                {
                    break;
                }
                continue;
            }
        };
        match request {
            Request::Describe => {
                if jobs.send(Job::Describe(id)).is_err() {
                    break;
                }
            }
            Request::Warmup => {
                if jobs.send(Job::Warmup(id)).is_err() {
                    break;
                }
            }
            Request::Synthesize {
                text,
                voice,
                duration_scale,
                stream,
                code_block_mode,
                english_reading,
                dictionary,
            } => {
                let job = Job::Synthesize {
                    id,
                    text,
                    voice,
                    duration_scale,
                    stream,
                    code_block_mode,
                    english_reading,
                    dictionary,
                };

                if jobs.send(job).is_err() {
                    break;
                }
            }
            Request::Cancel { target } => {
                let cancelled = signal_cancel(&cancels, &target);
                let _ = responses.send(Response::ok(
                    id,
                    serde_json::json!({ "cancelled": cancelled }),
                ));
            }
            Request::Shutdown => {
                tracing::info!("shutdown requested");
                let _ = jobs.send(Job::Shutdown(id));
                break;
            }
        }
    }

    drop(jobs);
    let _ = worker.join();
    drop(responses);
    writer
        .join()
        .unwrap_or_else(|_| Err(io::Error::other("response writer panicked")))
}

/** Set the cancel flag of a running synthesis, if it is still registered. */
fn signal_cancel(cancels: &Cancels, target: &str) -> bool {
    let flag = cancels
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(target)
        .cloned();
    match flag {
        Some(flag) => {
            flag.store(true, Ordering::SeqCst);
            true
        }
        None => false,
    }
}

/** Execute queued jobs in order; only this thread touches the engine. */
fn run_worker(bundle: PathBuf, jobs: Receiver<Job>, cancels: Cancels, out: Outbox) {
    let ffmpeg_path = resolve_ffmpeg();
    let mut engine: Option<SynthEngine> = None;

    while let Ok(job) = jobs.recv() {
        match job {
            Job::Describe(id) => {
                let _ = out.send(Response::ok(
                    id,
                    describe(engine.as_ref(), &bundle, ffmpeg_path.as_deref()),
                ));
            }
            Job::Warmup(id) => match ensure_loaded(&mut engine, &bundle) {
                Ok(loaded) => {
                    let _ = out.send(Response::ok(
                        id,
                        describe(Some(&*loaded), &bundle, ffmpeg_path.as_deref()),
                    ));
                }
                Err(error) => {
                    let _ = out.send(error_response(id, error));
                }
            },
            Job::Synthesize {
                id,
                text,
                voice,
                duration_scale,
                stream,
                code_block_mode,
                english_reading,
                dictionary,
            } => {
                if duration_scale.is_some() {
                    let _ = out.send(Response::err(
                        id,
                        ErrorCode::Unsupported,
                        "durationScale is fixed at load time in protocol v1",
                    ));
                    continue;
                }
                if let Err(error) = validate_dictionary(&dictionary) {
                    let _ = out.send(Response::err(
                        id,
                        ErrorCode::BadRequest,
                        format!(
                            "invalid pronunciation dictionary: {}",
                            dictionary_error_message(&error)
                        ),
                    ));
                    continue;
                }
                tracing::info!(id = %id, voice = %voice, chars = text.chars().count(), "synthesis requested");
                let loaded = match ensure_loaded(&mut engine, &bundle) {
                    Ok(loaded) => loaded,
                    Err(error) => {
                        let _ = out.send(error_response(id, error));
                        continue;
                    }
                };
                if let Err(error) = loaded.apply_dictionary(&dictionary) {
                    tracing::warn!(id = %id, "pronunciation dictionary rejected");
                    let _ = out.send(Response::err(
                        id,
                        ErrorCode::BadRequest,
                        format!(
                            "invalid pronunciation dictionary: {}",
                            dictionary_error_message(&error)
                        ),
                    ));
                    continue;
                }
                let flag = Arc::new(AtomicBool::new(false));
                cancels
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .insert(id.clone(), Arc::clone(&flag));
                let reading = ReadingOptions {
                    code_block_mode: code_block_mode.as_deref(),
                    english_reading: english_reading.as_deref(),
                };
                if stream {
                    stream_synthesis(loaded, &id, &text, &voice, &flag, &out, reading);
                } else {
                    wav_synthesis(loaded, &id, &text, &voice, &flag, &out, reading);
                }

                cancels
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .remove(&id);
            }
            Job::Shutdown(id) => {
                let _ = out.send(Response::ok(id, serde_json::json!({})));
                tracing::info!("service stopped");
                break;
            }
        }
    }
}

/** Load the model once; later jobs reuse the same sessions. */
fn ensure_loaded<'a>(
    engine: &'a mut Option<SynthEngine>,
    bundle: &Path,
) -> Result<&'a mut SynthEngine, tts_engine::Error> {
    if engine.is_none() {
        tracing::info!(bundle = %bundle.display(), "loading model bundle");
        *engine = Some(SynthEngine::load(bundle)?);
    }
    Ok(engine
        .as_mut()
        .expect("engine was loaded immediately above"))
}

/** Answer one non-streaming synthesis with a single WAV frame and `done`. */
fn wav_synthesis(
    engine: &mut SynthEngine,
    id: &str,
    text: &str,
    voice: &str,
    cancelled: &AtomicBool,
    out: &Outbox,
    reading: ReadingOptions<'_>,
) {
    match engine.synthesize(
        text,
        voice,
        cancelled,
        reading.code_block_mode,
        reading.english_reading,
    ) {
        Ok(result) => {
            let _ = out.send(Response::Audio {
                id: id.to_string(),
                seq: 0,
                format: AudioFormat::Wav,
                data: BASE64.encode(&result.wav),
            });
            let _ = out.send(Response::Done {
                id: id.to_string(),
                duration_sec: result.duration_sec,
            });
        }
        Err(error) => {
            let _ = out.send(error_response(id, error));
        }
    }
}

/** Answer one streaming synthesis with PCM frames and a final marker. */
fn stream_synthesis(
    engine: &mut SynthEngine,
    id: &str,
    text: &str,
    voice: &str,
    cancelled: &AtomicBool,
    out: &Outbox,
    reading: ReadingOptions<'_>,
) {
    let mut seq = 0u32;
    let mut emit = |frame: &[u8]| -> tts_engine::Result<()> {
        let response = Response::Audio {
            id: id.to_string(),
            seq,
            format: AudioFormat::Pcm,
            data: BASE64.encode(frame),
        };
        seq += 1;
        out.send(response).map_err(|_| tts_engine::Error::Cancelled)
    };
    match engine.synthesize_stream(
        text,
        voice,
        cancelled,
        reading.code_block_mode,
        reading.english_reading,
        &mut emit,
    ) {
        Ok(summary) => {
            let duration_sec = summary.samples as f64 / f64::from(summary.sample_rate.get());
            let _ = out.send(Response::Done {
                id: id.to_string(),
                duration_sec,
            });
        }
        Err(error) => {
            let _ = out.send(error_response(id, error));
        }
    }
}

/** Engine description without loading the model. */
fn describe(
    engine: Option<&SynthEngine>,
    bundle: &Path,
    ffmpeg_path: Option<&str>,
) -> DescribeResult {
    let service_version = env!("CARGO_PKG_VERSION").to_string();
    match engine {
        Some(loaded) => DescribeResult {
            protocol_version: PROTOCOL_VERSION,
            service_version,
            engine: ENGINE_ID.to_string(),
            ready: true,
            sample_rate: loaded.sample_rate(),

            voices: loaded.voices(),
            detail: None,
            ffmpeg_path: ffmpeg_path.map(str::to_string),
        },

        None => {
            let installed = bundle.join("manifest.json").is_file();
            DescribeResult {
                protocol_version: PROTOCOL_VERSION,
                service_version,
                engine: ENGINE_ID.to_string(),
                ready: false,
                sample_rate: teratts::SAMPLE_RATE,
                voices: Vec::new(),
                detail: Some(if installed {
                    format!(
                        "the model is not loaded yet; the first synthesis loads it from {}",
                        bundle.display()
                    )
                } else {
                    format!(
                        "model bundle is not installed; expected at {}",
                        bundle.display()
                    )
                }),
                ffmpeg_path: ffmpeg_path.map(str::to_string),
            }
        }
    }
}

/// Resolve the ffmpeg binary reported to the Host for Opus streaming.
///
/// An explicit override wins when it points at a file; otherwise the first
/// `ffmpeg` on `PATH` is used. The packaged service wrapper adds its own.
fn resolve_ffmpeg() -> Option<String> {
    let explicit = env::var(FFMPEG_ENV)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    if let Some(path) = explicit {
        if Path::new(&path).is_file() {
            return Some(path);
        }
        tracing::warn!(path = %path, "{FFMPEG_ENV} does not point at a file; falling back to PATH");
    }
    let path_var = env::var_os("PATH")?;
    env::split_paths(&path_var)
        .map(|dir| dir.join("ffmpeg"))
        .find(|candidate| candidate.is_file())
        .map(|candidate| candidate.display().to_string())
}

/** Map an engine error onto the stable protocol vocabulary. */
fn error_response(id: impl Into<String>, error: tts_engine::Error) -> Response {
    let (code, message) = match error {
        tts_engine::Error::BundleNotInstalled(dir) => (
            ErrorCode::BundleMissing,
            format!("model bundle is missing at {}", dir.display()),
        ),
        tts_engine::Error::BundleCorrupt(detail) => (
            ErrorCode::EngineFailed,
            format!("model bundle is corrupt: {detail}"),
        ),
        tts_engine::Error::BundleIncompatible { found, expected } => (
            ErrorCode::EngineFailed,
            format!("unsupported bundle format {found}, expected {expected}"),
        ),
        tts_engine::Error::VoiceUnknown { voice, available } => (
            ErrorCode::VoiceUnknown,
            format!("unknown voice {voice:?}; available: {available}"),
        ),
        tts_engine::Error::InvalidText(detail) => (ErrorCode::TextInvalid, detail),
        tts_engine::Error::Synthesis(detail) => (ErrorCode::EngineFailed, detail),
        tts_engine::Error::Cancelled => (ErrorCode::Cancelled, "synthesis cancelled".to_string()),
    };
    tracing::warn!(?code, %message, "synthesis failed");
    Response::err(id, code, message)
}

/** Write every response as one flushed stdout line. */
fn write_responses(responses: Receiver<Response>) -> io::Result<()> {
    let stdout = io::stdout();
    let mut out = stdout.lock();
    for response in responses {
        let line = serde_json::to_string(&response)
            .unwrap_or_else(|error| format!(r#"{{"type":"err","id":"","code":"bad-request","message":"encode failed: {error}"}}"#));
        out.write_all(line.as_bytes())?;
        out.write_all(b"\n")?;
        out.flush()?;
    }
    Ok(())
}

/** Bundle directory from `--bundle`, then the environment, then a default. */
fn bundle_dir() -> PathBuf {
    bundle_dir_from(env::args().skip(1), env::var(BUNDLE_ENV).ok())
}

fn bundle_dir_from(args: impl Iterator<Item = String>, env_value: Option<String>) -> PathBuf {
    let mut args = args;
    while let Some(arg) = args.next() {
        if arg == "--bundle" {
            if let Some(path) = args.next() {
                return PathBuf::from(path);
            }
        } else if let Some(path) = arg.strip_prefix("--bundle=") {
            return PathBuf::from(path);
        }
    }
    env_value
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("terattsv2"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describe_reports_a_cold_engine() {
        let result = describe(None, Path::new("/bundles/terattsv2"), None);

        assert_eq!(result.protocol_version, PROTOCOL_VERSION);
        assert!(!result.ready);
        assert!(result.voices.is_empty());
        assert!(result.detail.as_deref().is_some_and(
            |text| text.contains("not installed") && text.contains("/bundles/terattsv2")
        ));
    }

    #[test]
    fn describe_reports_an_installed_but_cold_engine() {
        let dir = std::env::temp_dir().join(format!("dsh-ru-tts-describe-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a writable temp directory");
        std::fs::write(dir.join("manifest.json"), b"{}").expect("the manifest file");
        let result = describe(None, &dir, None);

        assert!(!result.ready);
        assert!(
            result
                .detail
                .as_deref()
                .is_some_and(|text| text.contains("not loaded yet"))
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn engine_errors_map_to_stable_codes() {
        let cases = [
            (
                tts_engine::Error::BundleNotInstalled(PathBuf::from("/missing")),
                ErrorCode::BundleMissing,
            ),
            (
                tts_engine::Error::BundleCorrupt("bad checksum".to_string()),
                ErrorCode::EngineFailed,
            ),
            (
                tts_engine::Error::BundleIncompatible {
                    found: 9,
                    expected: 1,
                },
                ErrorCode::EngineFailed,
            ),
            (
                tts_engine::Error::VoiceUnknown {
                    voice: "nope".to_string(),
                    available: "ru_m5".to_string(),
                },
                ErrorCode::VoiceUnknown,
            ),
            (
                tts_engine::Error::InvalidText("empty".to_string()),
                ErrorCode::TextInvalid,
            ),
            (
                tts_engine::Error::Synthesis("ort failed".to_string()),
                ErrorCode::EngineFailed,
            ),
            (tts_engine::Error::Cancelled, ErrorCode::Cancelled),
        ];
        for (error, expected) in cases {
            match error_response("s1", error) {
                Response::Err { id, code, .. } => {
                    assert_eq!(id, "s1");
                    assert_eq!(code, expected);
                }
                other => panic!("unexpected response: {other:?}"),
            }
        }
    }

    #[test]
    fn cancellation_returns_false_for_an_unknown_request() {
        let cancels: Cancels = Arc::new(Mutex::new(HashMap::new()));
        assert!(!signal_cancel(&cancels, "missing"));
    }

    #[test]
    fn cancellation_sets_the_flag_of_a_running_job() {
        let cancels: Cancels = Arc::new(Mutex::new(HashMap::new()));
        let flag = Arc::new(AtomicBool::new(false));
        cancels
            .lock()
            .expect("lock")
            .insert("s1".to_string(), Arc::clone(&flag));
        assert!(signal_cancel(&cancels, "s1"));
        assert!(flag.load(Ordering::SeqCst));
    }

    #[test]
    fn bundle_flag_beats_the_environment() {
        let args = ["--bundle", "/from/flag"].map(String::from);
        assert_eq!(
            bundle_dir_from(args.into_iter(), Some("/from/env".to_string())),
            PathBuf::from("/from/flag"),
        );
    }

    #[test]
    fn bundle_environment_is_the_fallback() {
        assert_eq!(
            bundle_dir_from(std::iter::empty(), Some("/from/env".to_string())),
            PathBuf::from("/from/env"),
        );
    }

    #[test]
    fn shutdown_answers_and_stops_the_worker() {
        let (jobs, queued) = mpsc::channel::<Job>();
        let (out, received) = mpsc::channel::<Response>();
        let cancels: Cancels = Arc::new(Mutex::new(HashMap::new()));
        let worker =
            thread::spawn(move || run_worker(PathBuf::from("/missing"), queued, cancels, out));
        jobs.send(Job::Shutdown("q".to_string())).expect("send");
        worker.join().expect("worker");
        drop(jobs);
        let answers: Vec<Response> = received.try_iter().collect();
        assert_eq!(answers.len(), 1);
        assert!(matches!(&answers[0], Response::Ok { id, .. } if id == "q"));
    }

    #[test]
    fn synthesis_without_a_bundle_fails_before_the_engine() {
        let (jobs, queued) = mpsc::channel::<Job>();
        let (out, received) = mpsc::channel::<Response>();
        let cancels: Cancels = Arc::new(Mutex::new(HashMap::new()));
        let worker =
            thread::spawn(move || run_worker(PathBuf::from("/missing"), queued, cancels, out));
        jobs.send(Job::Synthesize {
            id: "s1".to_string(),
            text: "Привет".to_string(),
            voice: "ru_m5".to_string(),
            duration_scale: None,
            stream: false,
            code_block_mode: None,
            english_reading: None,
            dictionary: Vec::new(),
        })
        .expect("send");
        jobs.send(Job::Shutdown("q".to_string())).expect("send");
        worker.join().expect("worker");
        drop(jobs);
        let answers: Vec<Response> = received.try_iter().collect();
        assert_eq!(answers.len(), 2);
        assert!(matches!(
            &answers[0],
            Response::Err {
                code: ErrorCode::BundleMissing,
                ..
            }
        ));
    }

    #[test]
    fn duration_scale_is_refused_by_protocol_v1() {
        let (jobs, queued) = mpsc::channel::<Job>();
        let (out, received) = mpsc::channel::<Response>();
        let cancels: Cancels = Arc::new(Mutex::new(HashMap::new()));
        let worker =
            thread::spawn(move || run_worker(PathBuf::from("/missing"), queued, cancels, out));
        jobs.send(Job::Synthesize {
            id: "s1".to_string(),
            text: "Привет".to_string(),
            voice: "ru_m5".to_string(),
            duration_scale: Some(1.1),
            stream: false,
            code_block_mode: None,
            english_reading: None,
            dictionary: Vec::new(),
        })
        .expect("send");
        jobs.send(Job::Shutdown("q".to_string())).expect("send");
        worker.join().expect("worker");
        drop(jobs);
        let answers: Vec<Response> = received.try_iter().collect();
        assert_eq!(answers.len(), 2);
        assert!(matches!(
            &answers[0],
            Response::Err {
                code: ErrorCode::Unsupported,
                ..
            }
        ));
    }

    #[test]
    fn an_invalid_dictionary_is_refused_before_loading_a_bundle() {
        let (jobs, queued) = mpsc::channel::<Job>();
        let (out, received) = mpsc::channel::<Response>();
        let cancels: Cancels = Arc::new(Mutex::new(HashMap::new()));
        let worker =
            thread::spawn(move || run_worker(PathBuf::from("/missing"), queued, cancels, out));
        jobs.send(Job::Synthesize {
            id: "s1".to_string(),
            text: "Привет".to_string(),
            voice: "ru_m5".to_string(),
            duration_scale: None,
            stream: false,
            code_block_mode: None,
            english_reading: None,
            dictionary: vec![DictionaryEntrySpec {
                from: "not a token".to_string(),
                to: "гитхаб".to_string(),
                forms: Vec::new(),
            }],
        })
        .expect("send");
        jobs.send(Job::Shutdown("q".to_string())).expect("send");
        worker.join().expect("worker");
        drop(jobs);
        let answers: Vec<Response> = received.try_iter().collect();
        assert_eq!(answers.len(), 2, "no audio frame follows the refusal");
        let (code, message) = match &answers[0] {
            Response::Err { code, message, .. } => (*code, message.as_str()),
            other => panic!("unexpected response: {other:?}"),
        };
        assert_eq!(code, ErrorCode::BadRequest);
        assert!(!message.contains("not a token"), "the rejected text leaked");
    }
}
