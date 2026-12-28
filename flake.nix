{
  description = "Fireblood — Pure Blood v0.0.25 low-RAM browser runtime, allocator & daemon (Linux x86_64)";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        packages = with pkgs; [
          clang
          lld
          llvm
          git
          python3
          binutils
          coreutils
          procps
        ];

        shellHook = ''
          if [ -x "$HOME/.blood/toolchains/v0.0.25/blood" ]; then
            export BLOOD="$HOME/.blood/toolchains/v0.0.25/blood"
            export PATH="$HOME/.blood/toolchains/v0.0.25:$PATH"
          fi
        '';
      };
    };
}
