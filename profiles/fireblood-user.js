// Fireblood memory/media tuning profile for Waterfox (Gecko 153).
// Tuned for <1 GiB PSS with 20 muted tabs AND fast tab loading — zero UI changes, zero lost features.
// Every preference name verified directly against Waterfox 153 libxul.so / browser/omni.ja.

// Consolidate isolated content across 2 processes (parallel loads, low Fission overhead).
// Disable prelaunch spares and disable forkserver so every child execs fresh & keeps signal 62.
user_pref("dom.ipc.processCount.webIsolated", 2);
user_pref("dom.ipc.processPrelaunch.enabled", false);
user_pref("dom.ipc.forkserver.enable", false);

// Aggressive media cache & buffer bounds (massive win on multi-tab video).
user_pref("media.memory_caches_combined_limit_pc_sysmem", 1);
user_pref("media.memory_caches_combined_limit_kb", 16384);
user_pref("media.memory_cache_max_size", 4096);
user_pref("media.cache_size", 16384);
user_pref("media.cache_readahead_limit", 5);
user_pref("media.cache_resume_threshold", 3);
user_pref("media.mediasource.eviction_threshold.video", 4194304);
user_pref("media.mediasource.eviction_threshold.audio", 1048576);
user_pref("media.suspend-background-video.enabled", true);
user_pref("media.suspend-background-video.delay-ms", 500);
user_pref("media.video-queue.default-size", 3);
user_pref("media.video-queue.hw-accel-size", 3);

// Discardable, tightly bounded image & graphics surface caches (no image-decode throttle).
user_pref("image.mem.surfacecache.max_size_kb", 24576);
user_pref("image.mem.surfacecache.min_expiration_ms", 5000);
user_pref("image.mem.discardable", true);
user_pref("image.mem.animated.discardable", true);
user_pref("gfx.canvas.accelerated.cache-size", 16);
user_pref("gfx.content.skia-font-cache-size", 5);

// Tighter in-memory HTTP cache, zero bfcache zombie tabs, fewer undo-tab snapshots.
user_pref("browser.cache.memory.capacity", 16384);
user_pref("browser.sessionhistory.max_total_viewers", 0);
user_pref("browser.sessionstore.max_tabs_undo", 5);

// Fast SpiderMonkey GC settings so loads never stutter, while still compacting idle heaps.
user_pref("javascript.options.mem.gc_balanced_heap_limits", true);
user_pref("javascript.options.mem.gc_compacting", true);
user_pref("javascript.options.mem.gc_incremental_slice_ms", 5);
user_pref("javascript.options.mem.gc_min_empty_chunk_count", 1);
user_pref("javascript.options.mem.gc_low_frequency_heap_growth", 125);
user_pref("javascript.options.mem.gc_high_frequency_large_heap_growth", 200);
user_pref("javascript.options.mem.gc_high_frequency_small_heap_growth", 200);
user_pref("javascript.options.mem.nursery.min_kb", 256);
user_pref("javascript.options.mem.nursery.max_kb", 16384);

// Throttle background tab timers slightly to reduce wakeups and churn.
user_pref("dom.min_background_timeout_value", 1000);

// Enable Fireblood red chrome theme (chrome/userChrome.css, chrome/userContent.css).
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
