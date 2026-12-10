//! Mono 16-bit RIFF/PCM encoding for the WAV wire frame.
//!
//! The WAV route is engine-agnostic: the rate comes from the engine summary
//! (44.1 kHz for TeraTTSv2, 24 kHz for GigaEdge), so the sidecar writes the
//! header itself instead of calling an engine-specific encoder.

use tts_engine::{Error, Result};

const PCM16_SCALE: f32 = i16::MAX as f32;
/// `RIFF` size, `fmt ` chunk and the `data` header.
const HEADER_LEN: usize = 44;
const BYTES_PER_SAMPLE: usize = 2;

/// Encode f32 samples as a complete mono 16-bit RIFF/WAVE file.
///
/// Samples are clamped to `[-1, 1]` and rounded, matching the PCM16 stream
/// route. Any positive rate is accepted; a rate of zero would produce a header
/// no player can interpret, so it is refused with a synthesis error.
pub fn encode_wav(samples: &[f32], sample_rate: u32) -> Result<Vec<u8>> {
    if sample_rate == 0 {
        return Err(Error::Synthesis("cannot encode a WAV at 0 Hz".to_string()));
    }
    let data_len = samples
        .len()
        .checked_mul(BYTES_PER_SAMPLE)
        .and_then(|len| u32::try_from(len).ok())
        .ok_or_else(|| Error::Synthesis("the synthesis is too long for a WAV frame".to_string()))?;
    let riff_size = u32::try_from(HEADER_LEN - 8)
        .ok()
        .and_then(|header| header.checked_add(data_len))
        .ok_or_else(|| Error::Synthesis("the synthesis is too long for a WAV frame".to_string()))?;
    let byte_rate = sample_rate
        .checked_mul(BYTES_PER_SAMPLE as u32)
        .ok_or_else(|| {
            Error::Synthesis("the sample rate is too high for a WAV frame".to_string())
        })?;

    let mut out = Vec::with_capacity(HEADER_LEN + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&(BYTES_PER_SAMPLE as u16).to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for sample in samples {
        let value = (sample.clamp(-1.0, 1.0) * PCM16_SCALE).round() as i16;
        out.extend_from_slice(&value.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn field(bytes: &[u8], start: usize, end: usize) -> u32 {
        match end - start {
            2 => u32::from(u16::from_le_bytes(
                bytes[start..end].try_into().expect("two header bytes"),
            )),
            4 => u32::from_le_bytes(bytes[start..end].try_into().expect("four header bytes")),
            _ => panic!("header fields are two or four bytes"),
        }
    }

    #[test]
    fn writes_a_24k_header_for_gigaedge() {
        let wav = encode_wav(&[0.0; 2400], 24_000).expect("valid rate");

        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(field(&wav, 16, 20), 16, "fmt chunk size");
        assert_eq!(field(&wav, 20, 22), 1, "PCM");
        assert_eq!(field(&wav, 22, 24), 1, "mono");
        assert_eq!(field(&wav, 24, 28), 24_000);
        assert_eq!(field(&wav, 28, 32), 48_000, "byte rate");
        assert_eq!(field(&wav, 32, 34), 2, "block align");
        assert_eq!(field(&wav, 34, 36), 16, "bits per sample");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(field(&wav, 40, 44), 4_800);
        assert_eq!(wav.len(), 44 + 4_800);
        assert_eq!(field(&wav, 4, 8), wav.len() as u32 - 8);
    }

    #[test]
    fn writes_a_44k_header_for_teratts() {
        let wav = encode_wav(&[0.5, -0.5], 44_100).expect("valid rate");

        assert_eq!(field(&wav, 24, 28), 44_100);
        assert_eq!(field(&wav, 28, 32), 88_200);
        assert_eq!(field(&wav, 40, 44), 4);
        assert_eq!(
            i16::from_le_bytes([wav[44], wav[45]]),
            (0.5 * f32::from(i16::MAX)).round() as i16
        );
        assert_eq!(
            i16::from_le_bytes([wav[46], wav[47]]),
            -((0.5 * f32::from(i16::MAX)).round() as i16),
        );
    }

    #[test]
    fn clamps_out_of_range_samples() {
        let wav = encode_wav(&[2.0, -2.0], 24_000).expect("valid rate");
        assert_eq!(i16::from_le_bytes([wav[44], wav[45]]), i16::MAX);
        assert_eq!(i16::from_le_bytes([wav[46], wav[47]]), -i16::MAX);
    }

    #[test]
    fn an_empty_synthesis_still_makes_a_valid_file() {
        let wav = encode_wav(&[], 24_000).expect("valid rate");
        assert_eq!(wav.len(), 44);
        assert_eq!(field(&wav, 40, 44), 0);
        assert_eq!(field(&wav, 4, 8), 36);
    }

    #[test]
    fn refuses_a_zero_rate() {
        assert!(matches!(
            encode_wav(&[0.0], 0),
            Err(Error::Synthesis(detail)) if detail.contains("0 Hz")
        ));
    }
}
