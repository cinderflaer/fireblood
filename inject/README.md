# Fireblood Blood Inject Engine

Write browser plugins and page injectors in **Pure Blood (`v0.0.25`)**, compile them directly to **WebAssembly (`wasm32-unknown-unknown --emit cdylib`)**, and run them inside Fireblood via a generic WASM host runtime — zero author JavaScript required.

## Quick Start

```sh
# 1. Scaffold a Pure-Blood browser plugin
fireblood inject init my-plugin --name my-plugin --match "https://example.com/*"

# 2. Compile .blood -> plugin.wasm and bundle a Fireblood .xpi
fireblood inject build my-plugin -o my-plugin.xpi

# 3. Install into your active Fireblood profile (uses ~/.fireblood/default or --profile)
fireblood inject install my-plugin

# 4. List installed Pure-Blood WASM plugins
fireblood inject list
```

## Layout

- `inject/sdk/` (`fb_inject`): Pure-Blood guest SDK declaring `fb_host_*` imports, safe wrappers (`log_info`, `dom_inject_css`, `dom_query`, `dom_create`, `dom_set_text`, `dom_set_attr`, `dom_add_class`, `dom_append_child`, `dom_remove`, `dom_on_click`, `page_url`, `page_host`, `storage_get`, `storage_set`, `clipboard_write`, `audio_set_rate`), and byte-slice helpers for request hooks.
- `inject/examples/blood-link-guard/`: Pure-Blood tracker-parameter stripper and ad-host blocker executed via `fb_on_request` on `webRequest.onBeforeRequest`.
- `inject/examples/blood-page-tweak/`: Pure-Blood DOM badge, CSS injector, and playback-rate control executed via `fb_on_dom_ready` and `fb_on_click`.

## Toolchain (NixOS / Linux)

`fireblood inject build` automatically detects:
- **Unwrapped `clang`** (via `BLOOD_CC` or `/nix/store/*-clang-*/bin/clang`, skipping `clang-wrapper`) because Nix's wrapped clang injects Linux glibc flags incompatible with `wasm32-unknown-unknown`.
- **`wasm-ld`** (via `BLOOD_WASM_LD`, `/run/current-system/sw/bin/wasm-ld`, or `/nix/store/*-lld-*/bin/wasm-ld`).

## Lifecycle Exports

| Export | Signature | Purpose |
|---|---|---|
| `fb_plugin_init` | `() -> i32` | Called once when the WASM module loads |
| `fb_on_dom_ready` | `() -> i32` | Called when the page DOM is ready |
| `fb_on_click` | `(handler_id: u32) -> i32` | Called when a node registered with `dom_on_click` is clicked |
| `fb_on_request` | `(url: [u8], mut out: [u8]) -> i32` | Optional background request hook (`net = true`): `0` allow, `-1` block, `> 0` redirect length written to `out` |

## Host Imports (`env` / `fb_host`)

All `fb_host_*` imports are provided automatically by the generated generic runtime (`runtime/fb-blood-runtime.js` and `runtime/fb-blood-bg.js`). See `inject/sdk/src/lib.blood` for exact signatures.
