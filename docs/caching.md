# Caching, Prebuffering & Anti-Pileup Hardening

Fireblood pairs multi-tier caching for fast page loads and gapless media skips with hard **v0.1.7 anti-pileup ceilings** so long-lived browser sessions cap disk usage, DOM nodes, and RAM.

## Multi-Tier Cache Stack

```mermaid
flowchart LR
    UI["User Hover / Startup / Music Queue"] --> Child["FirebloodCacheChild.sys.mjs<br/>ring buffer <= 8 &lt;link&gt;, 15s TTL"]
    Child -->|Fireblood:Preconnect| Parent["FirebloodCache.sys.mjs<br/>speculativeConnect + 30m prune"]
    Parent --> Net["HTTP/3 + 0-RTT + Early Hints<br/>RCWN + 8192 DNS entries"]
    Net --> RAM["Hot RAM Cache<br/>256 MiB (32 MiB max entry)"]
    Net --> JSBC["JS Bytecode Cache<br/>compression_level = 0"]
    Net --> Disk["NVMe Disk Cache<br/>1 GiB hard LRU cap (50 MiB max entry)"]
    Net --> Media["Media Disk Cache + MSE + Audio LRU<br/>128 MiB disk / 32 MiB audio-skip LRU / 30 MiB MSE"]
    Child --> BF["BFCache<br/>max_total_viewers = 16"]
```

## Verified Preference Ceilings (`tools/src/profile_assets.blood`)

We verified every preference below against Gecko 153 `libxul.so` and `omni.ja`.

### Disk, RAM & Script Caches

| Preference | Value | Effective Limit / Behavior |
| --- | --- | --- |
| `browser.cache.disk.enable` | `true` | Enable persistent NVMe disk cache. |
| `browser.cache.disk.smart_size.enabled` | `false` | Disable dynamic growth; enforce fixed ceiling. |
| `browser.cache.disk.capacity` | `1048576` | **1 GiB hard LRU cap** (in KiB). Never grows past 1 GiB. |
| `browser.cache.disk.max_entry_size` | `51200` | **50 MiB** max single disk entry. |
| `browser.cache.disk.metadata_memory_limit` | `4096` | **4 MiB** max in-RAM disk-cache index metadata. |
| `browser.cache.memory.enable` | `true` | Keep hot subresources in RAM. |
| `browser.cache.memory.capacity` | `262144` | **256 MiB** hot RAM cache ceiling (in KiB). |
| `browser.cache.memory.max_entry_size` | `32768` | **32 MiB** max single RAM cache entry. |
| `browser.cache.check_doc_frequency` | `3` | Check document staleness once per session. |
| `browser.cache.offline.enable` | `true` | Keep offline cache enabled. |
| `dom.script_loader.bytecode_cache.enabled` | `true` | Persist compiled SpiderMonkey bytecode. |
| `dom.script_loader.bytecode_cache.strategy` | `-1` | Cache bytecode on first run for repeat navigations. |
| `browser.cache.jsbc_compression_level` | `0` | Store JS bytecode **uncompressed** for zero-CPU parse hits. |
| `browser.sessionhistory.max_total_viewers` | `16` | BFCache retains up to 16 instant Back/Forward pages. |
| `browser.sessionstore.max_tabs_undo` | `5` | Cap closed-tab undo history. |

### Media Cache & MSE Instant-Skip Buffers

| Preference | Value | Effective Limit / Behavior |
| --- | --- | --- |
| `media.hardware-video-decoding.enabled` | `true` | Hardware video decode (VA-API enabled on Linux launcher). |
| `media.cache_size` | `131072` | **128 MiB** hard-capped media disk cache (in KiB). |
| `media.memory_caches_combined_limit_kb` | `98304` | **96 MiB** combined media memory cache cap. |
| `media.memory_caches_combined_limit_pc_sysmem` | `8` | Cap combined media caches at 8% of system RAM. |
| `media.memory_cache_max_size` | `32768` | **32 MiB** max single media memory entry. |
| `media.mediasource.eviction_threshold.audio` | `31457280` | **30 MiB** audio MSE eviction threshold (instant YouTube Music / Spotify skips). |
| `media.mediasource.eviction_threshold.video` | `62914560` | **60 MiB** video MSE eviction threshold (smooth 4K60 / Shorts). |
| `media.cache_readahead_limit` | `90` | 90 s readahead window. |
| `media.cache_resume_threshold` | `45` | Resume buffering below 45 s. |
| `media.suspend-background-video.enabled` | `true` | Suspend background video decoding to save RAM and GPU. |
| `media.suspend-background-video.delay-ms` | `10000` | Suspend after 10 s in background. |
| `media.video-queue.default-size` | `10` | Decoded frame queue (software). |
| `media.video-queue.hw-accel-size` | `6` | Decoded frame queue (hardware-accelerated). |

### Networking, Predictor & Fast Paint

- **Protocols & racing:** `network.http.http3.enable=true`, `network.http.http3.enable_0rtt=true`, `security.tls.enable_0rtt_data=true`, `network.http.rcwn.enabled=true`, `network.http.rcwn.small_resource_size_kb=256`, `network.early-hints.enabled=true`, `network.early-hints.preconnect.enabled=true`, `network.http.pacing.requests.enabled=false`.
- **Connections & buffers:** `max-connections=1800`, `max-persistent-connections-per-server=12`, `speculative-parallel-limit=24`, `network.buffer.cache.size=262144`, `network.buffer.cache.count=128`, `network.ssl_tokens_cache_capacity=10240`.
- **DNS cache:** `dnsCacheEntries=8192`, `dnsCacheExpiration=7200`, `dnsCacheExpirationGracePeriod=3600`.
  - *Note:* We omit `network.dns.disablePrefetch=false` because it triggers a startup `SIGSEGV` in Gecko 153.
- **Gecko Network Predictor:** `network.predictor.enabled=true`, `enable-hover-on-ssl=true`, `enable-prefetch=true`, `max-resources-per-entry=200`, `network.prefetch-next=true`.
- **Paint & images:** `nglayout.initialpaint.delay=5`, `nglayout.initialpaint.delay_in_oopif=5`, `content.notify.interval=25000`, `content.notify.ontimer=true`, `gfx.downloadable_fonts.fallback_delay=0`, `gfx.webrender.precache-shaders=true`, `image.mem.surfacecache.max_size_kb=131072`, `gfx.canvas.accelerated.cache-size=256`, `image.mem.discardable=true`, `image.mem.animated.discardable=true`.
- **Tab warmup & RAM cache:** `browser.cache.memory.capacity=262144` (256 MiB), `browser.tabs.remote.warmup.maxTabs=3` (while keeping `dom.ipc.processCount.webIsolated=2`).
- **SpiderMonkey GC:** `gc_compacting=true`, `gc_balanced_heap_limits=true`, `gc_incremental_slice_ms=5`, `gc_min_empty_chunk_count=0`, nursery `256 KiB .. 8 MiB`.

## Native Modules (`tools/src/gecko_modules.blood`)

`fireblood-tool patch-runtime` injects these `JSWindowActor` modules into `browser/omni.ja` and registers them in `WaterfoxGlue.sys.mjs`.

### `FirebloodCache.sys.mjs` (Parent Process)
- **Fast startup warmup (`STARTUP_WARM_MS = 300`):** warms TLS/QUIC sockets and DNS entries in parallel (`Services.dns.asyncResolve` with `RESOLVE_PRIORITY_MEDIUM | RESOLVE_SPECULATE` alongside `Services.io.speculativeConnect`) for:
  - **Core & media origins (8):** `www.google.com`, `music.youtube.com`, `www.youtube.com`, `open.spotify.com`, `i.ytimg.com`, `i.scdn.co`, `spclient.wg.spotify.com`, `lh3.googleusercontent.com`.
  - **GitHub critical origins (6):** `github.com`, `github.githubassets.com`, `avatars.githubusercontent.com`, `api.github.com`, `raw.githubusercontent.com`, `objects.githubusercontent.com`.
  - **Gemini critical origins (8):** `gemini.google.com`, `www.gstatic.com`, `fonts.gstatic.com`, `fonts.googleapis.com`, `ogs.google.com`, `apis.google.com`, `waa-pa.clients6.google.com`, `content-push.googleapis.com`.
  - **Top 10 Places frecency origins:** queried from `moz_origins` (`WHERE frecency > 0 AND prefix = 'https://' ORDER BY frecency DESC LIMIT 10`).
- **Batched IPC preconnect:** `Fireblood:Preconnect` and `Fireblood:WarmSiteOrigins` accept up to **12** origins per message (`origins.slice(0, 12)`) so `DOMWindowCreated` bursts for GitHub and Gemini are never truncated.
- **Periodic refresh (`REFRESH_WARM_MS = 180000`):** re-warms origins every 3 minutes using one `nsITimer` (cancelled on `quit-application`).

### `FirebloodCacheChild.sys.mjs` (Content Process)
Keeps long-lived tabs (GitHub, Gemini, YouTube Music, Spotify, web apps) fast while capping DOM nodes, JS `Set`s, and audio chunks:

- **Zero-delay `DOMWindowCreated` preconnect bursts (GitHub & Gemini):** immediately bursts batched `Fireblood:Preconnect` requests before HTML finishes parsing:
  - **GitHub (`github.com`, `*.github.com`):** `github.githubassets.com`, `avatars.githubusercontent.com`, `api.github.com`, `raw.githubusercontent.com`, `objects.githubusercontent.com`, `user-images.githubusercontent.com` (skips analytics hosts like `collector.github.com`).
  - **Gemini (`gemini.google.com`):** `www.gstatic.com`, `fonts.gstatic.com`, `fonts.googleapis.com`, `lh3.googleusercontent.com`, `ogs.google.com`, `apis.google.com`, `waa-pa.clients6.google.com`, `content-push.googleapis.com`.
- **`window.fetch` stays unwrapped on GitHub & Gemini:** only media hosts (`music.youtube.com`, `open.spotify.com`, `www.youtube.com`) wrap `window.fetch`/`XMLHttpRequest`, avoiding cross-compartment `Cu.exportFunction` overhead and streaming SSE/Turbo interference.
- **Fast hover & idle warm pass (`FAST_SITE_HOVER_DELAY_MS = 20`, `FAST_SITE_WARM_DELAY_MS = 400`):**
  - On GitHub `DOMContentLoaded` (400 ms delay, cancelled on `pagehide`/`didDestroy`), prefetches up to **3** safe repo nav tabs (`nav[aria-label='Repository'] a[href], a[data-tab-item]`), excluding `UNSAFE_URL_RE` and `GITHUB_UNSAFE_RE` (`/settings`, `/new`, `/edit`, `/delete`, `/archive/`, `/releases/download/`, `/raw/`, `/blob/`, `/login`, `/logout`).
  - On Gemini `DOMContentLoaded`, re-warms critical origins and preconnects discovered `gstatic.com` / `googleapis.com` resource origins from `performance.getEntriesByType("resource")` without prefetching RPC endpoints.
- **Bounded audio-skip LRU cache (`DOMWindowCreated` hook on `music.youtube.com`, `open.spotify.com`, `www.youtube.com`):** wraps `fetch` and `XMLHttpRequest` via `Cu.exportFunction` and content-compartment `Response`/`Uint8Array` constructors (zero CSP violations). Caches `POST /youtubei/v1/player` responses (max `16` tracks, `512 KiB` cap, 10-min TTL) and initial audio segments from `googlevideo.com/videoplayback` and Spotify audio CDNs (hard ceiling **`32 MiB`** / `48` chunks / `2 MiB` max chunk / 15-min TTL), plus background pre-warming of the next queued track on YouTube Music. Clears all maps on `pagehide` and `didDestroy`.

| Bound | Constant | Behavior |
| --- | --- | --- |
| Active `<link rel="prefetch">` nodes | `MAX_ACTIVE_LINKS = 8` | Ring buffer (`_linkRing`) evicts and removes the oldest node before inserting a 9th. |
| Link DOM TTL | `LINK_TTL_MS = 15000` | The next prefetch prunes nodes older than 15 s or disconnected from DOM. |
| Prefetch dedup set | `MAX_PREFETCH_SET = 32` | Caps at 32 URLs per rotation window; skips unsafe URLs (`UNSAFE_URL_RE`, plus `GITHUB_UNSAFE_RE` on GitHub). |
| Preconnect dedup set | `MAX_PRECONNECT_SET = 48` | Caps at 48 origins per rotation window. |
| Rotation / reset interval | `RESET_INTERVAL_MS = 300000` | Clears `_prefetched`, `_preconnected`, and force-prunes `_linkRing` every 5 minutes. |
| Teardown | `pagehide` / `didDestroy` | Clears `_hoverTimer`, `_musicTimer`, and `_fastSiteTimer`, removes injected `<link>` elements, and empties all sets/caches (on BFCache `pagehide`, pauses timers only). |

**Hover preconnect/prefetch:** on `pointerover` over an interactive `https://` element, waits `20 ms` on GitHub/Gemini (`45 ms` default, debounced via `_hoverTimer`), sends `Fireblood:Preconnect` to the parent for the origin, and inserts a ring-buffered `<link rel="prefetch">` for safe same-origin links.

**YouTube Music & Spotify instant-skip prebuffering:** on `DOMContentLoaded` for `music.youtube.com` and `open.spotify.com`, runs `_warmMusicQueue(doc)` after 2.5 s and every 15 s:
- Scans the last 25 `performance.getEntriesByType("resource")` entries for `googlevideo.com`, `scdn.co`, `spotify`, and `akamaized.net` origins and preconnects them.
- On `music.youtube.com`: finds `ytmusic-player-queue-item[selected]` and prefetches artwork plus `watch?v=` links for the next **2** queue tracks.
- On `open.spotify.com`: preconnects `https://audio-ak-spotify-com.akamaized.net` and `https://i.scdn.co`, and prefetches artwork for up to **4** visible queue/tracklist images.

## Orphaned Session Cleanup (`fireblood-mcp`)

On each `prepare_ephemeral_profile()` call, `fireblood-mcp` (`mcp/src/profile.blood`) runs `sweep_stale_sessions()` against `$XDG_RUNTIME_DIR/fireblood-mcp/` (or `$TEMP/fireblood-mcp/` / `/tmp/fireblood-mcp/`). It parses `sess-<pid>-<seq>` directory names and probes the owning PID with `kill(pid, 0)`; it deletes directories left behind by crashed or `SIGKILL`ed MCP processes before creating the new session directory.
