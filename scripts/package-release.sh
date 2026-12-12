#!/usr/bin/env bash
# package-release.sh — build the archives a release publishes, into dist/.
#
#   dsh-ru-tts-<ver>-plugin.tar.gz / .zip        platform-independent plugin half
#   dsh-ru-tts-service-<ver>-linux-x86_64.tar.gz sidecar + libonnxruntime.so
#
# The plugin archive is the nix package tree (`nix build .#dsh-ru-tts`) minus
# `bin/`: that link points into the nix store and the sidecar ships separately.
#
# The sidecar is built in Docker on Debian bullseye (glibc 2.31) with OpenSSL
# linked statically, so the binary asks the target host only for glibc >= 2.30
# and libgcc_s. A nix-built binary would carry the nix store in its interpreter
# and would not run outside Nix. The archive also carries the official ONNX
# Runtime shared library the service dlopens through `ORT_DYLIB_PATH`, so a user
# points the plugin's `onnxRuntimePath` setting at the bundled file.
#
# Requirements: nix with flakes, docker with a reachable daemon, curl, zip, tar.
# Run from the repository root through the dev shell:
#
#   nix develop -c just dist
#
# Uploading is a separate, confirmed step: `gh release upload v<ver> dist/*`.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

VERSION=$(node -p "require('./package.json').version")
DIST="$ROOT/dist"
STAGE="$ROOT/tmp/dist/stage"
# One timestamp for every archive member keeps repeated runs byte-identical.
# `nix develop` exports SOURCE_DATE_EPOCH=315532800 (1980), which would stamp
# every file with it, so the commit time is the default and RELEASE_EPOCH is
# the explicit override.
RELEASE_EPOCH=${RELEASE_EPOCH:-$(git log -1 --format=%ct)}

ORT_VERSION=1.27.1
ORT_SHA256=25b1ef1fea1acd210d63f8f24dc870ad6e077795ce1f54876252c6d3803c15af
ORT_URL="https://github.com/microsoft/onnxruntime/releases/download/v$ORT_VERSION/onnxruntime-linux-x64-$ORT_VERSION.tgz"

# Bullseye keeps the glibc floor low; `rust:1.85` would also build, but the
# toolchain is not what the release is pinned to — the crate lock is.
BUILD_IMAGE=${BUILD_IMAGE:-rust:1.98-bullseye}

step() { printf '\n==> %s\n' "$*"; }

require() {
  command -v "$1" >/dev/null 2>&1 || { echo "missing required tool: $1" >&2; exit 1; }
}

require docker
require nix
require zip
require tar
require curl
require node

step "version $VERSION, epoch $RELEASE_EPOCH"

# --------------------------------------------------------------------------
# Plugin half: exactly what the nix package installs, without the store link.
# --------------------------------------------------------------------------
step "building the plugin package"
plugin_out=$(nix build .#dsh-ru-tts --no-link --print-out-paths | tail -1)
plugin_dir="$STAGE/plugin/dsh-ru-tts-$VERSION"

rm -rf "$STAGE/plugin"
mkdir -p "$plugin_dir"
cp -a "$plugin_out/." "$plugin_dir/"
chmod -R u+w "$plugin_dir"
rm -rf "$plugin_dir/bin"

# --------------------------------------------------------------------------
# Sidecar: built outside Nix so it runs on a plain glibc host.
# --------------------------------------------------------------------------
step "building the sidecar in $BUILD_IMAGE"
mkdir -p "$ROOT/tmp/dist"
docker run --rm \
  -v "$ROOT:/src:ro" \
  -v "$ROOT/tmp/dist:/out" \
  -w /src \
  -e OPENSSL_STATIC=1 \
  -e CARGO_TARGET_DIR=/tmp/target \
  "$BUILD_IMAGE" bash -c '
set -euo pipefail
apt-get update -qq
apt-get install -y -qq --no-install-recommends pkg-config libssl-dev git ca-certificates >/dev/null
cargo build --release --locked --manifest-path service/Cargo.toml
cp /tmp/target/release/dsh-ru-tts-service /out/dsh-ru-tts-service
# The binary links OpenSSL statically; ship its license with the archive.
cp /usr/share/doc/libssl-dev/copyright /out/openssl-copyright
'

step "fetching ONNX Runtime $ORT_VERSION"
mkdir -p "$ROOT/tmp/ort"
ort_tgz="$ROOT/tmp/ort/onnxruntime-linux-x64-$ORT_VERSION.tgz"
if [ ! -f "$ort_tgz" ]; then
  curl -fL --retry 3 -o "$ort_tgz" "$ORT_URL"
fi
echo "$ORT_SHA256  $ort_tgz" | sha256sum -c -
rm -rf "$ROOT/tmp/ort/onnxruntime-linux-x64-$ORT_VERSION"
tar -xzf "$ort_tgz" -C "$ROOT/tmp/ort"
ort_root="$ROOT/tmp/ort/onnxruntime-linux-x64-$ORT_VERSION"

step "assembling the sidecar archive tree"
service_dir="$STAGE/service/dsh-ru-tts-service-$VERSION-linux-x86_64"
rm -rf "$STAGE/service"
mkdir -p "$service_dir/lib"
install -m 0755 "$ROOT/tmp/dist/dsh-ru-tts-service" "$service_dir/dsh-ru-tts-service"
cp -P "$ort_root/lib/libonnxruntime.so" \
      "$ort_root/lib/libonnxruntime.so.1" \
      "$ort_root/lib/libonnxruntime.so.$ORT_VERSION" \
      "$service_dir/lib/"
install -m 0644 "$ort_root/LICENSE" "$service_dir/ONNX-RUNTIME-LICENSE"
install -m 0644 "$ort_root/ThirdPartyNotices.txt" "$service_dir/ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt"
install -m 0644 "$ROOT/THIRD_PARTY_NOTICES.md" "$service_dir/THIRD_PARTY_NOTICES.md"
install -m 0644 "$ROOT/tmp/dist/openssl-copyright" "$service_dir/OPENSSL-LICENSE.txt"

step "verifying the sidecar binary"
file "$service_dir/dsh-ru-tts-service"
# A glibc floor above 2.30 means the archive only runs on newer hosts than the
# documented ones; fail instead of shipping it silently.
max_glibc=$(objdump -T "$service_dir/dsh-ru-tts-service" \
  | grep -o 'GLIBC_[0-9.]*' | sed 's/GLIBC_//' | sort -uV | tail -1)
printf 'max GLIBC symbol: %s\n' "$max_glibc"
if [ "$(printf '%s\n2.30\n' "$max_glibc" | sort -V | tail -1)" != "2.30" ]; then
  echo "the sidecar needs GLIBC_$max_glibc, above the 2.30 target" >&2
  exit 1
fi

# --------------------------------------------------------------------------
# Archives.
# --------------------------------------------------------------------------
step "writing archives"
mkdir -p "$DIST"
rm -f "$DIST"/dsh-ru-tts-*.tar.gz "$DIST"/dsh-ru-tts-*.zip

tar -czf "$DIST/dsh-ru-tts-$VERSION-plugin.tar.gz" \
  -C "$STAGE/plugin" --sort=name --mtime="@$RELEASE_EPOCH" \
  --owner=0 --group=0 --numeric-owner "dsh-ru-tts-$VERSION"
tar -czf "$DIST/dsh-ru-tts-service-$VERSION-linux-x86_64.tar.gz" \
  -C "$STAGE/service" --sort=name --mtime="@$RELEASE_EPOCH" \
  --owner=0 --group=0 --numeric-owner "dsh-ru-tts-service-$VERSION-linux-x86_64"

# Windows users have no tar, so the plugin half also ships as a zip.
(cd "$STAGE/plugin" && zip -qr9 -X "$DIST/dsh-ru-tts-$VERSION-plugin.zip" "dsh-ru-tts-$VERSION")

step "done"
ls -la "$DIST"
