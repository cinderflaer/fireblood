# Fireblood

<p align="center">
  <img src="assets/fireblood-logo.svg" width="128" alt="Fireblood logo" />
</p>

Standalone Linux `x86_64` low-RAM browser runtime, drop-in allocator, and working-set reaper daemon (**Gecko/Fission**) written in **Pure Blood `v0.0.24`** — zero C++ rebuilds, zero `.c`/`.h` helper files.

## Components
- `alloc/` (`fireblood_alloc`) — `target/libbloodalloc.so` (`42,816 B` stripped `x86-64-v3` shared library via `--emit ir` + `llvm-link` + `opt -passes='default<O3>' -mcpu=x86-64-v3` + `clang -shared` + `strip --strip-unneeded`):
  - Exports `malloc`, `calloc`, `realloc`, `free`, `posix_memalign`, `aligned_alloc`, `memalign`, `valloc`, `malloc_usable_size`, `cfree` with **zero** undefined `malloc`/`calloc`/`realloc`/`free`/`pthread`/`__blood_` dynamic imports.
  - 1-cycle `%fs:0x10` glibc TCB-keyed direct-mapped TCache (`<= 64 KiB`, 32 classes `16..2048 B`, fork-safe cross-thread TCache reset in `fb_atfork_child`, zero `PT_TLS`), tight `<= 12.5%` waste small classes (`16 B .. 16 KiB`), page-granular medium coalescing (`16 KiB .. 2 MiB`), direct `mmap`/`munmap` large (`> 2 MiB`), aggressive `MADV_DONTNEED` reclamation (`FIREBLOOD_DIRTY_BUDGET_KB`, default `256`).
  - Weak ELF hook `moz_set_max_dirty_page_modifier(mod)` (`FIREBLOOD_MOZ_DIRTY_MODIFIER`, default `-6`, `0` disables) so statically linked `mozjemalloc` inside Gecko slashes dirty pages across every Fission process with zero cross-allocator frees.
  - Async-signal-safe purge + working-set `smart-pageout` (`FIREBLOOD_SIGUSR2_ADVISE=off|cold|pageout|smart-pageout`) on both `SIGUSR2` (12) and `SIGRTMAX-2` (62, `SigCgt` bit 61), plus zero-swap `MADV_DONTNEED` on pure read-only data files (`FIREBLOOD_ADVISE_RO_FILE=1`, strict allowlist: `.ja`, `.ttf`, `.otf`, `.ttc`, `.pak`, `.dat`, `.woff2`, `locale-archive` — never `.so`/RELRO).
- `daemon/` (`fireblood_daemon`) — `target/fireblood-d` (`541 KiB`):
  - Process tree monitor (`--root-pid`), two-phase closed-loop `--target-mb` controller (`arm_soft_dirty_tracking` via `/proc/<pid>/clear_refs=4` -> signal `62` `smart-pageout`, optional `--reap-parent`; defaults `--target-mb 500 --interval 2 --grace-secs 15 --cooldown-secs 6 --arm-wait-secs 2 --busy-ticks 0`).
  - Fail-closed signal safety: requires `libbloodalloc.so` in `/proc/<pid>/maps` **and** matching `SigCgt` bit (`62` preferred, `12` fallback).
  - Uses `pidfd_open` + `process_madvise` with graceful `EPERM` reporting without `CAP_SYS_NICE`.
- `profiles/` — neutral-gray + red-accent Fireblood theme (`chrome/userChrome.css`, `chrome/userContent.css`, `chrome/fireblood-logo.svg`, including Fireblood new-tab wordmark & favicon) and tuned ultra-fast-load + smart-caching prefs (`fireblood-user.js`: 2 GiB NVMe disk cache, 128 MiB hot RAM cache, uncompressed JS bytecode cache, BFCache=4, Gecko Predictor/hover-preconnect, 30 MiB audio / 60 MiB video MSE buffers + 256 MiB media disk cache for instant YouTube Music/Spotify skips, `media.hardware-video-decoding.enabled=true`).
- `tools/` (`fireblood_tools`) — `target/fireblood-tool` (100% Pure Blood `v0.0.24`, zero Python, zero Shell, zero FFI): full workspace builder (`build` / `build-alloc`), embedded asset LLVM IR generator (`gen-assets`), allocator IR rewriter (`rewrite-alloc-ir`), Windows Gecko runtime + startup-ordered `ZIP_STORED` `omni.ja` patcher with `FirebloodCache` & wrap-around `Alt+scrollwheel` (`patch-runtime`), Stage 3 `LD_PRELOAD` smoke suite (`smoke` / `smoke-spike` / `smoke-stats`), and Pure-Blood loopback HTTP + `/proc` benchmark suite (`bench-browser`, `bench-youtube20`, `bench-server`, `tree-sample`).
- `mcp/` (`fireblood_mcp`) — `target/fireblood-mcp` (Pure Blood `v0.0.24`, zero Node/Python/Playwright, zero FFI): **Code-Mode Browser-Use MCP server** over JSON-RPC 2.0 stdio talking directly to Gecko Marionette v3 (`browser_session`, `browser_run` with injected async `fb.*` SDK, `browser_snapshot` with `@e1..@eN` refs + PNG screenshots, `browser_cookies`). Safely snapshots live Fireblood/Firefox login cookies (with SQLite WAL checkpoint + optional `storage_domains`) into an isolated ephemeral profile (never locking your open browser) and runs a cleaner low-RAM headless mode by default (`headless: false` for visible).
- `tests/torture/` (`fireblood_torture`) — 16-thread + concurrent `fork()` allocator torture test with full byte-pattern integrity checks and `/proc/self/smaps_rollup` RSS reclamation check.
- `win/` (`fireblood_win`) — Pure-Blood `v0.0.24` Windows x64 launcher, Win32 working-set RAM reaper (`CreateToolhelp32Snapshot` + `K32GetProcessMemoryInfo` + `K32EmptyWorkingSet` targeting Windows Memory Compression), and Firefox/Waterfox profile importer (`%APPDATA%\Fireblood\default`).
- `installer/windows/fireblood.iss` + `tools/` + `.github/workflows/release.yml` — 100% Pure-Blood GitHub Actions builder (zero Python!) that compiles `fireblood.exe`, `fireblood-mcp.exe`, and `fireblood-tool.exe` with Blood `v0.0.24`, patches the Windows Gecko runtime with Fireblood branding, hardcoded wrap-around `Alt + scrollwheel`, and `FirebloodMemory.sys.mjs`, and produces `Fireblood-<version>-Setup-x64.exe` (Inno Setup 6) + portable ZIP + Linux tarball on every `v*` tag or manual `workflow_dispatch`.
- `system.conf` + `system.lock` — reproducible `vsection 0.0.3` disposable FHS sandbox config (verified `cache.nixos.org-1` Ed25519-signed NARs).
- `docs/` — extensive technical documentation ([index](docs/README.md), [architecture](docs/architecture.md), [smart caching & anti-pileup](docs/caching.md), [Code-Mode MCP guide](docs/mcp-guide.md), [benchmarks](docs/benchmarks.md), [building & releasing](docs/building-and-releasing.md)).
- `skills/fireblood-mcp/` — drop-in Agent Skill bundle for `fireblood-mcp` ([SKILL.md](skills/fireblood-mcp/SKILL.md), [`fb.*` SDK cookbook](skills/fireblood-mcp/references/fb-sdk.md), [client setup](skills/fireblood-mcp/references/setup.md), [example MCP config](skills/fireblood-mcp/examples/mcp_config.json)).

## Toolchain
Pinned to Blood `v0.0.24` (leaving `~/.blood/default` on `v0.0.23`):

```sh
export BLOOD="$HOME/.blood/toolchains/v0.0.24/blood"
export PATH="$HOME/.blood/toolchains/v0.0.24:$PATH"
```

## Build & Run (100% Pure Blood — Zero Python, Zero Shell Scripts)
```sh
blood build fireblood_tools.main --release --opt 3 -o target/fireblood-tool
./target/fireblood-tool build all
./target/fireblood-tool smoke

# Launch Fireblood (single binary, embeds libbloodalloc.so + theme + profile)
./target/fireblood

# Run the Pure-Blood Code-Mode Browser-Use MCP server (stdio JSON-RPC 2.0)
./target/fireblood-mcp

# Disposable FHS verification via vsection 0.0.3
vsection run -c system.conf --copy ./target -- sh -c 'cd target && LD_PRELOAD=./libbloodalloc.so ./fireblood-torture --quick'
```

## Verified Benchmarks (Linux `x86_64`, Gecko 153)

### Stage 1–3 — Tests, Throughput, Torture & `smart-pageout`
- **Workspace Blood `v0.0.24` gates:** `blood check` OK, `blood lint` `0` findings, `blood test --release` **`33/33` passed (`refused=0`)**.
- **Microbenchmarks (`feat/alloc` `%fs:0x10` TCache):** `fixed_64B` `132.07 Mops/s` (`7.6 ns/op`, glibc `212.82 Mops/s`); `small_mix` `115.28 Mops/s` (`8.7 ns/op`, glibc `198.32 Mops/s`).
- **Torture (`LD_PRELOAD=./target/libbloodalloc.so ./target/fireblood-torture`):** 16 threads, 64,235 ops (`16 B .. 8 MiB`), 32 concurrent `fork()`s + 4 churn threads -> **`failures=0`**, RSS `4852 -> 107252 -> 4852 KiB` (**`100.0%` dropped**).
- **Python 100 MiB spike (`scripts/smoke_preload.sh`):** `13.08 -> 113.80 -> 14.33 MiB` (**`99.47 MiB` RSS / `99.85 MiB` PSS reclaimed**).
- **Python 64 MiB `smart-pageout` (`results/smoke_smart_pageout.json`, `clear_refs=4`, 16 MiB hot / 48 MiB cold, `kill -62`):** `integrity_ok=true`, `Pss: 71956 -> 19312 KiB` (`Rss: 78828 -> 26184 KiB`, `SwapPss: 0 -> 52564 KiB`).
- **Disposable `vsection 0.0.3` sandbox:** `LD_PRELOAD=./libbloodalloc.so ./fireblood-torture --quick` -> `PASS` (`failures=0`, `65536 KiB` = `100.0%` dropped, `0` leaked sessions).

### Stage 4A — Multi-Process Python (4 workers × 32 MiB large + 16 MiB small)
| Mode | Loaded PSS / RSS (MiB) | After-Free PSS / RSS (MiB) | vs glibc PSS |
| --- | ---: | ---: | ---: |
| `stock_glibc` | `216.31 / 245.09` | `155.55 / 184.34` | baseline |
| `libbloodalloc` | `228.49 / 257.93` | `104.25 / 133.45` | **`-33.0%` (`-51.30 MiB`)** |
| `libbloodalloc + fireblood-d` | `228.71 / 257.99` | `104.22 / 133.51` | **`-33.0%` (`-51.33 MiB`)** |

### Stage 4A — Isolated Gecko Browser (10 deterministic tabs; tabs 5–9 close at T+50s, 14 procs, `FIREBLOOD_MOZ_DIRTY_MODIFIER=-4`)
| Mode | T+15s PSS / RSS (MiB) | T+45s PSS / RSS (MiB) | T+65s PSS / RSS (MiB) | vs Stock @T+65s |
| --- | ---: | ---: | ---: | ---: |
| `stock` | `720.91 / 1799.95` | `908.92 / 1993.48` | `771.29 / 1859.11` | baseline |
| `preload` (`-4`) | `700.10 / 1783.98` | `729.02 / 1817.63` | `595.34 / 1687.27` | **`-22.8%` (`-175.95 MiB`)** |
| `preload + fireblood-d` (`-4`) | `702.12 / 1781.02` | `713.76 / 1797.45` | `556.00 / 1682.83` | **`-27.9%` (`-215.29 MiB`)** |

### Stage 4F — Real GUI Browser (`20/20` `YT.Player` Playing Muted YouTube Embeds, VA-API, Zero Crashes)
Source: `results/youtube20-20261226-223240/summary.{tsv,json}` (`preload` and `fireblood` both use `FIREBLOOD_MOZ_DIRTY_MODIFIER=-6`; `fireblood` uses `FIREBLOOD_SIGUSR2_ADVISE=smart-pageout`, `--target-mb 500`, `--grace-secs 15`, `--busy-ticks 0`, `--cooldown-secs 6`, `--arm-wait-secs 2`, `--reap-parent`, `profiles/fireblood-user.js`, and Fireblood red theme).

| Config | Procs | Ready / Playing (T+20s -> T+45s -> T+75s) | Playing Med / p95 (T+75s) | T+20s PSS / Total (MiB) | T+45s PSS / Total (MiB) | T+75s PSS / Total (MiB) | vs Stock @T+75s PSS (RSS) |
| --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: |
| `stock` | 15 | `18/1 -> 20/19 -> 20/20` | `33.4s / 45.9s` | `2413.32 / 2413.32` | `2459.66 / 2459.66` | `3113.02 / 3113.02` | baseline (`4427.94` RSS) |
| `preload` (`-6`) | 15 | `20/3 -> 20/20 -> 20/20` | `26.8s / 39.4s` | `2264.55 / 2264.55` | `3186.30 / 3186.30` | `3468.56 / 3468.56` | `+11.4%` (`4784.94` RSS) |
| **`fireblood`** (full) | 12 | **`20/4 -> 20/20 -> 20/20`** | **`30.8s / 43.0s`** | **`1424.96 / 1775.84`** | **`1197.42 / 2087.18`** | **`1167.90 / 2156.61`** | **`-62.5%` (`-1945.12 MiB` PSS / `-2183.50 MiB` RSS)** |

*`Total` reports `PSS + SwapPss` honestly (`SwapPss=988.70 MiB`, `Anon=1058.70 MiB` at T+75s for `fireblood`, so `Total` is **`-30.7%` / `-956.41 MiB`** below stock `3113.02 MiB`). The post-peak daemon trough (tick 27/35, `raw_min_pss_mib=506.3`) reached **`537.0 MiB` PSS** (`434.7 MiB` Anon, `1620.1 MiB` RSS, `1593.1 MiB` SwapPss, `2130.1 MiB` Total) with zero crashes and `0` player errors. At T+75s, `parent` was `93.21 MiB` PSS (`242.89 MiB` SwapPss), the 20-tab `tab-isolated` process was `841.70 MiB` PSS (`651.84 MiB` SwapPss, down from `2458.51 MiB` stock), and the other 10 processes totaled `232.99 MiB` PSS.*

## ELF Interposition Transparency
Gecko links `mozjemalloc` statically with `BIND_NOW`, so `libxul.so` keeps its internal heap on `mozjemalloc` (zero cross-allocator frees). `libbloodalloc.so` intercepts dynamic libc allocations in helper binaries/Python/workloads **and** tunes Gecko's static `mozjemalloc` safely via weak symbol `moz_set_max_dirty_page_modifier`.
