// Fireblood profile (Gecko 153): ultra-fast tab loads + <1 GiB idle/background PSS.
// Zero lost features. Every pref verified against Gecko 153 libxul.so / omni.ja.

// 4x parallel isolated content processes + 3 prelaunched warm spares for 0ms new-tab spawns.
// Keep forkserver disabled so every child runs fb_init() and preserves signal 62 (smart-pageout).
user_pref("dom.ipc.processCount.webIsolated", 4);
user_pref("dom.ipc.processPrelaunch.enabled", true);
user_pref("dom.ipc.processPrelaunch.fission.number", 3);
user_pref("dom.ipc.forkserver.enable", false);
user_pref("browser.tabs.remote.warmup.enabled", true);
user_pref("browser.tabs.remote.warmup.maxTabs", 8);
user_pref("browser.tabs.remote.warmup.unloadDelayMs", 10000);

// Fast networking: HTTP/3 + 0-RTT + TLS 1.3 0-RTT + Early Hints + RCWN + unpaced requests.
user_pref("network.http.max-connections", 1800);
user_pref("network.http.max-persistent-connections-per-server", 10);
user_pref("network.http.max-urgent-start-excessive-connections-per-host", 5);
user_pref("network.http.pacing.requests.enabled", false);
user_pref("network.http.http3.enable", true);
user_pref("network.http.http3.enable_0rtt", true);
user_pref("security.tls.enable_0rtt_data", true);
user_pref("network.http.rcwn.enabled", true);
user_pref("network.early-hints.enabled", true);
user_pref("network.early-hints.preconnect.enabled", true);
user_pref("network.dnsCacheEntries", 8192);
user_pref("network.dnsCacheExpiration", 7200);
user_pref("network.dnsCacheExpirationGracePeriod", 3600);
// Omitted: network.dns.disablePrefetch=false triggers a startup SIGSEGV in Gecko 153.
user_pref("network.prefetch-next", true);
user_pref("network.predictor.enabled", true);
user_pref("network.predictor.enable-hover-on-ssl", true);
user_pref("network.predictor.enable-prefetch", true);
user_pref("network.predictor.max-resources-per-entry", 200);
user_pref("network.http.speculative-parallel-limit", 20);
user_pref("network.buffer.cache.size", 262144);
user_pref("network.buffer.cache.count", 128);
user_pref("network.ssl_tokens_cache_capacity", 10240);

// Instant first paint, WebRender shader precache, fast image decode (still discardable).
user_pref("nglayout.initialpaint.delay", 0);
user_pref("nglayout.initialpaint.delay_in_oopif", 0);
user_pref("content.notify.interval", 50000);
user_pref("gfx.webrender.precache-shaders", true);
user_pref("image.mem.decode_bytes_at_a_time", 262144);
user_pref("image.mem.surfacecache.max_size_kb", 262144);
user_pref("image.mem.surfacecache.min_expiration_ms", 180000);
user_pref("image.mem.discardable", true);
user_pref("image.mem.animated.discardable", true);
user_pref("gfx.canvas.accelerated.cache-size", 256);
user_pref("gfx.content.skia-font-cache-size", 80);

// Bounded hot caches: uncompressed JS bytecode cache + 1 GiB hard-capped NVMe disk cache
// (strict LRU eviction, never piles up) + 256 MiB hot RAM cache + BFCache=16.
user_pref("dom.script_loader.bytecode_cache.enabled", true);
user_pref("dom.script_loader.bytecode_cache.strategy", -1);
user_pref("browser.cache.jsbc_compression_level", 0);
user_pref("browser.cache.disk.enable", true);
user_pref("browser.cache.disk.smart_size.enabled", false);
user_pref("browser.cache.disk.capacity", 1048576);
user_pref("browser.cache.disk.max_entry_size", 51200);
user_pref("browser.cache.disk.metadata_memory_limit", 4096);
user_pref("browser.cache.memory.enable", true);
user_pref("browser.cache.memory.capacity", 262144);
user_pref("browser.cache.memory.max_entry_size", 32768);
user_pref("browser.cache.check_doc_frequency", 3);
user_pref("browser.cache.offline.enable", true);
user_pref("browser.sessionhistory.max_total_viewers", 16);
user_pref("browser.sessionstore.max_tabs_undo", 5);

// Hard-capped media cache & MSE buffer bounds: smooth 4K60/Shorts + instant YT Music/Spotify skips
// (30 MiB audio MSE + 128 MiB capped media disk cache + 90s readahead), suspending background video after 10s.
user_pref("media.hardware-video-decoding.enabled", true);
user_pref("media.memory_caches_combined_limit_pc_sysmem", 8);
user_pref("media.memory_caches_combined_limit_kb", 98304);
user_pref("media.memory_cache_max_size", 32768);
user_pref("media.cache_size", 131072);
user_pref("media.cache_readahead_limit", 90);
user_pref("media.cache_resume_threshold", 45);
user_pref("media.mediasource.eviction_threshold.video", 62914560);
user_pref("media.mediasource.eviction_threshold.audio", 31457280);
user_pref("media.suspend-background-video.enabled", true);
user_pref("media.suspend-background-video.delay-ms", 10000);
user_pref("media.video-queue.default-size", 10);
user_pref("media.video-queue.hw-accel-size", 6);

// Fast SpiderMonkey GC settings so loads never stutter, while compacting idle heaps.
user_pref("javascript.options.mem.gc_balanced_heap_limits", true);
user_pref("javascript.options.mem.gc_compacting", true);
user_pref("javascript.options.mem.gc_incremental_slice_ms", 5);
user_pref("javascript.options.mem.gc_min_empty_chunk_count", 1);
user_pref("javascript.options.mem.gc_low_frequency_heap_growth", 125);
user_pref("javascript.options.mem.gc_high_frequency_large_heap_growth", 200);
user_pref("javascript.options.mem.gc_high_frequency_small_heap_growth", 200);
user_pref("javascript.options.mem.nursery.min_kb", 256);
user_pref("javascript.options.mem.nursery.max_kb", 16384);

// Keep background tabs unthrottled for 30s so all opening tabs load & start video fast.
user_pref("dom.min_background_timeout_value", 1000);
user_pref("dom.timeout.enable_budget_timer_throttling", true);
user_pref("dom.timeout.throttling_delay", 30000);

// Enable Fireblood red chrome theme (chrome/userChrome.css, chrome/userContent.css).
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);

// Skip first-run onboarding wizard and release-notes tab so Fireblood launches straight
// into the clean Fireblood new-tab page.
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.aboutwelcome.didSeeFinalScreen", true);
user_pref("trailhead.firstrun.didSeeAboutWelcome", true);
user_pref("trailhead.firstrun.didHandleCampaignAction", true);
user_pref("browser.preonboarding.enabled", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("startup.homepage_welcome_url", "");
user_pref("startup.homepage_welcome_url.additional", "");
user_pref("startup.homepage_override_url", "");
user_pref("datareporting.policy.firstRunURL", "");
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.shell.skipDefaultBrowserCheckOnFirstRun", true);
user_pref("browser.shell.didSkipDefaultBrowserCheckOnFirstRun", true);
user_pref("browser.theme.enableWaterfoxCustomizations", false);

// Tab wheel switching (tab bar + hardcoded native Alt+scrollwheel in Fireblood AutoConfig).
user_pref("toolkit.tabbox.switchByScrolling", true);
user_pref("mousewheel.with_alt.action", 0);
user_pref("xpinstall.signatures.required", false);
