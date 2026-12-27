# Fireblood Architecture

Fireblood reduces Gecko/Fission memory pressure and improves navigation responsiveness without maintaining a forked C++ browser tree. It layers a Pure-Blood `v0.0.24` allocator, a closed-loop memory reaper, a Pure-Blood runtime patcher, and a zero-dependency MCP server directly over stock Gecko binaries.

## Workspace Layout

Five packages are declared in `workspace.blood`, plus `win/` for Windows `x64`:

| Package | Path | Output Artifact | Purpose |
| --- | --- | --- | --- |
| `fireblood_alloc` | `alloc/` | `target/libbloodalloc.so` | Drop-in `x86-64-v3` libc allocator (`42,816 B` stripped), weak `mozjemalloc` tuner, async-signal-safe `smart-pageout` handler. |
| `fireblood_daemon` | `daemon/` | `target/fireblood` (`fireblood-d`) | Unified single-binary launcher (embeds `libbloodalloc.so` + profile/theme assets via `assets_blob.ll`), profile importer, and two-phase soft-dirty reaper daemon. |
| `fireblood_win` | `win/` | `dist/win/fireblood.exe` | Windows `x64` launcher, Win32 working-set reaper targeting Windows Memory Compression, and Firefox/Waterfox profile importer. |
| `fireblood_tools` | `tools/` | `target/fireblood-tool` | Pure-Blood build orchestrator, LLVM IR rewriter, embedded asset generator, `ZIP_STORED` `omni.ja` patcher, smoke suite, and benchmark harness. |
| `fireblood_mcp` | `mcp/` | `target/fireblood-mcp` | Code-Mode Browser-Use MCP server over JSON-RPC 2.0 stdio speaking Marionette v3 directly over TCP. |
| `fireblood_torture` | `tests/torture/` | `target/fireblood-torture` | 16-thread + concurrent `fork()` allocator integrity and `/proc/self/smaps_rollup` reclamation verifier. |

## System Overview (Linux `x86_64`)

```mermaid
flowchart TD
    FB["fireblood (single binary)<br/>daemon/src/launcher.blood"] -->|extracts to XDG_RUNTIME_DIR/fireblood/&lt;hash&gt;| SO["libbloodalloc.so<br/>(42,816 B, x86-64-v3)"]
    FB -->|seeds ~/.fireblood/default| PROF["user.js + chrome/userChrome.css<br/>userContent.css + fireblood-logo.svg"]
    FB -->|fork + exec with LD_PRELOAD| GECKO["Gecko/Fission Parent<br/>(dom.ipc.forkserver.enable=false)"]
    GECKO -->|spawns children| KIDS["Isolated Web Content / WebExt / RDD / Utility / Socket"]
    SO -.->|weak symbol hook| MOZ["moz_set_max_dirty_page_modifier(-6)"]
    SO -.->|intercepts dynamic libc| HEAP["Helper / Python / non-libxul allocations"]
    FB -->|fork| D["fireblood-d closed-loop reaper<br/>daemon/src/main.blood"]
    D -->|Phase 1: clear_refs=4| K["Linux Kernel PTE Soft-Dirty (bit 55)"]
    D -->|Phase 2: pidfd_send_signal(62)| KIDS
    D -.->|optional --reap-parent| GECKO
    KIDS -->|fb_sigusr2_handler| SO2["fb_sigusr2_self_advise(22)<br/>MADV_PAGEOUT on cold runs only"]
```

## 1. Drop-In Allocator (`alloc/` — `fireblood_alloc`)

Compiled via `--emit ir` -> `fireblood-tool rewrite-alloc-ir` -> `llvm-link` with `alloc/abi_rt.ll` -> `opt -passes=default<O3> -mcpu=x86-64-v3` -> `clang -shared` -> `strip --strip-unneeded`.

### Zero-Dependency ABI Surface
Filtered through `alloc/libbloodalloc.ver`, `libbloodalloc.so` exports the 10 standard allocator entrypoints:
- `malloc`, `calloc`, `realloc`, `free`
- `posix_memalign`, `aligned_alloc`, `memalign`, `valloc`
- `malloc_usable_size`, `cfree`

The build enforces via `nm -D -u` (`tools/src/builder.blood`) that the resulting shared library has **zero** undefined imports for `malloc`/`calloc`/`realloc`/`free`/`posix_memalign`/`aligned_alloc`/`memalign`/`valloc`, `pthread_*`, or `__blood_*`. All mutable global state lives in a single 4 KiB-aligned 64 KiB `.bss` block (`@fb_state_bss` in `alloc/abi_rt.ll`).

### Size Classes & Reclamation Policy (`alloc/src/size_class.blood`)
- **Small (`16 B .. 16,384 B`, 64 classes):** 16 B minimum alignment. Classes `0..7` step by 16 B (`16..128 B`); classes `8..63` use 8 linear sub-steps per power-of-2 octave (`<= 12.5%` waste for `>= 112 B`). Backed by 64 KiB-aligned spans (`128 B` header; slots `>= 4096 B` start at offset `4096` for page alignment).
- **Medium (`16,385 B .. 2,097,152 B`):** 4 KiB page-granular coalescing runs across 8 sharded arenas.
- **Large (`> 2,097,152 B` or `align > 4096 B`):** direct `mmap`, immediate `munmap` on `free`.
- **Dirty budget:** aggressive `MADV_DONTNEED` reclamation controlled by `FIREBLOOD_DIRTY_BUDGET_KB` (fallback `WATERBLOOD_DIRTY_BUDGET_KB`, default `256`).

### 1-Cycle `%fs:0x10` Direct-Mapped TCache (`alloc/src/tcache.blood`)
Instead of declaring `PT_TLS` segments (which can recurse into `malloc` or fail under early `LD_PRELOAD`), `fb_tls_self()` reads the glibc `x86_64` TCB self-pointer directly from `%fs:0x10` (`addrspace(257)` offset `16`) in 1 cycle with zero syscalls.
- Owned by the initializing thread (`ABI_FAST_TCB`); non-owner threads hash cleanly to their arena via `(fb_tls_self() >> 6) & 7`.
- Hard-capped at **64 KiB total** (`TCACHE_MAX_BYTES = 65536`) across the 32 hottest small classes (`16 B .. 2048 B`, `2..16` slots per class, max `2048 B` per class).
- **Fork safety (`alloc/src/sync.blood`):** `fb_atfork_prepare` locks all arenas; `fb_atfork_parent` unlocks them; `fb_atfork_child` resets locks, increments `ABI_FORK_GEN`, and zeroes the 1024-byte TCache block if a non-owner thread called `fork()` mid-mutation.

### ELF Interposition Transparency & `moz_set_max_dirty_page_modifier`
Gecko links `mozjemalloc` statically with `BIND_NOW`. As a result, `libxul.so` keeps its internal heap on `mozjemalloc`, so there are **zero cross-allocator frees**. `libbloodalloc.so`:
1. Intercepts dynamic libc allocations in helper binaries, Python workers, and non-`libxul` libraries.
2. Declares `moz_set_max_dirty_page_modifier(i32)` as `extern_weak` in `alloc/abi_rt.ll`. During `fb_init()`, if Gecko exposes that symbol, `fb_try_moz_dirty_modifier` invokes it with `FIREBLOOD_MOZ_DIRTY_MODIFIER` (default `-6`, clamped to `[-16, 0]`, `0` disables). This slashes retained dirty pages inside every Fission process's static `mozjemalloc` without touching C++ code.

### Async-Signal-Safe `smart-pageout` & Read-Only Data Trimming
`fb_sigusr2_handler` is installed on both `SIGUSR2` (`12`) and `SIGRTMAX-2` (`62`, `SigCgt` bit `61`). Using strictly raw Linux `x86_64` syscalls (`openat`, `read`, `pread64`, `madvise`, `close`) and `<= 1 KiB` of stack buffers (`512 B` maps line buffer + `512 B` pagemap chunk buffer):
- **Mode (`FIREBLOOD_SIGUSR2_ADVISE`):** `off` (`0`), `cold` (`20`, `MADV_COLD`), `pageout` (`21`, `MADV_PAGEOUT`), or `smart-pageout` (`22`).
- **`smart-pageout` (`22`):** scans `/proc/self/pagemap` in 64-entry chunks for anonymous `rw-p` `00:00 0` VMAs `>= 16 KiB` (strictly skipping `[stack]`, `[vdso]`, `[vvar]`, `[rsp - 2 MiB, rsp + 2 MiB]`, and `fb_state_bss`). Calls `MADV_PAGEOUT (21)` **only** on contiguous runs where `PRESENT (bit 63) == 1 && SOFT_DIRTY (bit 55) == 0`, leaving actively touched pages resident in RAM.
- **Zero-swap read-only file trim (`FIREBLOOD_ADVISE_RO_FILE`):** enabled by default (`1`) in `env_stats.blood`, overridden to `0` by the standalone launcher (`daemon/src/launcher.blood`). When active in `smart-pageout` mode, calls `MADV_DONTNEED (4)` on `r--p` file-backed VMAs `>= 256 KiB` matching a strict allowlist (`.ja`, `.ttf`, `.otf`, `.ttc`, `.pak`, `.dat`, `.woff2`, `locale-archive`) — never `.so` binaries or `PT_GNU_RELRO` mappings.

### Allocator Environment Variables (`alloc/src/env_stats.blood`)

| Variable | Default | Description |
| --- | --- | --- |
| `FIREBLOOD_DIRTY_BUDGET_KB` | `256` | Dirty-page budget before `MADV_DONTNEED` purge (legacy fallback: `WATERBLOOD_DIRTY_BUDGET_KB`). |
| `FIREBLOOD_MOZ_DIRTY_MODIFIER` | `-6` | Value passed to weak `moz_set_max_dirty_page_modifier` (clamped `-16..0`; `0` disables). |
| `FIREBLOOD_SIGUSR2_ADVISE` | `off` | Self-advise mode inside signal handler (`off`, `cold`, `pageout`, `smart-pageout`). Launcher sets `smart-pageout`. |
| `FIREBLOOD_ADVISE_RO_FILE` | `1` (launcher sets `0`) | Allow `MADV_DONTNEED` on strict allowlisted pure read-only data mappings during `smart-pageout`. |
| `FIREBLOOD_STATS_ON_EXIT` | `0` | Print `[fireblood] peak_rss=... reclaimed_bytes=...` to `stderr` on exit (legacy fallback: `WATERBLOOD_STATS_ON_EXIT`). |

## 2. Unified Launcher & Closed-Loop Reaper (`daemon/` — `fireblood_daemon`)

The `fireblood` binary (copied to `fireblood-d`) embeds `libbloodalloc.so`, `profiles/fireblood-user.js`, `userChrome.css`, `userContent.css`, and `fireblood-logo.svg` via `daemon/assets_blob.ll`. On launch it extracts `libbloodalloc.so` content-addressed by 16-char hash into `$XDG_RUNTIME_DIR/fireblood/<hash>/` (fallback `$HOME/.cache/fireblood/<hash>/`), seeds `~/.fireblood/default` (preserving `~/.config/fireblood-tor.pac` if present), sets `dom.ipc.forkserver.enable=false` via `user.js`, spawns Gecko with `LD_PRELOAD`, and forks an attached `fireblood-d` monitor.

### Two-Phase Soft-Dirty State Machine

```mermaid
stateDiagram-v2
    [*] --> IdleCheck
    IdleCheck --> Armed: over_target && cooldown_ready && arm_soft_dirty_tracking(pid)
    Armed --> Wait: now_ms < armed_at_ms + arm_wait_secs * 1000
    Wait --> Wait: still inside settle window
    Wait --> Reclaim: settle window elapsed
    Reclaim --> Cooldown: pidfd_send_signal(62) + optional process_madvise
    Cooldown --> IdleCheck: cooldown_secs elapsed
```

1. **Discovery (`daemon/src/proc.blood`):** walks `/proc`, parses `/proc/<pid>/stat` (handling spaces and nested parentheses inside `(comm)`), reads `/proc/<pid>/smaps_rollup`, and restricts scope to `--root-pid` and descendants via `collect_tree_pids`.
2. **Action ordering:** idle processes first, then largest PSS descending, then PID ascending.
3. **Phase 1 — Arm:** writes `"4\n"` directly via `openat` + `write` to `/proc/<pid>/clear_refs` to clear PTE soft-dirty bit 55 across anonymous pages.
4. **Phase 2 — Reclaim:** after `--arm-wait-secs`, verifies eligibility (`libbloodalloc.so` mapped in `/proc/<pid>/maps` **and** `SigCgt` bit `61` for signal `62`, or bit `11` for `SIGUSR2` `12`), then sends signal via `pidfd_open` + `pidfd_send_signal` (eliminating PID-reuse races; falls back to `kill()` only on `ENOSYS`). Also supports `process_madvise(MADV_COLD | MADV_PAGEOUT)` chunked to `IOV_MAX` (`1024`), reporting `EPERM` gracefully when lacking `CAP_SYS_NICE`.

### Fail-Closed Safety & Playback Protection
- **Real-time process exclusion:** `rdd`, `utility`, and `socket` roles are never signaled or advised when `--match` is unset (`daemon/src/main.blood`), preventing audio/video decoder stutter or dropped network sockets.
- **CPU activity gate:** `--busy-ticks` pauses reclamation when a process exceeds the tick delta per poll window (`0` disables the gate during aggressive `--target-mb` control).
- **Root/parent protection:** the parent UI process is skipped unless `--reap-parent` is explicitly passed, and even then only in a second pass if total PSS remains above `--target-mb`.
- **Fail-closed signal gate:** `can_safely_purge_pid()` refuses to signal any PID missing `libbloodalloc.so` or the matching `SigCgt` bit. Unpreloaded processes are never touched.

### Launcher vs Daemon Defaults

| Flag | `fireblood` launcher default | `fireblood-d` CLI default |
| --- | --- | --- |
| `--target-mb` | `900` | `0` (idle-only) |
| `--interval` | `2` s | `2` s |
| `--grace-secs` | `20` s | `15` s |
| `--cooldown-secs` | `15` s | `6` s |
| `--arm-wait-secs` | `3` s | `2` s |
| `--busy-ticks` | `10` | `0` |
| `--idle-secs` | `8` s | `8` s |
| `--reap-parent` | `false` | `false` |

## 3. Windows Launcher & Working-Set Reaper (`win/` — `fireblood_win`)

Because Windows does not expose Linux `LD_PRELOAD` or `/proc/<pid>/clear_refs`, `win/` uses native Win32 APIs:
- **Process tree discovery:** `CreateToolhelp32Snapshot` filtered to `fireblood-browser.exe` / `fireblood.exe` or `--root-pid` descendants.
- **Telemetry:** `K32GetProcessMemoryInfo` for working set and private bytes, plus CPU time deltas (`IDLE_CPU_MAX_100NS = 500_000`, i.e., 50 ms CPU per 2 s poll window).
- **Reclamation:** `K32EmptyWorkingSet` targeting Windows Memory Compression, prioritizing idle processes and largest working sets descending. Parent UI process is protected unless `--reap-parent` is passed.
- **Profile management:** seeds `%APPDATA%\Fireblood\default` with `assets\fireblood-user.js`, `chrome\userChrome.css`, `chrome\userContent.css`, and `fireblood-logo.svg`, plus optional Waterfox/Firefox profile import (`fireblood import`).
- **Defaults:** `--target-mb 900`, `--grace-secs 20`, `--cooldown-secs 15`, 2000 ms poll interval.

## 4. Pure-Blood Build & Runtime Patcher (`tools/` — `fireblood_tools`)

`fireblood-tool` replaces all legacy Python and shell scripts:
- **`build` / `build-alloc`:** orchestrates `blood build`, `rewrite-alloc-ir`, `llvm-link`, `opt`, `clang`, `strip`, and `nm -D -u` import auditing.
- **`gen-assets`:** embeds `target/libbloodalloc.so` and `profiles/` assets into `daemon/assets_blob.ll` with a 16-char hash.
- **`patch-runtime`:** downloads the pinned upstream Windows Gecko installer (`6.7.5`, SHA-256 verified), extracts it via `7z`, patches `application.ini`, icons (via ImageMagick `magick`), branding strings, `defaults/pref/autoconfig.js`, `mozilla.cfg`, and injects 5 ES modules into `browser/omni.ja`:
  - `FirebloodAltScrollParent.sys.mjs` / `FirebloodAltScrollChild.sys.mjs` (wrap-around `Alt + scrollwheel` tab cycling)
  - `FirebloodCache.sys.mjs` / `FirebloodCacheChild.sys.mjs` (bounded warmup, hover preconnect/prefetch, music queue warming, 30-min cache hygiene)
  - `FirebloodMemory.sys.mjs` (30 s deferred idle observer -> `nsIMemoryReporterManager.minimizeMemoryUsage` after 45 s idle with 180 s cooldown)
- **Startup-ordered `ZIP_STORED` repacking (`tools/src/zip_store.blood`):** records the exact original entry sequence via `7z l -slt` and repacks `omni.ja` and `browser/omni.ja` uncompressed (`method 0`) with IEEE 802.3 CRC-32 so Gecko's fast JAR startup loader stays intact.

## 5. Code-Mode MCP Server (`mcp/` — `fireblood_mcp`)

Single Pure-Blood binary talking JSON-RPC 2.0 over stdio and Marionette v3 over loopback TCP (`std.sys.Net`). See [MCP Guide](mcp-guide.md) for the complete protocol and SDK reference.

## 6. Allocator Torture Suite (`tests/torture/` — `fireblood_torture`)

Exercises `libbloodalloc.so` under heavy concurrency (`16` threads, `4000` ops/thread default, `32` concurrent `fork()`s, sizes `16 B .. 8 MiB`), verifies byte-pattern integrity across `malloc`/`calloc`/`realloc`/`memalign`/`aligned_alloc`/`free`, and validates RSS reclamation via `/proc/self/smaps_rollup` (`--quick` runs `500` ops/thread, `8` forks, `64 MiB` RSS check).
