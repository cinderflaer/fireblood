# Caching, Prebuffering & Anti-Pileup Hardening

Fireblood combines fast multi-tier caching for instant page loads and gapless media skips with strict **v0.1.7 anti-pileup ceilings** so long-lived browser sessions never leak disk space, DOM nodes, or RAM.

## Multi-Tier Cache Stack

```mermaid
flowchart LR
    UI["User Hover / Startup / Music Queue"] --> Child["FirebloodCacheChild.sys.mjs<br/>ring buffer <= 8 &lt;link&gt;, 15s TTL"]
    Child -->|Fireblood:Preconnect| Parent["FirebloodCache.sys.mjs<br/>speculativeConnect + 30m prune"]
    Parent --> Net["HTTP/3 + 0-RTT + Early Hints<br/>RCWN + 8192 DNS entries"]
    Net --> RAM["Hot RAM Cache<br/>96 MiB (16 MiB max entry)"]
    Net --> JSBC["JS Bytecode Cache<br/>compression_level = 0"]
    Net --> Disk["NVMe Disk Cache<br/>1 GiB hard LRU cap (50 MiB max entry)"]
    Net --> Media["Media Disk Cache + MSE<br/>128 MiB disk / 30 MiB audio / 60 MiB video"]
    Child --> BF["BFCache<br/>max_total_viewers = 4"]
```

## Verified Preference Ceilings (`profiles/fireblood-user.js`)

Every preference below is verified against Gecko 153 `libxul.so` / `omni.ja`.

### Disk, RAM & Script Caches

| Preference | Value | Effective Limit / Behavior |
| --- | --- | --- |
| `browser.cache.disk.enable` | `true` | Enable persistent NVMe disk cache. |
| `browser.cache.disk.smart_size.enabled` | `false` | Disable dynamic growth; enforce fixed ceiling. |
| `browser.cache.disk.capacity` | `1048576` | **1 GiB hard LRU cap** (in KiB). Never grows unbounded. |
| `browser.cache.disk.max_entry_size` | `51200` | **50 MiB** max single disk entry. |
| `browser.cache.disk.metadata_memory_limit` | `4096` | **4 MiB** max in-RAM disk-cache index metadata. |
| `browser.cache.memory.enable` | `true` | Keep hot subresources in RAM. |
| `browser.cache.memory.capacity` | `98304` | **96 MiB** hot RAM cache ceiling (in KiB). |
| `browser.cache.memory.max_entry_size` | `16384` | **16 MiB** max single RAM cache entry. |
| `browser.cache.check_doc_frequency` | `3` | Check document staleness automatically once per session. |
| `browser.cache.offline.enable` | `true` | Keep offline cache enabled. |
| `dom.script_loader.bytecode_cache.enabled` | `true` | Persist compiled SpiderMonkey bytecode. |
| `dom.script_loader.bytecode_cache.strategy` | `-1` | Cache aggressively for repeat navigations. |
| `browser.cache.jsbc_compression_level` | `0` | Store JS bytecode **uncompressed** for zero-CPU parse hits. |
| `browser.sessionhistory.max_total_viewers` | `4` | BFCache retains up to 4 instant Back/Forward pages. |
| `browser.sessionstore.max_tabs_undo` | `5` | Cap closed-tab undo history. |

### Media Cache & MSE Instant-Skip Buffers

| Preference | Value | Effective Limit / Behavior |
| --- | --- | --- |
| `media.hardware-video-decoding.enabled` | `true` | Hardware video decode (VA-API enabled on Linux launcher). |
| `media.cache_size` | `131072` | **128 MiB** hard-capped media disk cache (in KiB). |
| `media.memory_caches_combined_limit_kb` | `98304` | **96 MiB** combined media memory cache cap. |
| `media.memory_caches_combined_limit_pc_sysmem` | `8` | Never exceed 8% of system RAM for combined media caches. |
| `media.memory_cache_max_size` | `32768` | **32 MiB** max single media memory entry. |
| `media.mediasource.eviction_threshold.audio` | `31457280` | **30 MiB** audio MSE eviction threshold (instant YouTube Music / Spotify skips). |
| `media.mediasource.eviction_threshold.video` | `62914560` | **60 MiB** video MSE eviction threshold (smooth 4K60 / Shorts). |
| `media.cache_readahead_limit` | `90` | 90 s readahead window. |
| `media.cache_resume_threshold` | `45` | Resume buffering below 45 s. |
| `media.suspend-background-video.enabled` | `true` | Suspend background video decoding to save RAM/GPU. |
| `media.suspend-background-video.delay-ms` | `10000` | Suspend after 10 s in background. |
| `media.video-queue.default-size` | `10` | Decoded frame queue (software). |
| `media.video-queue.hw-accel-size` | `6` | Decoded frame queue (hardware-accelerated). |

### Networking, Predictor & Fast Paint

- **Protocols & racing:** `network.http.http3.enable=true`, `network.http.http3.enable_0rtt=true`, `security.tls.enable_0rtt_data=true`, `network.http.rcwn.enabled=true`, `network.early-hints.enabled=true`, `network.early-hints.preconnect.enabled=true`, `network.http.pacing.requests.enabled=false`.
- **Connections & buffers:** `max-connections=1800`, `max-persistent-connections-per-server=10`, `speculative-parallel-limit=20`, `network.buffer.cache.size=262144`, `network.buffer.cache.count=128`, `network.ssl_tokens_cache_capacity=10240`.
- **DNS cache:** `dnsCacheEntries=8192`, `dnsCacheExpiration=7200`, `dnsCacheExpirationGracePeriod=3600`.
  - *Note:* `network.dns.disablePrefetch=false` is intentionally omitted because it triggers a startup `SIGSEGV` in Gecko 153.
- **Gecko Network Predictor:** `network.predictor.enabled=true`, `enable-hover-on-ssl=true`, `enable-prefetch=true`, `max-resources-per-entry=200`, `network.prefetch-next=true`.
- **Paint & images:** `nglayout.initialpaint.delay=0`, `nglayout.initialpaint.delay_in_oopif=0`, `gfx.webrender.precache-shaders=true`, `image.mem.surfacecache.max_size_kb=32768`, `image.mem.discardable=true`, `image.mem.animated.discardable=true`.
- **SpiderMonkey GC:** `gc_compacting=true`, `gc_balanced_heap_limits=true`, `gc_incremental_slice_ms=5`, `gc_min_empty_chunk_count=1`, nursery `256 KiB .. 16 MiB`.

## Native Modules (`tools/src/gecko_modules.blood`)

Injected into `browser/omni.ja` as `JSWindowActor` modules and registered in `WaterfoxGlue.sys.mjs` during `fireblood-tool patch-runtime`.

### `FirebloodCache.sys.mjs` (Parent Process)
- **Deferred startup warmup (`STARTUP_WARM_MS = 4000`):** waits 4 s after startup so initial UI paint is never delayed, then opens TLS/QUIC connections via `Services.io.speculativeConnect` to:
  - **8 pinned origins:** `www.google.com`, `music.youtube.com`, `www.youtube.com`, `open.spotify.com`, `i.ytimg.com`, `i.scdn.co`, `spclient.wg.spotify.com`, `lh3.googleusercontent.com`.
  - **Top 12 Places frecency origins:** queried from `moz_origins` (`WHERE frecency > 0 AND prefix = 'https://' ORDER BY frecency DESC LIMIT 12`).
- **Periodic refresh (`REFRESH_WARM_MS = 300000`):** re-warms origins every 5 minutes using a single one-shot `nsITimer` (cancelled cleanly on `quit-application`).
- **Automatic 30-minute cache hygiene (`PRUNE_INTERVAL_MS = 1800000`):** every 30 minutes invokes `Services.cache2?.purgeFromMemory?.(Ci.nsICacheStorageService.PURGE_EVERYTHING)` so stale in-memory cache objects are shed without clearing the hot NVMe disk cache.

### `FirebloodCacheChild.sys.mjs` (Content Process)
Designed specifically so long-lived tabs (YouTube Music, Spotify, web apps) never accumulate leaked `<link rel="prefetch">` DOM nodes or unbounded JS `Set`s.

| Bound | Constant | Behavior |
| --- | --- | --- |
| Active `<link rel="prefetch">` nodes | `MAX_ACTIVE_LINKS = 8` | Ring buffer (`_linkRing`); oldest node is evicted and `.remove()`d before inserting a 9th. |
| Link DOM TTL | `LINK_TTL_MS = 15000` | Nodes older than 15 s (or disconnected) are pruned automatically on the next prefetch. |
| Prefetch dedup set | `MAX_PREFETCH_SET = 24` | Capped at 24 URLs per rotation window; skips URLs containing `logout`, `signout`, or `delete`. |
| Preconnect dedup set | `MAX_PRECONNECT_SET = 32` | Capped at 32 origins per rotation window. |
| Rotation / reset interval | `RESET_INTERVAL_MS = 300000` | Clears `_prefetched`, `_preconnected`, and force-prunes `_linkRing` every 5 minutes. |
| Teardown | `pagehide` / `didDestroy` | Clears `_hoverTimer` and `_musicTimer`, removes all injected `<link>` elements, and empties both sets. |

**Hover preconnect/prefetch:** on `pointerover` over an `https://` anchor, waits 65 ms (debounced via `_hoverTimer`), sends `Fireblood:Preconnect` to the parent for the origin, and inserts a ring-buffered `<link rel="prefetch">` for same-origin links.

**YouTube Music & Spotify instant-skip prebuffering:** on `DOMContentLoaded` for `music.youtube.com` and `open.spotify.com`, runs `_warmMusicQueue(doc)` after 2.5 s and every 15 s:
- Scans the last 25 `performance.getEntriesByType("resource")` entries for `googlevideo.com`, `scdn.co`, `spotify`, and `akamaized.net` origins and preconnects them.
- On `music.youtube.com`: finds the `ytmusic-player-queue-item[selected]` item and prefetches artwork + `watch?v=` links for the next **2** queue tracks.
- On `open.spotify.com`: preconnects `https://audio-ak-spotify-com.akamaized.net` and `https://i.scdn.co`, and prefetches artwork for up to **4** visible queue/tracklist images.

## Orphaned Session Cleanup (`fireblood-mcp`)

On every `prepare_ephemeral_profile()` call, `fireblood-mcp` (`mcp/src/profile.blood`) runs `sweep_stale_sessions()` against `$XDG_RUNTIME_DIR/fireblood-mcp/` (or `$TEMP/fireblood-mcp/` / `/tmp/fireblood-mcp/`). It parses `sess-<pid>-<seq>` directory names and probes the owning PID with `kill(pid, 0)`; directories left behind by crashed or `SIGKILL`ed MCP processes are deleted immediately before creating the new session directory.
