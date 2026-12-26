# Fireblood

<p align="center">
  <img src="assets/fireblood-logo.svg" width="128" alt="Fireblood logo" />
</p>

Standalone Linux `x86_64` drop-in memory-reduction toolkit for **Waterfox (Gecko/Fission)** written in **Pure Blood `v0.0.24`** — zero Gecko C++ rebuilds, zero `.c`/`.h` helper files.

## Components
- `alloc/` (`fireblood_alloc`) — `target/libbloodalloc.so` (`44 KiB` stripped shared library via `--emit ir` + `llvm-link` + `clang -shared`):
  - Exports `malloc`, `calloc`, `realloc`, `free`, `posix_memalign`, `aligned_alloc`, `memalign`, `valloc`, `malloc_usable_size`, `cfree` with **zero** undefined `malloc`/`calloc`/`realloc`/`free`/`pthread`/`__blood_` imports.
  - Tight `<= 12.5%` waste small classes (`16 B .. 16 KiB`), page-granular medium coalescing (`16 KiB .. 2 MiB`), direct `mmap`/`munmap` large (`> 2 MiB`), aggressive `MADV_DONTNEED` reclamation (`FIREBLOOD_DIRTY_BUDGET_KB`, default `256`).
  - Weak ELF hook `moz_set_max_dirty_page_modifier(mod)` (`FIREBLOOD_MOZ_DIRTY_MODIFIER`, default `-4`, `0` disables) so statically linked `mozjemalloc` inside `waterfox-bin` slashes dirty pages across every Fission process with zero cross-allocator frees.
  - Async-signal-safe purge + optional `MADV_COLD`/`MADV_PAGEOUT` (`FIREBLOOD_SIGUSR2_ADVISE=off|cold|pageout`) installed on both `SIGUSR2` (12) and `SIGRTMAX-2` (62, `SigCgt` bit 61).
- `daemon/` (`fireblood_daemon`) — `target/fireblood-d` (`531 KiB`):
  - Process tree monitor (`--root-pid`), idle detector, closed-loop `--target-mb` coordinator (`IDLE_MAX_DELTA_TICKS=5`, `idle_secs=8`, `cooldown_secs=15` so active tabs never thrash).
  - Fail-closed signal safety: requires `libbloodalloc.so` in `/proc/<pid>/maps` **and** matching `SigCgt` bit (`62` preferred, `12` fallback).
  - Uses `pidfd_open` + `process_madvise` with graceful `EPERM` reporting without `CAP_SYS_NICE`.
- `profiles/` — neutral-gray + red-accent Waterfox theme (`chrome/userChrome.css`, `chrome/userContent.css`, `chrome/fireblood-logo.svg`) and balanced memory/media prefs (`fireblood-user.js`, zero UI/feature loss, `dom.ipc.forkserver.enable=false`, `dom.ipc.processCount.webIsolated=2`).
- `tests/torture/` (`fireblood_torture`) — 16-thread + concurrent `fork()` allocator torture test with full byte-pattern integrity checks and `/proc/self/smaps_rollup` RSS reclamation check.
- `scripts/` — `build.sh`, `smoke_preload.sh`, `bench_waterfox.sh`, `bench_youtube20.sh`, and drop-in launcher `fireblood-waterfox.sh`.

## Toolchain
Pinned to Blood `v0.0.24` (leaving `~/.blood/default` untouched):

```sh
export BLOOD="$HOME/.blood/toolchains/v0.0.24/blood"
export PATH="$HOME/.blood/toolchains/v0.0.24:$PATH"
```

## Build & Run
```sh
./scripts/build.sh
./scripts/smoke_preload.sh

# Launch Waterfox with Fireblood (isolated profile example)
./scripts/fireblood-waterfox.sh --profile /path/to/profile --apply-prefs --apply-theme
```

## Verified Benchmarks (Linux `x86_64`, Waterfox 153)

### Stage 2 & 3 — Allocator Correctness & RSS Reclamation
- **Torture (`LD_PRELOAD=./target/libbloodalloc.so ./target/fireblood-torture`):** 16 threads, 64,235 ops (`16 B .. 8 MiB`), 32 concurrent `fork()`s + 4 churn threads -> **`failures=0`**, RSS `4788 -> 107188 -> 4788 KiB` (**`100.0%` dropped**).
- **Python 100 MiB spike (`smoke_preload.sh`):** `13.88 -> 114.59 -> 15.12 MiB` (**`99.46 MiB` / `98.8%` reclaimed**).
- **Python 64 MiB live buffer + `kill -62` (`FIREBLOOD_SIGUSR2_ADVISE=pageout`):** byte-for-byte integrity OK, RSS `78840 -> 9652 KiB` (`SwapPss=69272 KiB`, `-87.8%` resident).

### Stage 4A — Multi-Process Python (4 workers × 32 MiB large + 16 MiB small)
| Mode | Loaded PSS / RSS (MiB) | After-Free PSS / RSS (MiB) | vs glibc PSS |
| --- | ---: | ---: | ---: |
| `stock_glibc` | `216.31 / 245.09` | `155.55 / 184.34` | baseline |
| `libbloodalloc` | `228.49 / 257.93` | `104.25 / 133.45` | **`-33.0%` (`-51.30 MiB`)** |
| `libbloodalloc + fireblood-d` | `228.71 / 257.99` | `104.22 / 133.51` | **`-33.0%` (`-51.33 MiB`)** |

### Stage 4A — Isolated Waterfox (10 deterministic tabs; tabs 5–9 close at T+50s, 14 procs)
| Mode | T+15s PSS / RSS (MiB) | T+45s PSS / RSS (MiB) | T+65s PSS / RSS (MiB) | vs Stock @T+65s |
| --- | ---: | ---: | ---: | ---: |
| `stock` | `720.91 / 1799.95` | `908.92 / 1993.48` | `771.29 / 1859.11` | baseline |
| `preload` (`-4`) | `700.10 / 1783.98` | `729.02 / 1817.63` | `595.34 / 1687.27` | **`-22.8%` (`-175.95 MiB`)** |
| `preload + fireblood-d` | `702.12 / 1781.02` | `713.76 / 1797.45` | `556.00 / 1682.83` | **`-27.9%` (`-215.29 MiB`)** |

### Stage 4B — Real GUI Waterfox (20 muted playing YouTube embeds, VA-API, zero crashes)
| Config | Procs | T+20s PSS / Total (MiB) | T+45s PSS / Total (MiB) | T+75s PSS / Total (MiB) | vs Stock @T+45s / T+75s PSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| `stock` | 15 | `2364.52 / 2364.52` | `3110.59 / 3110.59` | `2955.43 / 2955.43` | baseline |
| `preload` (`-4`) | 15 | `2337.17 / 2337.17` | `3134.00 / 3134.00` | `2658.60 / 2658.60` | `+0.8%` / **`-10.0%` (`-296.83 MiB`)** |
| `fireblood` (full) | 12 | `1793.32 / 1868.96` | `2043.43 / 2165.54` | `2218.10 / 2306.93` | **`-34.3%` (`-1067.16 MiB`)** / **`-24.9%` (`-737.33 MiB`)** |

*`Total` reports `PSS + SwapPss` honestly. At T+75s in `fireblood`, 11 of 12 processes used `~635 MiB` combined PSS (`SwapPss=88.82 MiB`); the remaining `1544.4 MiB` was the single active `tab-isolated` process playing all 20 same-origin `127.0.0.1` YouTube iframe embeds.*

## ELF Interposition Transparency
`waterfox-bin` links `mozjemalloc` statically with `BIND_NOW`, so `libxul.so` keeps its internal heap on `mozjemalloc` (zero cross-allocator frees). `libbloodalloc.so` intercepts dynamic libc allocations in helper binaries/Python/workloads **and** tunes Gecko's static `mozjemalloc` safely via weak symbol `moz_set_max_dirty_page_modifier`.
