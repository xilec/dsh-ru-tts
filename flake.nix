{
  description = "dsh-ru-tts — local Russian TTS plugin for DeepSeek Harness, powered by the GigaEdge and TeraTTSv2 engines from RuVox";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
    }:
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = import nixpkgs { inherit system; };
      in
      {
        # `nix develop` — rust + node + the ONNX Runtime the engine dlopens.
        devShells.default = import ./nix/devshell.nix { inherit pkgs; };

        formatter = pkgs.nixfmt;

        # The plugin half (Host + browser bundle) and the Rust sidecar. The
        # plugin package is what `dsh plugin add <path>` installs into a
        # profile; the service binary is its only runtime executable.
        packages =
          let
            service = pkgs.callPackage ./nix/service.nix { };
            plugin = pkgs.callPackage ./nix/plugin.nix { inherit service; };
          in
          {
            dsh-ru-tts = plugin;
            dsh-ru-tts-service = service;
            default = plugin;
          };

        checks = {
          inherit (self.packages.${system}) dsh-ru-tts dsh-ru-tts-service;
        };
      }
    );
}
