# Fireblood Documentation

Technical documentation for **Fireblood** — a standalone low-RAM browser runtime, drop-in allocator, working-set reaper daemon, and Code-Mode Browser-Use MCP server built on Gecko/Fission in **Pure Blood `v0.0.24`**.

Zero C++ browser rebuilds. Zero `.c`/`.h` helper files. Zero Python or Node build/runtime scripts.

## Navigation

| Document | Contents |
| --- | --- |
| [Architecture](architecture.md) | All 6 Pure-Blood `v0.0.24` packages (`alloc/`, `daemon/`, `win/`, `tools/`, `mcp/`, `tests/torture/`), ELF interposition & `moz_set_max_dirty_page_modifier`, `%fs:0x10` direct-mapped TCache, two-phase soft-dirty `smart-pageout`, playback protection, Win32 working-set compression, and `ZIP_STORED` `omni.ja` patching. |
| [Caching & Prebuffering](caching.md) | Multi-tier caching pipeline (NVMe disk cache, hot RAM cache, uncompressed JSBC, BFCache, Gecko Predictor, `FirebloodCache` parent/child modules), YouTube Music & Spotify instant-skip prebuffering, and every v0.1.7 anti-pileup ceiling and eviction guarantee. |
| [MCP Guide (`fireblood-mcp`)](mcp-guide.md) | Pure-Blood Code-Mode Browser-Use MCP server: why Code Mode beats 30-tool bloat, Marionette v3 TCP framing, non-locking live cookie cloning + SQLite WAL checkpoint, stale session sweeping, reference for all 4 tools and the `fb.*` JavaScript SDK, and client configs (Antigravity, Claude Desktop, Cursor, Windsurf). |
| [Benchmarks & Verification](benchmarks.md) | Reproducible benchmarking methodology (`fireblood-tool smoke`, `bench-browser`, `bench-youtube20`, `fireblood-torture`), honest PSS vs RSS vs SwapPss accounting, and exact verified measurement tables from `README.md`. |
| [Building & Releasing](building-and-releasing.md) | Zero-Python / zero-Shell Pure-Blood builds on Linux and Windows, `vsection 0.0.3` disposable sandbox workflow, NixOS integration, Inno Setup `.exe` installer, and the GitHub Actions release pipeline. |

## Quick Start

Pin Blood `v0.0.24` (leaving `~/.blood/default` untouched):

```sh
export BLOOD="$HOME/.blood/toolchains/v0.0.24/blood"
export PATH="$HOME/.blood/toolchains/v0.0.24:$PATH"
```

Build the workspace and run verification:

```sh
blood build fireblood_tools.main --release --opt 3 -o target/fireblood-tool
./target/fireblood-tool build all
./target/fireblood-tool smoke
```

Launch Fireblood (single binary embedding `libbloodalloc.so`, theme CSS/SVG, and `fireblood-user.js`):

```sh
./target/fireblood
```

Start the Code-Mode Browser-Use MCP server over JSON-RPC 2.0 stdio:

```sh
./target/fireblood-mcp
```

## Version & Platform Scope

- **Toolchain:** Blood `v0.0.24` (`workspace.blood` members: `alloc`, `daemon`, `tests/torture`, `tools`, `mcp`; Windows crate `win/` built standalone).
- **Linux `x86_64`:** Full stack — `libbloodalloc.so` (`x86-64-v3`, `42,816 B`), `fireblood` / `fireblood-d` unified binary, `fireblood-mcp`, `fireblood-tool`, and `fireblood-torture`.
- **Windows `x64`:** `fireblood.exe` launcher + Win32 working-set reaper + profile importer, `fireblood-mcp.exe`, patched Gecko runtime (`FirebloodAltScroll`, `FirebloodCache`, `FirebloodMemory`), and Inno Setup 6 installer (`Fireblood-<version>-Setup-x64.exe`).
