# Windows sidecar build image: the MSVC cross toolchain that `cargo-xwin` drives.
#
# `scripts/package-release.sh` builds this file and runs the result, so the
# compiler, linker and MSVC SDK stay together. The base image is pinned by
# digest; Debian's apt packages still float within the release, which is why the
# script records the versions it actually used in the archive's SOURCE.txt.
FROM rust:1.98-bookworm@sha256:93ce27a88655056a51dbdd8f5f2d7ddc071c7b0070fb288a37b5a285fc83971e

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates clang lld llvm \
    && rm -rf /var/lib/apt/lists/*

RUN rustup target add x86_64-pc-windows-msvc

# `cargo-xwin` fetches the Microsoft CRT and SDK at build time; the release
# script mounts its cache to keep rebuilds quick.
RUN cargo install cargo-xwin --locked --version 0.24.2
