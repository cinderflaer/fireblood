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

### Stage 4C — Real GUI Waterfox (20 muted playing YouTube embeds, VA-API, zero crashes)
Source: `results/youtube20-20261226-221331/summary.{tsv,json}` (`preload` and `fireblood` both use `FIREBLOOD_MOZ_DIRTY_MODIFIER=-5`; `fireblood` uses `FIREBLOOD_SIGUSR2_ADVISE=smart-pageout`, `--target-mb 900`, `--grace-secs 12`, `--cooldown-secs 12`, `--reap-parent`, and `profiles/fireblood-user.js` + Fireblood red theme).

| Config | Procs | Tab Load (`all` / `span`) | T+20s PSS / Total (MiB) | T+45s PSS / Total (MiB) | T+75s PSS / Total (MiB) | vs Stock @T+75s PSS (RSS) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `stock` | 15 | `1428ms / 261ms` | `2642.29 / 2642.29` | `2783.26 / 2783.26` | `3346.72 / 3346.72` | baseline (`4640.05` RSS) |
| `preload` (`-5`) | 15 | `1543ms / 268ms` | `2488.96 / 2488.96` | `2885.20 / 2885.20` | `3239.91 / 3239.91` | `-3.2%` (`4533.73` RSS) |
| `fireblood` (full) | 9 | `1546ms / 261ms` | `1793.20 / 1878.51` | `1851.71 / 2096.54` | **`1736.88 / 2080.31`** | **`-48.1%` (`-1609.84 MiB` PSS / `-2024.61 MiB` RSS)** |

*`Total` reports `PSS + SwapPss` honestly (`SwapPss=343.44 MiB` at T+75s for `fireblood`, so `Total` is still **`-37.8%` / `-1266.41 MiB`** below stock). At T+75s in `fireblood`, 8 of 9 processes totaled `279.17 MiB` PSS (`parent` `110.38 MiB` + `281.44 MiB` SwapPss); the remaining `1457.71 MiB` (`SwapPss=0.00 MiB`, down from `2702.17 MiB` in stock!) was the single active `tab-isolated` process playing all 20 same-origin `127.0.0.1` YouTube iframe embeds.*

## ELF Interposition Transparency
`waterfox-bin` links `mozjemalloc` statically with `BIND_NOW`, so `libxul.so` keeps its internal heap on `mozjemalloc` (zero cross-allocator frees). `libbloodalloc.so` intercepts dynamic libc allocations in helper binaries/Python/workloads **and** tunes Gecko's static `mozjemalloc` safely via weak symbol `moz_set_max_dirty_page_modifier`.
