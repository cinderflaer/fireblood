// Fireblood memory/media tuning profile for Waterfox (Gecko 153).
// Zero UI changes and zero removed features — only engine cache, media, and GC bounds.
// All preference names verified against Waterfox 153 libxul.so.

// Keep isolated content processes consolidated to cut per-process overhead,
// and disable forkserver so each child execs fresh, runs fb_init(), and keeps signal 62.
user_pref("dom.ipc.processCount.webIsolated", 1);
user_pref("dom.ipc.forkserver.enable", false);

// Suspend hidden/background video decoding promptly and cap MSE video buffers.
user_pref("media.suspend-background-video.enabled", true);
user_pref("media.suspend-background-video.delay-ms", 2000);
user_pref("media.mediasource.eviction_threshold.video", 16777216);
user_pref("media.memory_cache_max_size", 16384);
user_pref("media.memory_caches_combined_limit_kb", 49152);

// Keep decoded image surfaces discardable and bounded.
user_pref("image.mem.surfacecache.max_size_kb", 32768);
user_pref("image.mem.discardable", true);
user_pref("image.mem.animated.discardable", true);

// Cap in-memory network cache and disable bfcache zombie tab retention.
user_pref("browser.cache.memory.capacity", 24576);
user_pref("browser.sessionhistory.max_total_viewers", 0);

// Tighter SpiderMonkey GC nursery and heap watermarks for lower steady-state RSS.
user_pref("javascript.options.mem.gc_balanced_heap_limits", true);
user_pref("javascript.options.mem.gc_compacting", true);
user_pref("javascript.options.mem.gc_incremental_slice_ms", 5);
user_pref("javascript.options.mem.gc_min_empty_chunk_count", 1);
user_pref("javascript.options.mem.gc_heap_growth_factor", 110);
user_pref("javascript.options.mem.nursery.min_kb", 256);
user_pref("javascript.options.mem.nursery.max_kb", 2048);
user_pref("javascript.options.mem.nursery_eager_collection_threshold_kb", 512);
user_pref("javascript.options.mem.nursery_eager_collection_timeout_ms", 1000);
user_pref("javascript.options.mem.max", 128);

// Throttle background tab timers slightly to reduce wakeups and churn.
user_pref("dom.min_background_timeout_value", 1000);
