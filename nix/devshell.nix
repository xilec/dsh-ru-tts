# dsh-ru-tts development shell.
#
# Provides:
#   - Rust stable (rustc, cargo, rustfmt, clippy, rust-analyzer)
#   - Node.js 24 (npm) for the plugin half
#   - just, lefthook, git-cliff, cargo-deny
#   - ONNX Runtime: `ort` with the `load-dynamic` feature dlopens
#     libonnxruntime at run time (same setup as RuVox), so the service needs
#     ORT_DYLIB_PATH instead of a build-time link.
#
# Usage (canonical, via flake):
#   nix develop          — enter dev shell
#   nix develop -c cmd   — run a single command (use `bash -c "..."` for chains)

{
  pkgs ? import <nixpkgs> { },
}:

pkgs.mkShell {
  name = "dsh-ru-tts-dev";

  packages = with pkgs; [
    # Rust toolchain
    rustc
    cargo
    rustfmt
    clippy
    rust-analyzer

    # Node.js + npm (the plugin half ships a package-lock.json)
    nodejs_24

    # Task runner + pre-commit hooks
    just
    lefthook

    # Release tooling
    git-cliff

    # Dependency auditing (advisories, licenses, duplicates)
    cargo-deny

    # Engine runtime (dlopened by `ort`) and the build probes it needs
    onnxruntime
    openssl
    pkg-config

    # Browser for the GUI end-to-end suite (headless, driven over CDP)
    chromium

    # Opus/WebM encoder for streaming playback
    ffmpeg-headless

    # Formatting
    nixfmt

    # Release archives: `just dist` zips the plugin half, extracts the ONNX
    # Runtime archives and inspects both sidecar binaries.
    zip
    unzip
    file
  ];

  ORT_DYLIB_PATH = "${pkgs.onnxruntime}/lib/libonnxruntime.so";

  shellHook = ''
    ${pkgs.lefthook}/bin/lefthook install --force >/dev/null 2>&1 || true
    echo "dsh-ru-tts dev shell — node $(node --version), $(rustc --version)"
  '';
}
