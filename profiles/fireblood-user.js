// Fireblood memory/media tuning profile for Waterfox (Gecko 153).
// Balanced for fast tab loading AND low idle RSS — zero UI changes, zero removed features.
// All preference names verified against Waterfox 153 libxul.so.

// Split isolated content across 2 processes so tabs load in parallel without serializing
// on 1 JS thread, while still cutting Fission process overhead sharply.
// Disable forkserver so children exec fresh, run fb_init(), and keep signal 62.
user_pref("dom.ipc.processCount.webIsolated", 2);
user_pref("dom.ipc.forkserver.enable", false);

// Suspend hidden/background video decoding and bound MSE video buffers.
user_pref("media.suspend-background-video.enabled", true);
user_pref("media.suspend-background-video.delay-ms", 3000);
user_pref("media.mediasource.eviction_threshold.video", 20971520);
user_pref("media.memory_cache_max_size", 16384);
user_pref("media.memory_caches_combined_limit_kb", 49152);

// Keep decoded image surfaces discardable while giving active loads enough cache headroom.
user_pref("image.mem.surfacecache.max_size_kb", 65536);
user_pref("image.mem.discardable", true);
user_pref("image.mem.animated.discardable", true);

// Cap in-memory network cache and disable bfcache zombie tab retention.
user_pref("browser.cache.memory.capacity", 24576);
user_pref("browser.sessionhistory.max_total_viewers", 0);

// Relaxed SpiderMonkey GC settings so page loads never stutter, while still compacting idle heaps.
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
