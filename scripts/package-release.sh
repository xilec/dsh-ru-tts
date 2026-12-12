#!/usr/bin/env bash
# package-release.sh — build the archives a release publishes, into dist/.
#
#   dsh-ru-tts-<ver>-plugin.tar.gz / .zip        platform-independent plugin half
#   dsh-ru-tts-service-<ver>-linux-x86_64.tar.gz sidecar + libonnxruntime.so
#
# The plugin archive is the nix package tree (`nix build .#dsh-ru-tts`) minus
# `bin/`: that link points into the nix store and the sidecar ships separately.
#
# The sidecar is built in Docker on Debian bullseye (glibc 2.31), so the
# binary asks the target host only for glibc >= 2.30 and libgcc_s. A nix-built
# binary would carry the nix store in its interpreter and would not run outside
# Nix. The archive also carries the official ONNX Runtime shared library the
# service dlopens through `ORT_DYLIB_PATH`, so a user points the plugin's
# `onnxRuntimePath` setting at the bundled file. `libssl-dev` in the build image
# serves the build-time TLS client only; nothing from OpenSSL is linked into the
# binary.
#
# The archives are named after the plugin release (`package.json`); the sidecar
# binary reports its own crate version through `describe` (`service_version`).
#
# Requirements: nix with flakes, docker with a reachable daemon, curl, zip, tar,
# objdump, sha256sum.
#
# Run from a clean checkout: the build mounts the working tree, so uncommitted
# files would make the archives unmatched by any commit. `ALLOW_DIRTY=1`
# overrides that for local experiments.
#
#   nix develop -c just dist
#
# Uploading is a separate, confirmed step: `gh release upload v<ver> dist/*`.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

VERSION=$(node -p "require('./package.json').version")
SERVICE_VERSION=$(sed -n 's/^version *= *"\(.*\)"/\1/p' service/Cargo.toml)
RUVOX_REV=$(sed -n 's/.*rev = "\([0-9a-f]\{7,\}\)".*/\1/p' service/Cargo.toml | head -1)
DIST="$ROOT/dist"
STAGE="$ROOT/tmp/dist/stage"

# One timestamp for every archive member keeps repeated runs byte-identical.
# `nix develop` exports SOURCE_DATE_EPOCH=315532800 (1980), which would stamp
# every file with it, so the commit time is the default and RELEASE_EPOCH is
# the explicit override.
RELEASE_EPOCH=${RELEASE_EPOCH:-$(git log -1 --format=%ct)}

# Hosts below this glibc cannot run the sidecar; the gate below enforces it.
GLIBC_FLOOR=2.30

ORT_VERSION=1.27.1
ORT_SHA256=25b1ef1fea1acd210d63f8f24dc870ad6e077795ce1f54876252c6d3803c15af
ORT_URL="https://github.com/microsoft/onnxruntime/releases/download/v$ORT_VERSION/onnxruntime-linux-x64-$ORT_VERSION.tgz"

# Bullseye keeps the glibc floor low; the toolchain inside is free to move,
# the crate lock is what the release is pinned to.
BUILD_IMAGE=${BUILD_IMAGE:-rust:1.98-bullseye}

step() { printf '\n==> %s\n' "$*"; }

require() {
  command -v "$1" >/dev/null 2>&1 || { echo "missing required tool: $1" >&2; exit 1; }
}

for tool in docker nix curl zip tar objdump sha256sum git install node sed; do
  require "$tool"
done

step "plugin $VERSION, sidecar $SERVICE_VERSION, epoch $RELEASE_EPOCH"

if [ -n "$(git status --porcelain)" ] && [ "${ALLOW_DIRTY:-0}" != "1" ]; then
  echo "the working tree has uncommitted changes; commit them or set ALLOW_DIRTY=1" >&2
  git status --short >&2
  exit 1
fi

SOURCE_COMMIT=$(git rev-parse HEAD)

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

for entry in package.json lib/node/index.js lib/client.js node_modules locale cordis.patch.yml LICENSE; do
  [ -e "$plugin_dir/$entry" ] || { echo "the plugin archive is missing $entry" >&2; exit 1; }
done
[ ! -e "$plugin_dir/bin" ] || { echo "the plugin archive still carries bin/" >&2; exit 1; }

# --------------------------------------------------------------------------
# Sidecar: built outside Nix so it runs on a plain glibc host.
# --------------------------------------------------------------------------
step "building the sidecar in $BUILD_IMAGE"
mkdir -p "$ROOT/tmp/dist"
docker run --rm \
  --platform linux/amd64 \
  -v "$ROOT:/src:ro" \
  -v "$ROOT/tmp/dist:/out" \
  -w /src \
  -e CARGO_TARGET_DIR=/tmp/target \
  "$BUILD_IMAGE" bash -c '
set -euo pipefail
apt-get update -qq
# `libssl-dev` compiles the build-time TLS client of the ONNX Runtime crate;
# it never reaches the sidecar binary.
apt-get install -y -qq --no-install-recommends pkg-config libssl-dev git ca-certificates >/dev/null
cargo build --release --locked --manifest-path service/Cargo.toml
cp /tmp/target/release/dsh-ru-tts-service /out/dsh-ru-tts-service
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
service_name="dsh-ru-tts-service-$VERSION-linux-x86_64"
service_dir="$STAGE/service/$service_name"
rm -rf "$STAGE/service"
mkdir -p "$service_dir/lib"
install -m 0755 "$ROOT/tmp/dist/dsh-ru-tts-service" "$service_dir/dsh-ru-tts-service"
cp -P "$ort_root/lib/libonnxruntime.so" \
      "$ort_root/lib/libonnxruntime.so.1" \
      "$ort_root/lib/libonnxruntime.so.$ORT_VERSION" \
      "$service_dir/lib/"
install -m 0644 "$ROOT/LICENSE" "$service_dir/LICENSE"
install -m 0644 "$ROOT/THIRD_PARTY_NOTICES.md" "$service_dir/THIRD_PARTY_NOTICES.md"
install -m 0644 "$ort_root/LICENSE" "$service_dir/ONNX-RUNTIME-LICENSE"
install -m 0644 "$ort_root/ThirdPartyNotices.txt" "$service_dir/ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt"
cat > "$service_dir/SOURCE.txt" <<EOF
dsh-ru-tts-service $SERVICE_VERSION, built for the dsh-ru-tts $VERSION release.

Source: https://github.com/xilec/dsh-ru-tts at commit $SOURCE_COMMIT
Engine crates: https://github.com/xilec/RuVox at revision $RUVOX_REV
ONNX Runtime: $ORT_VERSION, https://github.com/microsoft/onnxruntime (MIT)

The binary is licensed GPL-3.0-only; the full license text is in LICENSE.
EOF

step "verifying the sidecar binary"
file "$service_dir/dsh-ru-tts-service"
case $(file -b "$service_dir/dsh-ru-tts-service") in
  *x86-64*) ;;
  *) echo "the sidecar is not an x86_64 binary; the archive claims linux-x86_64" >&2; exit 1 ;;
esac

max_glibc=$(objdump -T "$service_dir/dsh-ru-tts-service" \
  | grep -o 'GLIBC_[0-9.]*' | sed 's/GLIBC_//' | sort -uV | tail -1 || true)
printf 'max GLIBC symbol: %s\n' "${max_glibc:-none}"
if [ -z "$max_glibc" ]; then
  echo "could not read the GLIBC symbol versions of the sidecar" >&2
  exit 1
fi
if [ "$(printf '%s\n%s\n' "$max_glibc" "$GLIBC_FLOOR" | sort -V | tail -1)" != "$GLIBC_FLOOR" ]; then
  echo "the sidecar needs GLIBC_$max_glibc, above the $GLIBC_FLOOR target" >&2
  exit 1
fi

for entry in LICENSE THIRD_PARTY_NOTICES.md SOURCE.txt ONNX-RUNTIME-LICENSE \
             ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt dsh-ru-tts-service \
             "lib/libonnxruntime.so.$ORT_VERSION"; do
  [ -e "$service_dir/$entry" ] || { echo "the sidecar archive is missing $entry" >&2; exit 1; }
done

# --------------------------------------------------------------------------
# Archives.
# --------------------------------------------------------------------------
step "writing archives"
mkdir -p "$DIST"
rm -f "$DIST"/dsh-ru-tts-*.tar.gz "$DIST"/dsh-ru-tts-*.zip

# The zip stores file mtimes, so the staged tree is pinned to the same epoch
# the tars get through `--mtime`.
find "$STAGE/plugin" "$STAGE/service" -exec touch -h -d "@$RELEASE_EPOCH" {} +

tar -czf "$DIST/dsh-ru-tts-$VERSION-plugin.tar.gz" \
  -C "$STAGE/plugin" --sort=name --mtime="@$RELEASE_EPOCH" \
  --owner=0 --group=0 --numeric-owner "dsh-ru-tts-$VERSION"
tar -czf "$DIST/$service_name.tar.gz" \
  -C "$STAGE/service" --sort=name --mtime="@$RELEASE_EPOCH" \
  --owner=0 --group=0 --numeric-owner "$service_name"

# Windows users have no tar, so the plugin half also ships as a zip.
(cd "$STAGE/plugin" && TZ=UTC zip -qr9 -X "$DIST/dsh-ru-tts-$VERSION-plugin.zip" "dsh-ru-tts-$VERSION")

step "done"
ls -la "$DIST"
