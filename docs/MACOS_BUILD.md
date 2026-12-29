# Building & Testing Octopus on macOS (Native, Apple Silicon)

This guide compiles, tests, packages, and runs Octopus (`exp/macos-support` branch) on a real Mac using **only native macOS tools** — Xcode Command Line Tools, the official `blood` compiler tarball, and Apple's built-in utilities (`curl`, `shasum`, `tar`, `hdiutil`, `sips`, `iconutil`, `codesign`). No Homebrew, Nix, Docker, or Python is required.

> **Branch note:** macOS support lives on the experimental `exp/macos-support` branch and is **not** merged into `main` yet.

## Requirements

- **Mac with Apple Silicon (`arm64`)** — `uname -sm` should print `Darwin arm64`.
- **macOS 12.0 or newer** (`LSMinimumSystemVersion` is `12.0` in `Info.plist`).
- **Xcode Command Line Tools** (provides `clang`, `codesign`, etc.).
- ~3 GB free disk space (Waterfox 6.7.5 Universal DMG download + extracted `Octopus.app` + output `.dmg`).

## 1. Install Xcode Command Line Tools

```bash
xcode-select --install
```

Confirm the system tools are available:

```bash
sw_vers
uname -sm
clang --version
which curl shasum tar sips iconutil hdiutil codesign
```

## 2. Install Blood `v0.0.26` (`macos-arm64`)

Download the official compiler release, verify its SHA-256 checksum, extract it, and add it to `PATH` for this shell:

```bash
BLOOD_VERSION="0.0.26"
BLOOD_MACOS_SHA256="d057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028"

curl -fsSL "https://github.com/anomalyco/blood/releases/download/v${BLOOD_VERSION}/blood-${BLOOD_VERSION}-macos-arm64.tar.gz" -o /tmp/blood.tar.gz
echo "${BLOOD_MACOS_SHA256}  /tmp/blood.tar.gz" | shasum -a 256 -c -

mkdir -p "$HOME/.local/opt/blood"
tar -xzf /tmp/blood.tar.gz -C "$HOME/.local/opt/blood"
export PATH="$HOME/.local/opt/blood:$PATH"
blood --version
```

`blood --version` should report `blood 0.0.26`. To keep `blood` on your `PATH` in future terminals, add `export PATH="$HOME/.local/opt/blood:$PATH"` to `~/.zshrc`.

## 3. Clone `exp/macos-support`

```bash
git clone --branch exp/macos-support https://github.com/cinderflaer/octopus.git
cd octopus
```

## 4. Check, Test, and Compile

Run checks, linting, release tests, and build the three native binaries (`octopus`, `fireblood-tool`, and `fireblood-mcp`):

```bash
set -euo pipefail
mkdir -p dist/mac dist/mac/assets

# Pure-Blood HTML/CSS/layout/render engine (verifies native macOS .ttc/.SFNS font parsing)
blood check gecko/render
blood lint --json gecko/render
blood test --release gecko/render -k "macOS P1"

# macOS launcher & RSS reaper (mac/)
(
  cd mac
  blood check
  blood lint --json
  blood test --release
  blood build --release --opt 3 -o ../dist/mac/octopus
)

# Packaging, rendering & profiling toolkit (tools/)
blood check tools
blood lint --json tools
blood test --release tools -k "render_cmd"
blood build fireblood_tools.main --release --opt 3 -o dist/mac/fireblood-tool

# Optional MCP server (mcp/)
blood check mcp
blood lint --json mcp
blood test --release mcp
blood build fireblood_mcp.main --release --opt 3 -o dist/mac/fireblood-mcp

# Generate default profile assets (user.js, userChrome.css, userContent.css)
./dist/mac/fireblood-tool emit-profiles --out dist/mac/assets
ls -la dist/mac
```

## 5. Quick Pure-Blood `.ttc` Render Test

Verify that `fireblood-tool` parses native macOS system fonts (`.ttc` collections) and writes a PNG:

```bash
cat > /tmp/macos-font-test.html <<'EOF'
<!doctype html>
<html>
  <head>
    <style>
      body { background: #16151b; color: #fbfbfe; padding: 32px; font-family: -apple-system, BlinkMacSystemFont, Helvetica, sans-serif; }
      h1 { color: #e51e3b; font-size: 40px; margin: 0 0 12px 0; }
      p { font-size: 18px; line-height: 1.5; margin: 0 0 12px 0; }
      code { font-family: Menlo, monospace; background: #26252f; padding: 4px 8px; border-radius: 4px; }
    </style>
  </head>
  <body>
    <h1>Octopus on macOS</h1>
    <p>Rendered natively on Apple Silicon using pure-Blood <code>.ttc</code> parsing.</p>
  </body>
</html>
EOF

./dist/mac/fireblood-tool render /tmp/macos-font-test.html dist/mac/macos-font-test.png --width 800 --height 320 --dark --verbose
open dist/mac/macos-font-test.png
```

## 6. Package & Ad-Hoc Sign `Octopus.app` and `.dmg`

`patch-macos-runtime` automatically downloads the Waterfox 6.7.5 Universal DMG (`https://cdn.waterfox.com/waterfox/releases/6.7.5/Darwin_x86_64-aarch64/Waterfox%206.7.5.dmg`), copies `Waterfox.app` to `Octopus.app`, renames `Contents/MacOS/waterfox` to `octopus-browser`, copies in your built `octopus`, `fireblood-mcp`, and `fireblood-tool` binaries, patches `omni.ja`/branding/policies, builds `Octopus.icns` with `sips`/`iconutil`, ad-hoc signs the bundle with `codesign --force --deep --sign -`, and creates a compressed `.dmg` with `hdiutil`:

```bash
VER="0.2.2-exp.$(git rev-parse --short HEAD)"
./dist/mac/fireblood-tool patch-macos-runtime \
  --root . \
  --out dist/mac \
  --cache /tmp/octopus-mac-cache \
  --version "$VER"
```

If you already downloaded the Waterfox 6.7.5 DMG locally, pass `--dmg /path/to/Waterfox-6.7.5.dmg` to skip the download.

Verify the signature and CLI entry points inside the bundle:

```bash
codesign --verify --deep --strict dist/mac/Octopus.app
dist/mac/Octopus.app/Contents/MacOS/octopus version
dist/mac/Octopus.app/Contents/MacOS/octopus paths
dist/mac/Octopus.app/Contents/MacOS/octopus import --list
dist/mac/Octopus.app/Contents/MacOS/fireblood-mcp --version
ls -lh dist/mac/release/
```

Expected artifacts:
- `dist/mac/Octopus.app`
- `dist/mac/release/Octopus-${VER}-macos-arm64.dmg`

## 7. Launch & Gatekeeper Notes

Run directly from `dist/mac`:

```bash
open dist/mac/Octopus.app
```

Or drag `Octopus.app` from `dist/mac/release/Octopus-${VER}-macos-arm64.dmg` into `/Applications` and launch it from there.

Because the bundle is **ad-hoc signed** (no Apple Developer ID notarization yet), macOS Gatekeeper may block a downloaded build or show an "unidentified developer" prompt. If that happens:

```bash
xattr -dr com.apple.quarantine /Applications/Octopus.app
# (or on dist/mac/Octopus.app before launching)
```

Alternatively, right-click `Octopus.app` in Finder, choose **Open**, and confirm.

To run from Terminal with a temporary test profile or inspect CLI options:

```bash
dist/mac/Octopus.app/Contents/MacOS/octopus --help
dist/mac/Octopus.app/Contents/MacOS/octopus --profile /tmp/octopus-test-profile
# Without the periodic RSS reaper loop:
dist/mac/Octopus.app/Contents/MacOS/octopus --no-daemon --profile /tmp/octopus-test-profile
```

By default, your profile lives at `~/Library/Application Support/Octopus/default` (override with `FIREBLOOD_PROFILE_DIR` or `--profile DIR`).

## 8. Tester Checklist

Please test these items and note anything that looks off:

- [ ] **First launch & branding:** `Octopus.app` launches cleanly, shows the Octopus icon in the Dock, and loads the dark theme (`userChrome.css` / `userContent.css`).
- [ ] **Traffic-light window controls across all 4 layouts:**
  1. Standard horizontal tabs (no overlap with tabs or toolbar buttons).
  2. Vertical sidebar on the **left** (`sidebar-positionend="false"`).
  3. Vertical sidebar on the **right** (`sidebar-positionend="true"`).
  4. Compact mode (`compact-mode="true"`).
  - Verify window dragging works in empty titlebar/toolbar space and close/minimize/zoom buttons remain clickable.
- [ ] **Keyboard shortcuts:** `Cmd+T` (new tab), `Cmd+W` (close tab), `Cmd+L` (address bar), `Cmd+R` (reload), `Cmd+Q` (quit), `Cmd+Tab` / `Cmd+Shift+[` / `Cmd+Shift+]` (tab switching).
- [ ] **Pure-Blood `.ttc` renderer test:** Inspect `dist/mac/macos-font-test.png` — check that the heading, body text, and `Menlo` inline `<code>` block look crisp and properly spaced.
- [ ] **Profile import (read-only check first):** Run `octopus import --list` and optionally import into a disposable destination profile:
  ```bash
  dist/mac/Octopus.app/Contents/MacOS/octopus import --to /tmp/octopus-imported waterfox
  # or: firefox | /path/to/profile
  ```
- [ ] **Memory status & trim:** While `Octopus.app` is running, test:
  ```bash
  dist/mac/Octopus.app/Contents/MacOS/octopus status
  dist/mac/Octopus.app/Contents/MacOS/octopus trim --target-mb 900
  ```

## 9. What to Report Back

Please share:
1. **System info:** output of `sw_vers`, `uname -sm`, `clang --version`, `blood --version`, and `git rev-parse --short HEAD`.
2. **Screenshots:**
   - All 4 traffic-light layouts listed above (close-up of top-left window chrome is most helpful).
   - `dist/mac/macos-font-test.png`.
3. **Logs / errors:** full Terminal output of any step that failed (especially `blood test`, `patch-macos-runtime`, `codesign --verify`, or launching `octopus` from Terminal), plus `octopus paths` and `octopus status`.
4. **Short notes** on shortcut quirks, scrolling/Metal smoothness, video playback, or anything unexpected.

## Troubleshooting

- **`error: failed to download Waterfox macOS DMG`:** Download `Waterfox 6.7.5.dmg` manually from the URL in section 6 and re-run with `--dmg /path/to/Waterfox.dmg`.
- **`hdiutil attach failed`:** Check if an old mount is stuck at `/tmp/octopus-mac-cache/wf-mount` and run `hdiutil detach /tmp/octopus-mac-cache/wf-mount -force`.
- **Re-running builds after pulling updates:** Clean `dist/mac` and re-run steps 4 and 6.
