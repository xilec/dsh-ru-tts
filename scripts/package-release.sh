#!/usr/bin/env bash
# package-release.sh — build the archives a release publishes, into dist/.
#
#   dsh-ru-tts-<ver>-plugin.tar.gz / .zip           platform-independent plugin half
#   dsh-ru-tts-service-<ver>-linux-x86_64.tar.gz   GNU/Linux sidecar + libonnxruntime.so
#   dsh-ru-tts-service-<ver>-windows-x86_64.zip    Windows sidecar + onnxruntime.dll
#
# The plugin archive is the nix package tree (`nix build .#dsh-ru-tts`) minus
# `bin/`: that link points into the nix store and the sidecar ships separately.
#
# The GNU/Linux sidecar is built in Docker on Debian bullseye (glibc 2.31), so
# the binary asks the target host only for glibc >= 2.30 and libgcc_s. A
# nix-built binary would carry the nix store in its interpreter and would not
# run outside Nix.
#
# The Windows sidecar is cross-compiled in the toolchain image built from
# `scripts/win-build.Dockerfile` (Debian, `cargo-xwin`, which fetches the
# Microsoft CRT and SDK, `+crt-static`), so the exe links the C runtime
# statically and imports only Windows system DLLs — no MinGW runtime, no VC++
# redistributable for the exe itself. It is linked with `/Brepro` and without
# a CodeView record (`/DEBUG:NONE`), so the PE carries neither a timestamp nor
# a PDB GUID: two runs of the same commit and toolchain image stay identical. The
# bundled ONNX Runtime DLL still needs the Microsoft Visual C++ 2015-2022 x64
# redistributable, as every ORT build does.
#
# Both sidecar archives carry the official ONNX Runtime shared library the
# service dlopens through `ORT_DYLIB_PATH`, so a user points the plugin's
# `onnxRuntimePath` setting at the bundled file.
#
# The archives are named after the plugin release (`package.json`); the sidecar
# binary reports its own crate version through `describe` (`service_version`).
#
# Requirements: nix with flakes, docker with a reachable daemon, curl, zip,
# unzip, tar, file, objdump, sha256sum.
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

# Hosts below this glibc cannot run the GNU/Linux sidecar; the gate enforces it.
GLIBC_FLOOR=2.30

ORT_VERSION=1.27.1
ORT_SHA256=25b1ef1fea1acd210d63f8f24dc870ad6e077795ce1f54876252c6d3803c15af
ORT_URL="https://github.com/microsoft/onnxruntime/releases/download/v$ORT_VERSION/onnxruntime-linux-x64-$ORT_VERSION.tgz"
ORT_WIN_SHA256=2e00414a63fdef0914cd5a5ede6c707844878e0c08e1b6693842f0451b2df2a1
ORT_WIN_URL="https://github.com/microsoft/onnxruntime/releases/download/v$ORT_VERSION/onnxruntime-win-x64-$ORT_VERSION.zip"

# The Linux base image is pinned by digest so a rebuild months later does not
# silently pick a newer glibc. The Windows toolchain image is built from
# `scripts/win-build.Dockerfile`, itself pinned to the same kind of digest.
BUILD_IMAGE=${BUILD_IMAGE:-rust@sha256:4730e387a220a08a365c77da3096544dde214f9d796c16284d4be45438cad4a9}
WIN_DOCKERFILE="$ROOT/scripts/win-build.Dockerfile"
WIN_BUILD_TAG=${WIN_BUILD_TAG:-dsh-ru-tts-win-build:local}
WIN_TARGET=x86_64-pc-windows-msvc
# `cargo-xwin` reads an `XWIN_VERSION` environment variable for its own
# `--xwin-version` flag, so the toolchain version lives only in the Dockerfile
# and the script records it from `cargo xwin --version` in SOURCE.txt.

step() { printf '\n==> %s\n' "$*"; }

require() {
  command -v "$1" >/dev/null 2>&1 || { echo "missing required tool: $1" >&2; exit 1; }
}

for tool in docker nix curl zip unzip tar file objdump sha256sum git install node sed; do
  require "$tool"
done

[ -n "$SERVICE_VERSION" ] || { echo "cannot read the crate version from service/Cargo.toml" >&2; exit 1; }
[ -n "$RUVOX_REV" ] || { echo "cannot read the RuVox revision from service/Cargo.toml" >&2; exit 1; }

step "plugin $VERSION, sidecar $SERVICE_VERSION, epoch $RELEASE_EPOCH"

DIRTY=0
if [ -n "$(git status --porcelain)" ]; then
  if [ "${ALLOW_DIRTY:-0}" != "1" ]; then
    echo "the working tree has uncommitted changes; commit them or set ALLOW_DIRTY=1" >&2
    git status --short >&2
    exit 1
  fi
  DIRTY=1
fi

SOURCE_COMMIT=$(git rev-parse HEAD)

# Provenance for a sidecar archive: the GPL requires the license text and the
# source revision to travel with the binary.
write_source() {
  local dir=$1 target=$2
  {
    cat <<EOF
dsh-ru-tts-service $SERVICE_VERSION, built for the dsh-ru-tts $VERSION release.

Target: $target
Source: https://github.com/xilec/dsh-ru-tts at commit $SOURCE_COMMIT
Engine crates: https://github.com/xilec/RuVox at revision $RUVOX_REV
ONNX Runtime: $ORT_VERSION, https://github.com/microsoft/onnxruntime (MIT)
EOF
    if [ -n "${3:-}" ]; then
      printf 'Toolchain: %s\n' "$3"
    fi
    printf '\nThe binary is licensed GPL-3.0-only; the full license text is in LICENSE.\n'
  } > "$dir/SOURCE.txt"
  if [ "$DIRTY" = "1" ]; then
    echo "Built from a dirty working tree; the commit above does not reproduce it." >> "$dir/SOURCE.txt"
  fi
}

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
# GNU/Linux sidecar: built outside Nix so it runs on a plain glibc host.
# --------------------------------------------------------------------------
step "building the GNU/Linux sidecar in $BUILD_IMAGE"
mkdir -p "$ROOT/tmp/dist"
rm -f "$ROOT/tmp/dist/dsh-ru-tts-service"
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
rustc --version > /out/toolchain-linux.txt
'

[ -s "$ROOT/tmp/dist/toolchain-linux.txt" ] || { echo "the GNU/Linux build did not report its toolchain" >&2; exit 1; }


step "fetching ONNX Runtime $ORT_VERSION (Linux)"
mkdir -p "$ROOT/tmp/ort"
ort_tgz="$ROOT/tmp/ort/onnxruntime-linux-x64-$ORT_VERSION.tgz"
if [ ! -f "$ort_tgz" ]; then
  curl -fL --retry 3 -o "$ort_tgz" "$ORT_URL"
fi
echo "$ORT_SHA256  $ort_tgz" | sha256sum -c -
rm -rf "$ROOT/tmp/ort/onnxruntime-linux-x64-$ORT_VERSION"
tar -xzf "$ort_tgz" -C "$ROOT/tmp/ort"
ort_root="$ROOT/tmp/ort/onnxruntime-linux-x64-$ORT_VERSION"

step "assembling the GNU/Linux archive tree"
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
write_source "$service_dir" "linux-x86_64 (glibc $GLIBC_FLOOR or newer)" \
  "$(cat "$ROOT/tmp/dist/toolchain-linux.txt")"

step "verifying the GNU/Linux sidecar"
file "$service_dir/dsh-ru-tts-service"
case $(file -b "$service_dir/dsh-ru-tts-service") in
  *x86-64*) ;;
  *) echo "the sidecar is not an x86_64 binary; the archive claims linux-x86_64" >&2; exit 1 ;;
esac

glibc_needed() {
  local binary=$1 label=$2 needed
  needed=$(objdump -T "$binary" | grep -o 'GLIBC_[0-9.]*' | sed 's/GLIBC_//' | sort -uV | tail -1 || true)
  [ -n "$needed" ] || { echo "could not read the GLIBC symbol versions of $label" >&2; exit 1; }
  printf '%s: max GLIBC_%s\n' "$label" "$needed" >&2
  printf '%s\n' "$needed"
}
max_glibc=$(glibc_needed "$service_dir/dsh-ru-tts-service" sidecar)
ort_glibc=$(glibc_needed "$service_dir/lib/libonnxruntime.so.$ORT_VERSION" onnxruntime)
max_glibc=$(printf '%s\n%s\n' "$max_glibc" "$ort_glibc" | sort -uV | tail -1)
printf 'archive needs GLIBC_%s\n' "$max_glibc"
if [ "$(printf '%s\n%s\n' "$max_glibc" "$GLIBC_FLOOR" | sort -V | tail -1)" != "$GLIBC_FLOOR" ]; then
  echo "the sidecar archive needs GLIBC_$max_glibc, above the $GLIBC_FLOOR target" >&2
  exit 1
fi

for entry in LICENSE THIRD_PARTY_NOTICES.md SOURCE.txt ONNX-RUNTIME-LICENSE \
             ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt dsh-ru-tts-service \
             "lib/libonnxruntime.so.$ORT_VERSION"; do
  [ -e "$service_dir/$entry" ] || { echo "the sidecar archive is missing $entry" >&2; exit 1; }
done

# --------------------------------------------------------------------------
# Windows sidecar: cross-compiled with the MSVC toolchain and a static CRT.
# --------------------------------------------------------------------------
step "building the Windows toolchain image"
docker build -q --platform linux/amd64 -t "$WIN_BUILD_TAG" -f "$WIN_DOCKERFILE" "$ROOT/scripts" >/dev/null
win_image_id=$(docker image inspect --format '{{.Id}}' "$WIN_BUILD_TAG")
[ -n "$win_image_id" ] || { echo "could not read the Windows toolchain image id" >&2; exit 1; }
printf '%s\n' "$win_image_id" > "$ROOT/tmp/dist/image-id.txt"

rm -f "$ROOT/tmp/dist/dsh-ru-tts-service.exe" "$ROOT/tmp/dist/toolchain.txt"
step "building the Windows sidecar"
docker run --rm \
  -v "$ROOT:/src:ro" \
  -v "$ROOT/tmp/dist:/out" \
  -v "$ROOT/tmp/xwin-cache:/root/.xwin-cache" \
  --platform linux/amd64 \
  -w /src \
  -e CARGO_TARGET_DIR=/tmp/target \
  -e WIN_TARGET="$WIN_TARGET" \
  "$WIN_BUILD_TAG" bash -c '
set -euo pipefail
# `+crt-static` links the MSVC C runtime into the exe, so the binary needs no
# VC++ redistributable; `cargo xwin` supplies the Microsoft CRT and SDK.
# `/Brepro` turns the PE timestamp into a content hash, so two runs of the
# same commit produce the same exe.
RUSTFLAGS="-C target-feature=+crt-static -C link-arg=/Brepro -C link-arg=/DEBUG:NONE" \
  cargo xwin build --release --locked --target "$WIN_TARGET" --manifest-path service/Cargo.toml
cp "/tmp/target/$WIN_TARGET/release/dsh-ru-tts-service.exe" /out/dsh-ru-tts-service.exe
{ rustc --version; cargo xwin --version; lld-link --version | sed -n 1p; clang --version | sed -n 1p; } > /out/toolchain.txt
echo image "$(cat /out/image-id.txt)" >> /out/toolchain.txt
'
grep -qxF "image $win_image_id" "$ROOT/tmp/dist/toolchain.txt" \
  || { echo "the Windows toolchain capture lost the image id" >&2; exit 1; }
win_toolchain=$(tr '\n' '|' < "$ROOT/tmp/dist/toolchain.txt" | sed 's/|$//; s/|/; /g')
[ -n "$win_toolchain" ] || { echo "the Windows build did not report its toolchain" >&2; exit 1; }

step "fetching ONNX Runtime $ORT_VERSION (Windows)"
mkdir -p "$ROOT/tmp/ort-win"
ort_zip="$ROOT/tmp/ort-win/onnxruntime-win-x64-$ORT_VERSION.zip"
if [ ! -f "$ort_zip" ]; then
  curl -fL --retry 3 -o "$ort_zip" "$ORT_WIN_URL"
fi
echo "$ORT_WIN_SHA256  $ort_zip" | sha256sum -c -
rm -rf "$ROOT/tmp/ort-win/onnxruntime-win-x64-$ORT_VERSION"
unzip -qo "$ort_zip" -d "$ROOT/tmp/ort-win"
ort_win_root="$ROOT/tmp/ort-win/onnxruntime-win-x64-$ORT_VERSION"

step "assembling the Windows archive tree"
win_name="dsh-ru-tts-service-$VERSION-windows-x86_64"
win_dir="$STAGE/service-win/$win_name"
rm -rf "$STAGE/service-win"
mkdir -p "$win_dir"
install -m 0755 "$ROOT/tmp/dist/dsh-ru-tts-service.exe" "$win_dir/dsh-ru-tts-service.exe"
install -m 0644 "$ort_win_root/lib/onnxruntime.dll" "$win_dir/onnxruntime.dll"
install -m 0644 "$ROOT/LICENSE" "$win_dir/LICENSE"
install -m 0644 "$ROOT/THIRD_PARTY_NOTICES.md" "$win_dir/THIRD_PARTY_NOTICES.md"
install -m 0644 "$ort_win_root/LICENSE" "$win_dir/ONNX-RUNTIME-LICENSE"
install -m 0644 "$ort_win_root/ThirdPartyNotices.txt" "$win_dir/ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt"
write_source "$win_dir" "windows-x86_64 (MSVC, C runtime linked statically)" "$win_toolchain"

step "verifying the Windows sidecar"
file "$win_dir/dsh-ru-tts-service.exe"
case $(file -b "$win_dir/dsh-ru-tts-service.exe") in
  *PE32+*x86-64*) ;;
  *) echo "the Windows sidecar is not an x86-64 PE32+ executable" >&2; exit 1 ;;
esac
win_pe=$(objdump -p "$win_dir/dsh-ru-tts-service.exe") \
  || { echo "could not read the PE headers of the Windows sidecar" >&2; exit 1; }
win_imports=$(printf '%s\n' "$win_pe" | sed -n 's/^[[:space:]]*DLL Name: //p' | LC_ALL=C sort -u)
printf 'imports: %s\n' "$(printf '%s' "$win_imports" | tr '\n' ' ')"
printf '%s\n' "$win_imports" | grep -qix 'KERNEL32.dll' \
  || { echo "the Windows sidecar does not import KERNEL32.dll" >&2; exit 1; }
# A MinGW build would drag its runtime along; the archive promises a plain
# Windows binary.
if printf '%s\n' "$win_imports" | grep -Eqi '^(libgcc|libstdc\+\+|libwinpthread)'; then
  echo "the Windows sidecar links a MinGW runtime:" >&2
  printf '%s\n' "$win_imports" | grep -Ei '^(libgcc|libstdc\+\+|libwinpthread)' >&2
  exit 1
fi
# `+crt-static` is what lets the README promise the exe needs no VC++
# redistributable; the bundled ONNX Runtime DLL does, the exe itself must not.
if printf '%s\n' "$win_imports" | grep -Eqi '^(api-ms-win-crt-|vcruntime|msvcp|ucrtbase)'; then
  echo "the Windows sidecar imports the VC++ runtime; the archive promises a static CRT:" >&2
  printf '%s\n' "$win_imports" | grep -Ei '^(api-ms-win-crt-|vcruntime|msvcp|ucrtbase)' >&2
  exit 1
fi
# A CodeView record would carry the PDB GUID, which lld does not make
# deterministic here; `/DEBUG:NONE` keeps the exe reproducible.
if printf '%s\n' "$win_pe" | grep -F 'CodeView' >/dev/null; then
  echo "the Windows sidecar carries a CodeView record; the PE would not reproduce" >&2
  exit 1
fi

for entry in LICENSE THIRD_PARTY_NOTICES.md SOURCE.txt ONNX-RUNTIME-LICENSE \
             ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt dsh-ru-tts-service.exe onnxruntime.dll; do
  [ -e "$win_dir/$entry" ] || { echo "the Windows archive is missing $entry" >&2; exit 1; }
done

# --------------------------------------------------------------------------
# Archives.
# --------------------------------------------------------------------------
step "writing archives"
mkdir -p "$DIST"
rm -f "$DIST"/dsh-ru-tts-*.tar.gz "$DIST"/dsh-ru-tts-*.zip

# The zip stores file mtimes, so the staged tree is pinned to the same epoch
# the tars get through `--mtime`. Neither sidecar embeds a build time of its
# own: the GNU/Linux one is a plain ELF rebuild, and the Windows exe is linked
# with `/Brepro` (this also holds only for a given toolchain image — the
# Windows image installs clang/lld from Debian, whose versions float).
find "$STAGE/plugin" "$STAGE/service" "$STAGE/service-win" -exec touch -h -d "@$RELEASE_EPOCH" {} +

tar -czf "$DIST/dsh-ru-tts-$VERSION-plugin.tar.gz" \
  -C "$STAGE/plugin" --sort=name --mtime="@$RELEASE_EPOCH" \
  --owner=0 --group=0 --numeric-owner "dsh-ru-tts-$VERSION"
tar -czf "$DIST/$service_name.tar.gz" \
  -C "$STAGE/service" --sort=name --mtime="@$RELEASE_EPOCH" \
  --owner=0 --group=0 --numeric-owner "$service_name"

# Windows users have no tar, so both Windows-facing archives are zips. A sorted
# name list keeps the entry order independent of the filesystem readdir order,
# so repeated runs produce the same archive.
(cd "$STAGE/plugin" && find "dsh-ru-tts-$VERSION" | LC_ALL=C sort \
  | TZ=UTC zip -qr9 -X -@ "$DIST/dsh-ru-tts-$VERSION-plugin.zip")
(cd "$STAGE/service-win" && find "$win_name" | LC_ALL=C sort \
  | TZ=UTC zip -qr9 -X -@ "$DIST/$win_name.zip")

step "done"
ls -la "$DIST"
