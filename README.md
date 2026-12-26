# Fireblood

<p align="center">
  <img src="assets/fireblood-logo.svg" width="128" alt="Fireblood logo" />
</p>

Standalone Linux `x86_64` drop-in memory-reduction toolkit for **Waterfox (Gecko/Fission)** written in **Pure Blood `v0.0.24`** — zero Gecko C++ rebuilds, zero `.c`/`.h` helper files.

## Components
- `alloc/` (`fireblood_alloc`) — `target/libbloodalloc.so` (`38,720 B` stripped `x86-64-v3` shared library via `--emit ir` + `llvm-link` + `opt -passes='default<O3>' -mcpu=x86-64-v3` + `clang -shared` + `strip --strip-unneeded`):
  - Exports `malloc`, `calloc`, `realloc`, `free`, `posix_memalign`, `aligned_alloc`, `memalign`, `valloc`, `malloc_usable_size`, `cfree` with **zero** undefined `malloc`/`calloc`/`realloc`/`free`/`pthread`/`__blood_` dynamic imports.
  - Tight `<= 12.5%` waste small classes (`16 B .. 16 KiB`), page-granular medium coalescing (`16 KiB .. 2 MiB`), direct `mmap`/`munmap` large (`> 2 MiB`), aggressive `MADV_DONTNEED` reclamation (`FIREBLOOD_DIRTY_BUDGET_KB`, default `256`).
  - Weak ELF hook `moz_set_max_dirty_page_modifier(mod)` (`FIREBLOOD_MOZ_DIRTY_MODIFIER`, default `-5`, `0` disables) so statically linked `mozjemalloc` inside `waterfox-bin` slashes dirty pages across every Fission process with zero cross-allocator frees.
  - Async-signal-safe purge + `MADV_COLD`/`MADV_PAGEOUT`/working-set `smart-pageout` (`FIREBLOOD_SIGUSR2_ADVISE=off|cold|pageout|smart-pageout`) installed on both `SIGUSR2` (12) and `SIGRTMAX-2` (62, `SigCgt` bit 61).
- `daemon/` (`fireblood_daemon`) — `target/fireblood-d` (`539 KiB`):
  - Process tree monitor (`--root-pid`), idle/grace detector (`--grace-secs 12`, `--busy-ticks 80`, `--cooldown-secs 12`), two-phase closed-loop `--target-mb` controller (`arm_soft_dirty_tracking` via `/proc/<pid>/clear_refs=4` -> signal `62` `smart-pageout`, optional `--reap-parent`).
  - Fail-closed signal safety: requires `libbloodalloc.so` in `/proc/<pid>/maps` **and** matching `SigCgt` bit (`62` preferred, `12` fallback).
  - Uses `pidfd_open` + `process_madvise` with graceful `EPERM` reporting without `CAP_SYS_NICE`.
- `profiles/` — neutral-gray + red-accent Waterfox theme (`chrome/userChrome.css`, `chrome/userContent.css`, `chrome/fireblood-logo.svg`, including Fireblood new-tab wordmark & favicon) and tuned memory/media prefs (`fireblood-user.js`, `dom.ipc.forkserver.enable=false`, `dom.ipc.processCount.webIsolated=2`, `media.suspend-background-video.delay-ms=500`).
- `tests/torture/` (`fireblood_torture`) — 16-thread + concurrent `fork()` allocator torture test with full byte-pattern integrity checks and `/proc/self/smaps_rollup` RSS reclamation check.
- `scripts/` — `build.sh`, `smoke_preload.sh`, `bench_waterfox.sh`, `bench_youtube20.sh`, and drop-in launcher `fireblood-waterfox.sh`.

## Toolchain
Pinned to Blood `v0.0.24` (leaving `~/.blood/default` on `v0.0.23`):

```sh
export BLOOD="$HOME/.blood/toolchains/v0.0.24/blood"
export PATH="$HOME/.blood/toolchains/v0.0.24:$PATH"
```

## Build & Run
```sh
./scripts/build.sh
./scripts/smoke_preload.sh

# Launch Waterfox with Fireblood (explicit profile)
./scripts/fireblood-waterfox.sh --profile /path/to/profile --apply-prefs --apply-theme
```

## Verified Benchmarks (Linux `x86_64`, Waterfox 153)

### Stage 1–3 — Tests, Torture & Working-Set `smart-pageout`
- **Workspace Blood `v0.0.24` gates:** `blood check` OK, `blood lint` `0` findings, `blood test --release` **`32/32` passed (`refused=0`)**.
- **Torture (`LD_PRELOAD=./target/libbloodalloc.so ./target/fireblood-torture`):** 16 threads, 64,235 ops (`16 B .. 8 MiB`), 32 concurrent `fork()`s + 4 churn threads -> **`failures=0`**, RSS `4544 -> 106944 -> 4544 KiB` (**`100.0%` dropped**).
- **Python 100 MiB spike (`scripts/smoke_preload.sh`):** `13.05 -> 113.78 -> 14.32 MiB` (**`99.46 MiB` / `98.8%` reclaimed**).
- **Python 64 MiB `smart-pageout` (`results/smoke_smart_pageout.json`, `clear_refs=4`, 16 MiB hot / 48 MiB cold, `kill -62`):** `integrity_ok=true`, `Pss: 71956 -> 19312 KiB` (`Rss: 78828 -> 26184 KiB`, `SwapPss: 0 -> 52564 KiB`).

### Stage 4A — Multi-Process Python (4 workers × 32 MiB large + 16 MiB small)
| Mode | Loaded PSS / RSS (MiB) | After-Free PSS / RSS (MiB) | vs glibc PSS |
| --- | ---: | ---: | ---: |
| `stock_glibc` | `216.31 / 245.09` | `155.55 / 184.34` | baseline |
| `libbloodalloc` | `228.49 / 257.93` | `104.25 / 133.45` | **`-33.0%` (`-51.30 MiB`)** |
| `libbloodalloc + fireblood-d` | `228.71 / 257.99` | `104.22 / 133.51` | **`-33.0%` (`-51.33 MiB`)** |

### Stage 4A — Isolated Waterfox (10 deterministic tabs; tabs 5–9 close at T+50s, 14 procs, `FIREBLOOD_MOZ_DIRTY_MODIFIER=-4`)
| Mode | T+15s PSS / RSS (MiB) | T+45s PSS / RSS (MiB) | T+65s PSS / RSS (MiB) | vs Stock @T+65s |
| --- | ---: | ---: | ---: | ---: |
| `stock` | `720.91 / 1799.95` | `908.92 / 1993.48` | `771.29 / 1859.11` | baseline |
| `preload` (`-4`) | `700.10 / 1783.98` | `729.02 / 1817.63` | `595.34 / 1687.27` | **`-22.8%` (`-175.95 MiB`)** |
| `preload + fireblood-d` (`-4`) | `702.12 / 1781.02` | `713.76 / 1797.45` | `556.00 / 1682.83` | **`-27.9%` (`-215.29 MiB`)** |

### Stage 4C/4D — Real GUI Waterfox (20 muted playing YouTube embeds, VA-API, zero crashes)
Source: `results/youtube20-20261226-221905/summary.{tsv,json}` (`preload` and `fireblood` both use `FIREBLOOD_MOZ_DIRTY_MODIFIER=-5`; `fireblood` uses `FIREBLOOD_SIGUSR2_ADVISE=smart-pageout`, `--target-mb 900`, `--grace-secs 15`, `--busy-ticks 0`, `--cooldown-secs 12`, `--reap-parent`, `profiles/fireblood-user.js`, and Fireblood red theme).

| Config | Procs | Tab Load (`all` / `span`) | T+20s PSS / Total (MiB) | T+45s PSS / Total (MiB) | T+75s PSS / Total (MiB) | vs Stock @T+75s PSS (RSS) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `stock` | 15 | `1412ms / 270ms` | `2204.63 / 2204.63` | `2906.87 / 2906.87` | `2385.35 / 2385.35` | baseline (`3681.26` RSS) |
| `preload` (`-5`) | 15 | `1641ms / 260ms` | `2420.63 / 2420.63` | `3108.18 / 3108.18` | `3169.38 / 3169.38` | `+32.9%` (`4469.95` RSS) |
| `fireblood` (full) | 9 | `1572ms / 268ms` | `1549.15 / 1773.85` | `1207.46 / 1677.43` | **`1044.38 / 1883.86`** | **`-56.2%` (`-1340.97 MiB` PSS / `-1759.89 MiB` RSS)** |

*`Total` reports `PSS + SwapPss` honestly (`SwapPss=839.48 MiB`, `Anon=906.61 MiB` at T+75s for `fireblood`, so `Total` is **`-21.0%` / `-501.49 MiB`** below stock `2385.35 MiB`). The daemon log observed a trough of **`704.4 MiB` PSS** (`566.6 MiB` Anon, `1189.6 MiB` SwapPss, `1894.0 MiB` Total) between `T+45s` and `T+75s` with zero crashes. At T+75s, the active 20-tab `tab-isolated` process was `737.89 MiB` PSS (`517.08 MiB` SwapPss), `parent` was `138.71 MiB` PSS (`259.90 MiB` SwapPss), and the other 7 processes totaled `167.78 MiB` PSS.*

## ELF Interposition Transparency
`waterfox-bin` links `mozjemalloc` statically with `BIND_NOW`, so `libxul.so` keeps its internal heap on `mozjemalloc` (zero cross-allocator frees). `libbloodalloc.so` intercepts dynamic libc allocations in helper binaries/Python/workloads **and** tunes Gecko's static `mozjemalloc` safely via weak symbol `moz_set_max_dirty_page_modifier`.
