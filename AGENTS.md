# Fireblood Agent Notes & Tracked Follow-Ups

## Tracked Mandatory Test & Fix Follow-Ups

1. **Linux Gargoyle runtime glibc baseline (`<= 2.39`)**: Keep release runtime builds compatible with Ubuntu 24.04 LTS glibc (`<= 2.39`, tracked from PR #1).
2. **`gecko/surface_cache` 8-worker stress flake (`191 != 192`)**: Diagnose and stress-fix the intermittent failure in the 8-worker `surface_cache` stress test until repeatable under load.
3. **Live E2E verification for all 4 `@fireblood.local` plugins**:
   - Confirm `extensions.json` shows `active: true` for all 4 plugins with zero AMO unsigned add-on warning bar.
   - Verify real `fireblood-dl-host` downloads progress past `queued 0%` immediately and complete cleanly (cached `/nix/store/*-yt-dlp-*/bin/yt-dlp` fast-path + no stderr pipe deadlock).
   - Verify YouTube Share `?si=` link stripping in `fireblood-link-cleaner@fireblood.local`.
   - Verify YouTube Music `Music tweaks` (`fireblood-ytm-slowed@fireblood.local`) and Downloader button placement in `ytmusic-player-bar`.
   - Verify `Fireblood Shield` (`fireblood-shield@fireblood.local`) 16-list blocking + `fireblood shield update` (`~/.fireblood/shield/engine-rules.txt`) + YouTube/YTM ad defusal.

## Mandatory Gates Before Commit / Release

- `blood check`
- `blood lint --json` (`0` findings)
- `blood test --release`
- `./target/fireblood-tool build all --root .`
- `./target/fireblood-tool smoke --root .`
- `vsection` `node --test` across all 4 plugin suites (`fireblood-downloader`, `fireblood-ytm-slowed`, `fireblood-link-cleaner`, `fireblood-shield`)
- `unslop-anything/scripts/detect.js` (`0` findings on touched UI files)
- `verify-release`

## UI Standard

- **Toolbar popups:** Match exact Fireblood chrome palette (`#1c1b22` frame, `#2b2a33` surface, `#383742` hover, `#42414d` selected, `#4a4957` border, `#fbfbfe` text, `#cfcfd8` muted, `#dc1126` accent, `#ff472e` hover).
- **In-page widgets:** Match the exact host website's native design tokens, spacing, and typography.
