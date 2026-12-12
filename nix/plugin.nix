# dsh-ru-tts — the plugin half as an installable package.
#
# The committed `lib/` is a build product, but a package built from a source
# checkout must never trust it: this derivation rebuilds both halves from
# `src/` and ships exactly the files the `files` field of package.json lists.
# The result is what `dsh plugin add <path>` installs into a profile.
{
  lib,
  buildNpmPackage,
  nodejs_24,
  service,
}:

buildNpmPackage {
  pname = "dsh-ru-tts";
  version = (lib.importJSON ../package.json).version;
  src = ../.;

  nodejs = nodejs_24;
  # 2026-12-12: npm node_modules carries the package version, so the hash
  # changes with every release bump; refresh it with `nix build .#dsh-ru-tts`
  # and copy the `got:` hash from the mismatch error.
  npmDepsHash = "sha256-/VCPrmyYjHnFPc7FtFA6riOvI0h0g74SScKCC7EhylE=";

  # `tsc` writes lib/node and `tsdown` bundles the browser half to lib/client.js;
  # a published package always matches the sources it was built from.
  buildPhase = ''
    runHook preBuild
    npm run build
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out
    # An installed package has no workspace `service/target`. Ship the
    # sidecar at the path `resolveServicePath` checks, so the plugin still
    # speaks when a profile patch does not carry an explicit servicePath.
    mkdir -p $out/bin
    ln -s ${service}/bin/dsh-ru-tts-service $out/bin/dsh-ru-tts-service
    # The package must resolve its one runtime dependency without a profile
    # install step: `dsh plugin add <path>` links this directory, and Node then
    # looks for `node_modules` inside it.
    # `npm prune` leaves the dev tree in place when the cache is read-only, so
    # reinstall the production closure from the lockfile instead.
    rm -rf node_modules
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund --offline
    cp -r \
      lib \
      node_modules \
      locale \
      package.json \
      cordis.patch.yml \
      icon.svg \
      README.md \
      CHANGELOG.md \
      LICENSE \
      THIRD_PARTY_NOTICES.md \
      $out/
    runHook postInstall
  '';

  doCheck = false;

  meta = {
    description = "Local GigaEdge / TeraTTSv2 read-aloud plugin for DeepSeek Harness";
    homepage = "https://github.com/xilec/RuVox";
    license = lib.licenses.gpl3Only;
    platforms = lib.platforms.linux;
  };
}
