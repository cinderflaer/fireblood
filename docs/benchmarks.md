# Benchmarks & Verification

All numbers in this document are copied directly from verified measurements in [README.md](../README.md) (Linux `x86_64`, Gecko 153). No fabricated or extrapolated figures are included.

## Honest Accounting: `PSS` vs `RSS` vs `SwapPss`

Memory reclaimers that only report `RSS` can hide swapped pages or double-count shared libraries (`libxul.so`). Fireblood tracks every process via `/proc/<pid>/smaps_rollup` and reports:

- **`PSS` (Proportional Set Size):** private RAM + shared pages divided by sharing count. True physical RAM footprint.
- **`RSS` (Resident Set Size):** total resident pages including full shared mappings (overcounts across Fission processes).
- **`Anon`:** anonymous resident heap/data pages.
- **`SwapPss`:** proportional swapped/compressed pages (e.g., zram).
- **`Total` (`PSS + SwapPss`):** honest total footprint including swapped pages — never hides memory moved out of RAM.

## Reproducible Commands (`tools/` & `tests/torture/`)

All benchmark and smoke harnesses are Pure Blood `v0.0.24`:

```sh
# Build all binaries and run Stage 3 smoke ladder (3a..3e)
./target/fireblood-tool build all
./target/fireblood-tool smoke

# Individual allocator spike & exit-stats checks
LD_PRELOAD=./target/libbloodalloc.so FIREBLOOD_DIRTY_BUDGET_KB=256 ./target/fireblood-tool smoke-spike --mb 100
LD_PRELOAD=./target/libbloodalloc.so FIREBLOOD_STATS_ON_EXIT=1 ./target/fireblood-tool smoke-stats --mb 16

# 16-thread + concurrent fork() allocator torture test
LD_PRELOAD=./target/libbloodalloc.so ./target/fireblood-torture
LD_PRELOAD=./target/libbloodalloc.so ./target/fireblood-torture --quick   # 500 ops/thread, 8 forks, 64 MiB

# Isolated Gecko browser benchmark (10 deterministic tabs via loopback HTTP server)
./target/fireblood-tool bench-browser --headless
./target/fireblood-tool bench-browser --gui

# Real GUI 20-tab YouTube embed benchmark (VA-API)
./target/fireblood-tool bench-youtube20 --tabs 20
./target/fireblood-tool bench-youtube20 --dry-run

# Live process-tree smaps_rollup sampler (JSON)
./target/fireblood-tool tree-sample <PID>
```

### Smoke Ladder (`fireblood-tool smoke`)
- **`[3a]`** `LD_PRELOAD=libbloodalloc.so ls -la` exits `0` with non-empty output.
- **`[3b]`** 100 MiB spike & RSS reclamation + `SIGUSR2` check via `smoke-spike --mb 100`.
- **`[3c]`** `FIREBLOOD_STATS_ON_EXIT=1` emits allocation telemetry to `stderr`.
- **`[3d]`** `LD_PRELOAD=libbloodalloc.so fireblood-torture` passes with zero byte-pattern failures.
- **`[3e]`** Safety check: `fireblood-d --once --root-pid <sleep_pid> --match sleep --purge-arenas --madvise-cold` must **not** signal an unpreloaded `sleep` process.

## Verified Results (Linux `x86_64`, Gecko 153)

### Stage 1–3 — Tests, Microbenchmarks, Torture & `smart-pageout`

- **Workspace Blood `v0.0.24` gates:** `blood check` OK, `blood lint` `0` findings, `blood test --release` **`33/33` passed (`refused=0`)**.
- **Microbenchmarks (`feat/alloc` `%fs:0x10` TCache):**
  - `fixed_64B`: `132.07 Mops/s` (`7.6 ns/op`, glibc `212.82 Mops/s`).
  - `small_mix`: `115.28 Mops/s` (`8.7 ns/op`, glibc `198.32 Mops/s`).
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

Source: `results/youtube20-20261226-223240/summary.{tsv,json}`. Both `preload` and `fireblood` use `FIREBLOOD_MOZ_DIRTY_MODIFIER=-6`; `fireblood` additionally uses `FIREBLOOD_SIGUSR2_ADVISE=smart-pageout`, `--target-mb 500`, `--grace-secs 15`, `--busy-ticks 0`, `--cooldown-secs 6`, `--arm-wait-secs 2`, `--reap-parent`, `profiles/fireblood-user.js`, and the Fireblood red theme.

| Config | Procs | Ready / Playing (T+20s -> T+45s -> T+75s) | Playing Med / p95 (T+75s) | T+20s PSS / Total (MiB) | T+45s PSS / Total (MiB) | T+75s PSS / Total (MiB) | vs Stock @T+75s PSS (RSS) |
| --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: |
| `stock` | 15 | `18/1 -> 20/19 -> 20/20` | `33.4s / 45.9s` | `2413.32 / 2413.32` | `2459.66 / 2459.66` | `3113.02 / 3113.02` | baseline (`4427.94` RSS) |
| `preload` (`-6`) | 15 | `20/3 -> 20/20 -> 20/20` | `26.8s / 39.4s` | `2264.55 / 2264.55` | `3186.30 / 3186.30` | `3468.56 / 3468.56` | `+11.4%` (`4784.94` RSS) |
| **`fireblood`** (full) | 12 | **`20/4 -> 20/20 -> 20/20`** | **`30.8s / 43.0s`** | **`1424.96 / 1775.84`** | **`1197.42 / 2087.18`** | **`1167.90 / 2156.61`** | **`-62.5%` (`-1945.12 MiB` PSS / `-2183.50 MiB` RSS)** |

At T+75s for `fireblood`: `SwapPss=988.70 MiB`, `Anon=1058.70 MiB`, so `Total` (`PSS + SwapPss`) is **`-30.7%` (`-956.41 MiB`)** below stock `3113.02 MiB`. The post-peak daemon trough (tick 27/35, `raw_min_pss_mib=506.3`) reached **`537.0 MiB` PSS** (`434.7 MiB` Anon, `1620.1 MiB` RSS, `1593.1 MiB` SwapPss, `2130.1 MiB` Total) with zero crashes and `0` player errors. Per-role breakdown at T+75s: `parent` `93.21 MiB` PSS (`242.89 MiB` SwapPss), 20-tab `tab-isolated` `841.70 MiB` PSS (`651.84 MiB` SwapPss, vs `2458.51 MiB` stock), remaining 10 processes `232.99 MiB` PSS.
