# Fireblood Plugins

First-party WebExtension plugins bundled with Fireblood (Manifest V2, zero telemetry, zero remote scripts, zero `eval`):

| Plugin | Directory | Extension ID | XPI Filename |
|---|---|---|---|
| **Fireblood Media Downloader** | `plugins/fireblood-downloader/` | `fireblood-downloader@fireblood.local` | `fireblood-downloader@fireblood.local.xpi` |
| **Music tweaks** | `plugins/fireblood-ytm-slowed/` | `fireblood-ytm-slowed@fireblood.local` | `fireblood-ytm-slowed@fireblood.local.xpi` |
| **Fireblood Link Cleaner** | `plugins/fireblood-link-cleaner/` | `fireblood-link-cleaner@fireblood.local` | `fireblood-link-cleaner@fireblood.local.xpi` |
| **Fireblood Shield** | `plugins/fireblood-shield/` | `fireblood-shield@fireblood.local` | `fireblood-shield@fireblood.local.xpi` |

## Packaging & Installation

```sh
# Package XPI archives into target/plugins/
./target/fireblood-tool build-plugins

# Embed XPIs into the single-binary fireblood executable
./target/fireblood-tool build daemon

# Install all bundled extensions + native messaging host manifest into the active profile
fireblood plugins install
fireblood plugins list
fireblood plugins status
fireblood plugins uninstall

# Update, inspect, or report stats for Fireblood Shield engine rules (~/.fireblood/shield/engine-rules.txt)
fireblood shield update
fireblood shield status
fireblood shield stats
```

## Native Messaging Host (`fireblood_downloader`)

`fireblood dl-host` (also dispatched automatically when invoked via symlink `~/.local/share/fireblood/fireblood-dl-host`) is a Pure-Blood WebExtension Native Messaging host using 4-byte little-endian length-prefixed JSON on stdin/stdout (1 MiB max frame size).

- Zero shell scripts: spawns `yt-dlp`, `ffmpeg`, and `xdg-open` with explicit argv arrays and `--` before URLs.
- NixOS fallback: automatically runs `nix shell nixpkgs#yt-dlp --command yt-dlp ...` when `yt-dlp` is missing from `PATH`.
- Supports `ping`, `probe`, `download`, `cancel`, and `open_folder`, including live progress streaming, clip trimming, metadata `embed`/`strip`/`scramble`, SponsorBlock removal, and `Music tweaks` FFmpeg `audio_fx` post-processing.
