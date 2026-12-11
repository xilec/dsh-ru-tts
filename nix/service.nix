# dsh-ru-tts-service — the Rust sidecar that hosts GigaEdge or TeraTTSv2.
#
# The engine crates (`tts-engine`, `gigaedge`, `teratts`, `tts-contract`,
# `tts-normalize`) are workspace members of RuVox, consumed as git dependencies
# pinned by revision; the hashes
# in `cargoLock.outputHashes` pin the fetched RuVox tree. `ort` is built with
# `load-dynamic`, so nothing links against ONNX Runtime at build time: the
# wrapper points `ORT_DYLIB_PATH` at the nixpkgs build, and a user can override
# it to run against another runtime.
#
# The model bundle is data, not a build input: pass it with `--bundle` or point
# `DSH_RU_TTS_BUNDLE` / the plugin settings at a locally installed RuVox bundle.
{
  lib,
  rustPlatform,
  ffmpeg-headless,
  onnxruntime,
  openssl,
  pkg-config,
  makeWrapper,
}:

rustPlatform.buildRustPackage {
  pname = "dsh-ru-tts-service";
  version = (lib.importTOML ../service/Cargo.toml).package.version;
  src = ../service;

  cargoLock = {
    lockFile = ../service/Cargo.lock;
    outputHashes = {
      "gigaedge-0.1.0" = "sha256-H+5cjPUZ38/E+VxxBDgbTbuT3qvm8iwCLSBd4yiP0dU=";
      "teratts-0.1.0" = "sha256-H+5cjPUZ38/E+VxxBDgbTbuT3qvm8iwCLSBd4yiP0dU=";
      "tts-contract-0.1.0" = "sha256-H+5cjPUZ38/E+VxxBDgbTbuT3qvm8iwCLSBd4yiP0dU=";
      "tts-engine-0.1.0" = "sha256-H+5cjPUZ38/E+VxxBDgbTbuT3qvm8iwCLSBd4yiP0dU=";
      "tts-normalize-0.1.0" = "sha256-H+5cjPUZ38/E+VxxBDgbTbuT3qvm8iwCLSBd4yiP0dU=";
    };
  };

  nativeBuildInputs = [
    pkg-config
    makeWrapper
  ];
  buildInputs = [ openssl ];

  postFixup = ''
    wrapProgram $out/bin/dsh-ru-tts-service \
      --set-default ORT_DYLIB_PATH "${onnxruntime}/lib/libonnxruntime.so" \
      --prefix PATH : "${ffmpeg-headless}/bin"
  '';

  meta = {
    description = "Local GigaEdge / TeraTTSv2 speech sidecar for the dsh-ru-tts plugin";
    homepage = "https://github.com/xilec/RuVox";
    license = lib.licenses.gpl3Only;
    mainProgram = "dsh-ru-tts-service";
    platforms = lib.platforms.linux;
  };
}
