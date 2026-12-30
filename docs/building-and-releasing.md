# Building & Releasing

Octopus builds through a **Pure-Blood `v0.0.26`** pipeline (`tools/`, `fireblood-tool`) with zero Python build scripts, zero shell wrappers, and zero `.c`/`.h` helper files.

> *Formerly Fireblood — internal CLI, package, extension ID, and profile paths remain `fireblood*` for backwards compatibility.*

## Toolchain

Pin Blood `v0.0.26`:

```sh
export BLOOD="$HOME/.blood/toolchains/v0.0.26/blood"
export PATH="$HOME/.blood/toolchains/v0.0.26:$PATH"
blood --version
```

Required host tools:
- **Linux `x86_64`:** `blood` (`v0.0.26`), `clang`, `lld`, `llvm` (`llvm-link`, `opt`), `binutils` (`strip`, `nm`), and `patchelf` (for portable release tarballs).
- **Windows `x64`:** MSVC Build Tools (`x64`), LLVM/Clang 18+, `blood.exe` (`v0.0.26`), `7z`, ImageMagick (`magick`), and Inno Setup 6 (`ISCC.exe`) for compiling the `.exe` installer.

## Linux Build

Bootstrap `fireblood-tool`, then build all workspace artifacts:

```sh
blood build fireblood_tools.main --release --opt 3 -o target/fireblood-tool
./target/fireblood-tool build all --root .
```

Build targets supported by `fireblood-tool build <mode>`:
- `all`: builds `libbloodalloc.so`, embeds assets into `daemon/assets_blob.ll`, builds `fireblood` (copied to `fireblood-d`), `fireblood-mcp`, and `fireblood-torture`.
- `alloc`: runs the IR pipeline (`--emit ir` -> `rewrite-alloc-ir` -> `llvm-link` with `alloc/abi_rt.ll` -> `opt -passes=default<O3> -mcpu=x86-64-v3` -> `clang -shared` -> `strip --strip-unneeded`) and verifies zero forbidden dynamic imports via `nm -D -u`.
- `daemon` / `fireblood`: runs `gen-assets` and compiles `target/fireblood` and `target/fireblood-d`.
- `mcp`: compiles `target/fireblood-mcp`.
- `torture`: compiles `target/fireblood-torture`.
- `tools`: rebuilds `target/fireblood-tool`.

`llvm-link` and `opt` are looked up by plain name first, then with clang's major version as a suffix (`llvm-link-19`, `opt-19`), as packaged on Debian and Ubuntu. Set `LLVM_LINK` and `OPT` to use specific binaries.

### Linux Browser Runtime

`build all` builds the launcher, allocator, and tools, not the browser. Without a runtime, `./target/fireblood` exits with `failed to exec fireblood-browser`. Provide one of:

- **Prebuilt GARGO runtime:** `gargo-<ver>-linux-x86_64.tar.xz` (legacy `gargoyle-<ver>-linux-x86_64.tar.xz` fallback) from [GitHub Releases](https://github.com/cinderflaer/octopus/releases). The `0.1.15` build needs glibc `2.44` or newer, so it does not start on Ubuntu 24.04 (glibc `2.39`).
- **Official Firefox build from Mozilla:** works on older distributions, but lacks the runtime patches (branding, smart cache, and DNS modules).

```sh
mkdir -p ~/.local/opt/fireblood-runtime
curl -fL "https://download.mozilla.org/?product=firefox-latest-ssl&os=linux64&lang=en-US" \
  | tar -xJ -C ~/.local/opt/fireblood-runtime --strip-components=1
FIREBLOOD_BROWSER_BIN="$HOME/.local/opt/fireblood-runtime/firefox" ./target/fireblood
```

### Verification Gates

```sh
blood check
blood lint --json
blood test --release
./target/fireblood-tool smoke --root .
```

## Windows Build

From the repository root in PowerShell (with MSVC `x64` env active):

```powershell
# Build Pure-Blood Windows binaries
Push-Location win;   blood check; blood lint --json; blood test --release; blood build --release --opt 3 -o ..\dist\win\fireblood.exe; Pop-Location
Push-Location tools; blood check; blood lint --json; blood test --release; blood build --release --opt 3 -o ..\dist\fireblood-tool.exe; Pop-Location
Push-Location mcp;   blood check; blood lint --json; blood test --release; blood build --release --opt 3 -o ..\dist\win\fireblood-mcp.exe; Pop-Location

# Download, verify SHA-256, brand, and repack Windows Gecko runtime (ZIP_STORED omni.ja)
.\dist\fireblood-tool.exe patch-runtime --out dist\win --cache .\target\win-cache --root .
```

`patch-runtime` pins upstream runtime `6.7.5` (`UPSTREAM_SHA256 = ae7806e7a61b668bb0ec7af13714179b794195626794852d0dfbfb5c8421643d`), removes dead updater executables (`updater.exe`, `maintenanceservice_installer.exe`, `default-browser-agent.exe`), injects `FirebloodAltScroll`, `FirebloodCache`, and `FirebloodMemory`, and renames `waterfox.exe` to `fireblood-browser.exe`.

### Inno Setup 6 Installer (`tools/src/win_installer.blood`)

```powershell
.\dist\fireblood-tool.exe gen-iss --version 0.1.8 --out dist\fireblood.iss
iscc /DAppVersion=0.1.8 /DStageDir=dist\win /DOutDir=dist\release /DRepoRoot=. dist\fireblood.iss
```

Produces `dist\release\Fireblood-0.1.7-Setup-x64.exe` with `lzma2/max` solid compression, optional desktop shortcut, and optional per-user (`HKA`) default browser registration (`http`, `https`, `.htm`, `.html`, `.xhtml`). Bundles `fireblood.exe`, `fireblood-mcp.exe`, `assets\*`, and `runtime\*`.

## Disposable FHS Sandbox (`vsection 0.0.4`)

`system.conf` defines a reproducible zero-Nix disposable FHS sandbox (`channel = "26.05"`, apps: `git`, `clang`, `lld`, `python`, `ripgrep`, `jq`) pinned by `system.lock` with Ed25519-verified NARs:

```sh
vsection run -c system.conf --copy ./target -- sh -c 'cd target && LD_PRELOAD=./libbloodalloc.so ./fireblood-torture --quick'
```

## Arch Linux (AUR)

Install the prebuilt package [`fireblood-bin`](https://aur.archlinux.org/packages/fireblood-bin) from the Arch User Repository:

```sh
yay -S fireblood-bin
# or
paru -S fireblood-bin
```

`fireblood-bin` installs `/usr/bin/fireblood`, `/usr/bin/fireblood-d`, `/usr/bin/fireblood-mcp`, the Gecko runtime at `/usr/lib/fireblood/runtime` (linked at `/usr/bin/fireblood-browser`), the desktop entry, and the SVG icon.

## NixOS Module Integration

Octopus resolves its runtime binary in order (`daemon/src/launcher.blood`):
1. `$FIREBLOOD_BROWSER_BIN` (if set and non-empty).
2. `/run/current-system/sw/lib/fireblood-runtime/bin/fireblood-browser` (NixOS system package path).
3. `fireblood-browser` on `$PATH`.

For NixOS setups, install the wrapped Gecko runtime at `/run/current-system/sw/lib/fireblood-runtime/bin/fireblood-browser` and place the single `fireblood` binary (plus `fireblood-mcp`) on `$PATH`. You need no wrapper script because `fireblood` extracts `libbloodalloc.so` to `$XDG_RUNTIME_DIR/fireblood/<hash>/` and sets `LD_PRELOAD` and `FIREBLOOD_*` env vars on launch. When wrapping the runtime with `pkgs.wrapFirefox` on nixpkgs 26.x, set `passthru.withFFmpeg = true` (not the legacy `ffmpegSupport = true`) so `libavcodec.so` is added to `LD_LIBRARY_PATH` for H.264/AAC playback (including YouTube livestreams).

## GitHub Actions Release Pipeline (`.github/workflows/release.yml`)

Runs on pushes or PRs to `main`, any `v*` tag push, or manual `workflow_dispatch` (inputs: `version`, `publish_release`).

1. **`version` (`ubuntu-latest`):** computes `version`, `tag`, and `should_publish` (`true` on `v*` tags or `workflow_dispatch` with `publish_release: true`).
2. **`build-windows` (`windows-latest`):**
   - Sets up MSVC `x64`, LLVM/Clang, and SHA-256-verified Blood `v0.0.26`.
   - Runs `check`, `lint --json`, `test --release`, and `build --release --opt 3` for `win`, `tools`, and `mcp`.
   - Runs `fireblood-tool.exe patch-runtime`.
   - Embeds `assets\fireblood.ico` and `VersionInfo` into `fireblood.exe` and `fireblood-browser.exe` using SHA-256-verified `rcedit-x64.exe` v2.0.0.
   - Smoke-tests CLI flags (`version`, `paths`, `import --list`, `fireblood-mcp.exe --version`).
   - Compiles `Fireblood-<ver>-Setup-x64.exe`, builds `Fireblood-<ver>-windows-x64-portable.zip`, and writes `SHA256SUMS-windows.txt`.
3. **`build-linux` (`ubuntu-latest`):**
   - Installs `clang`, `lld`, `llvm`, `patchelf`, `binutils`, and SHA-256-verified Blood `v0.0.26`.
   - Builds `fireblood-tool`, runs `build all`, `blood check`, `blood lint --json`, `blood test --release`, and `fireblood-tool smoke`.
   - Normalizes ELF interpreters with `patchelf --set-interpreter /lib64/ld-linux-x86-64.so.2 --remove-rpath` on `fireblood` and `fireblood-mcp`.
   - Packages `fireblood-<ver>-linux-x86_64.tar.gz` and `SHA256SUMS-linux.txt`.
4. **`publish-release` (`ubuntu-latest`):** merges `SHA256SUMS.txt` and creates or updates the GitHub Release via `gh release create` and `upload --clobber`.
