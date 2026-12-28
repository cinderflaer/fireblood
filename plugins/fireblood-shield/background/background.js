(function () {
  "use strict";

  const Shield = globalThis.FirebloodShield;
  if (!Shield) return;

  const DB_NAME = "fireblood-shield-db";
  const DB_VERSION = 1;
  const STORE_NAME = "kv";
  const IDB_KEYS = {
    livePack: "live_pack",
    listMeta: "list_meta",
    lastUpdated: "last_updated"
  };

  const STORAGE_KEYS = {
    settings: "fb_shield_settings",
    stats: "fb_shield_stats"
  };

  const MAX_TAB_LOG = 60;
  const FETCH_TIMEOUT_MS = 20000;
  const AUTO_UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
  const INITIAL_UPDATE_DELAY_MS = 25000;
  const BADGE_COLOR = "#dc1126";
  const MAX_PATTERNS_PER_PACK = 40000;
  const MAX_COSMETIC_GENERIC = 4000;
  const MERGE_YIELD_EVERY = 4000;

  function yieldToEventLoop() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  let settings = Shield.normalizeSettings(Shield.DEFAULT_SETTINGS);
  let corePack = null;
  let activePack = null;
  let engine = null;
  let listMeta = {};
  let lastUpdated = 0;
  let updating = false;
  let updatePromise = null;
  let readyPromise = null;
  let initialUpdateTimer = null;

  const stats = {
    totalBlocked: 0,
    totalCosmetic: 0
  };
  const tabState = new Map();

  let statsFlushTimer = null;

  function scheduleStatsFlush() {
    if (statsFlushTimer) return;
    statsFlushTimer = setTimeout(() => {
      statsFlushTimer = null;
      storageSet({ [STORAGE_KEYS.stats]: stats });
    }, 1000);
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        browser.storage.local.get(keys).then(resolve, () => resolve({}));
      } catch (_) {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    try {
      return browser.storage.local.set(obj).catch(() => {});
    } catch (_) {
      return Promise.resolve();
    }
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
  }

  async function idbGet(key) {
    let db = null;
    try {
      db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      });
    } catch (_) {
      return undefined;
    } finally {
      if (db) {
        try {
          db.close();
        } catch (_) {
          // Ignore
        }
      }
    }
  }

  async function idbSetMany(entries) {
    let db = null;
    try {
      db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        for (const [k, v] of entries) {
          store.put(v, k);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      });
    } catch (_) {
      return false;
    } finally {
      if (db) {
        try {
          db.close();
        } catch (_) {
          // Ignore
        }
      }
    }
  }

  function extractHost(url) {
    if (!url || typeof url !== "string") return "";
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
      return parsed.hostname.toLowerCase();
    } catch (_) {
      return "";
    }
  }

  function isThirdPartyHost(reqHost, initiatorHost) {
    if (!reqHost || !initiatorHost) return false;
    if (reqHost === initiatorHost) return false;
    const reqParts = reqHost.split(".");
    const initParts = initiatorHost.split(".");
    const reqBase = reqParts.length >= 2 ? reqParts.slice(-2).join(".") : reqHost;
    const initBase = initParts.length >= 2 ? initParts.slice(-2).join(".") : initiatorHost;
    return reqBase !== initBase;
  }

  function getOrCreateTab(tabId) {
    let entry = tabState.get(tabId);
    if (!entry) {
      entry = { count: 0, cosmeticCount: 0, log: [], host: "" };
      tabState.set(tabId, entry);
    }
    return entry;
  }

  function updateBadge(tabId) {
    if (tabId == null || tabId < 0) return;
    const entry = tabState.get(tabId);
    const total = entry ? entry.count : 0;
    const text = !settings.enabled ? "OFF" : total > 0 ? (total > 999 ? "999+" : String(total)) : "";
    try {
      browser.browserAction.setBadgeText({ tabId, text });
      browser.browserAction.setBadgeBackgroundColor({
        tabId,
        color: settings.enabled ? BADGE_COLOR : "#4a4957"
      });
    } catch (_) {
      // Ignore
    }
  }

  function refreshAllBadges() {
    for (const tabId of tabState.keys()) {
      updateBadge(tabId);
    }
  }

  function recordBlock(tabId, req, result) {
    stats.totalBlocked += 1;
    scheduleStatsFlush();

    if (tabId == null || tabId < 0) return;
    const entry = getOrCreateTab(tabId);
    entry.count += 1;
    entry.log.unshift({
      url: req.url,
      host: req.host,
      type: req.type || "other",
      category: result.category || "ads",
      rule: result.rule || req.host,
      at: Date.now()
    });
    if (entry.log.length > MAX_TAB_LOG) {
      entry.log.length = MAX_TAB_LOG;
    }
    updateBadge(tabId);
  }

  function rebuildEngine(pack) {
    const target = pack || activePack || corePack;
    if (!target) return null;
    try {
      const next = Shield.buildEngine(target, settings.customRules || "");
      activePack = target;
      engine = next;
      return next;
    } catch (_) {
      return engine;
    }
  }

  async function loadCorePack() {
    try {
      const url = browser.runtime.getURL("rules/shield-core.json");
      const resp = await fetch(url);
      if (!resp.ok) return null;
      return await resp.json();
    } catch (_) {
      return null;
    }
  }

  async function init() {
    const saved = await storageGet([STORAGE_KEYS.settings, STORAGE_KEYS.stats]);
    if (saved[STORAGE_KEYS.settings]) {
      settings = Shield.normalizeSettings(saved[STORAGE_KEYS.settings]);
    }
    if (saved[STORAGE_KEYS.stats]) {
      const s = saved[STORAGE_KEYS.stats];
      if (typeof s.totalBlocked === "number") stats.totalBlocked = s.totalBlocked;
      if (typeof s.totalCosmetic === "number") stats.totalCosmetic = s.totalCosmetic;
    }

    corePack = await loadCorePack();
    if (corePack) {
      rebuildEngine(corePack);
    }

    // Load live-synced mega-pack from IndexedDB asynchronously without delaying startup block readiness.
    Promise.all([
      idbGet(IDB_KEYS.livePack),
      idbGet(IDB_KEYS.listMeta),
      idbGet(IDB_KEYS.lastUpdated)
    ]).then(([livePack, savedMeta, savedUpdated]) => {
      if (savedMeta && typeof savedMeta === "object") {
        listMeta = savedMeta;
      }
      if (typeof savedUpdated === "number") {
        lastUpdated = savedUpdated;
      }
      if (livePack && typeof livePack === "object") {
        rebuildEngine(livePack);
      }
      if (Date.now() - lastUpdated > AUTO_UPDATE_INTERVAL_MS && !initialUpdateTimer) {
        // Defer background refresh so cold start never stalls active webRequest handling.
        initialUpdateTimer = setTimeout(() => {
          initialUpdateTimer = null;
          refreshAllLists().catch(() => {});
        }, INITIAL_UPDATE_DELAY_MS);
      }
    }).catch(() => {});

    return engine;
  }

  function ensureReady() {
    if (!readyPromise) {
      readyPromise = init();
    }
    return readyPromise;
  }

  async function fetchListWithTimeout(url) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => {
          try {
            controller.abort();
          } catch (_) {
            // Ignore
          }
        }, FETCH_TIMEOUT_MS)
      : null;
    try {
      const resp = await fetch(url, {
        method: "GET",
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      return await resp.text();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function addAllToSet(target, items) {
    if (!Array.isArray(items)) return;
    for (let i = 0; i < items.length; i++) {
      const val = items[i];
      if (val) target.add(val);
    }
  }

  async function refreshAllLists() {
    if (updating && updatePromise) {
      return updatePromise;
    }
    updating = true;

    updatePromise = (async () => {
      const disabled = new Set(Array.isArray(settings.disabledLists) ? settings.disabledLists : []);
      const enabledLists = Shield.FILTER_LISTS.filter((list) => !disabled.has(list.id));

      const nextMeta = { ...listMeta };
      const results = [];
      for (const list of enabledLists) {
        try {
          const text = await fetchListWithTimeout(list.url);
          await yieldToEventLoop();
          const parsed = typeof Shield.parseListTextAsync === "function"
            ? await Shield.parseListTextAsync(text, list.format, list.category, 5000)
            : Shield.parseListText(text, list.format, list.category);
          const count =
            (parsed.blockDomains ? parsed.blockDomains.length : 0) +
            (parsed.allowDomains ? parsed.allowDomains.length : 0) +
            (parsed.patterns ? parsed.patterns.length : 0) +
            (parsed.cosmeticGeneric ? parsed.cosmeticGeneric.length : 0);
          nextMeta[list.id] = {
            ok: true,
            ruleCount: count,
            updatedAt: Date.now(),
            error: ""
          };
          results.push({ list, parsed, ok: true });
        } catch (err) {
          nextMeta[list.id] = {
            ok: false,
            ruleCount: nextMeta[list.id] ? nextMeta[list.id].ruleCount || 0 : 0,
            updatedAt: nextMeta[list.id] ? nextMeta[list.id].updatedAt || 0 : 0,
            error: err && err.message ? String(err.message) : "Fetch failed"
          };
          results.push({ list, parsed: null, ok: false });
        }
        await yieldToEventLoop();
      }

      let succeeded = 0;
      const domainsByCat = {
        ads: new Set(),
        trackers: new Set(),
        malware: new Set(),
        annoyances: new Set()
      };
      const allowDomainSet = new Set();
      const patternSeen = new Set();
      const patterns = [];
      const cosmeticGenericSet = new Set();
      const cosmeticSiteMap = new Map();

      for (const item of results) {
        if (!item.ok || !item.parsed) continue;
        succeeded += 1;
        const cat = item.list.category;
        const p = item.parsed;

        if (cat === "unbreak") {
          addAllToSet(allowDomainSet, p.allowDomains);
          addAllToSet(allowDomainSet, p.blockDomains);
        } else {
          const bucket = domainsByCat[cat] || domainsByCat.ads;
          addAllToSet(bucket, p.blockDomains);
          addAllToSet(allowDomainSet, p.allowDomains);
        }

        if (Array.isArray(p.patterns)) {
          for (let i = 0; i < p.patterns.length; i++) {
            const pat = p.patterns[i];
            if (!pat || !pat.p) continue;
            if (patterns.length >= MAX_PATTERNS_PER_PACK && !pat.allow) continue;
            const key = `${pat.allow ? "1" : "0"}|${pat.tp ? "1" : "0"}|${pat.cat || cat}|${pat.p}`;
            if (patternSeen.has(key)) continue;
            patternSeen.add(key);
            patterns.push(pat);
            if ((i & (MERGE_YIELD_EVERY - 1)) === MERGE_YIELD_EVERY - 1) {
              await yieldToEventLoop();
            }
          }
        }

        if (Array.isArray(p.cosmeticGeneric)) {
          for (let i = 0; i < p.cosmeticGeneric.length && cosmeticGenericSet.size < MAX_COSMETIC_GENERIC; i++) {
            const sel = p.cosmeticGeneric[i];
            if (sel) cosmeticGenericSet.add(sel);
          }
        }

        if (p.cosmeticSite && typeof p.cosmeticSite === "object") {
          for (const [host, sels] of Object.entries(p.cosmeticSite)) {
            if (!Array.isArray(sels) || sels.length === 0) continue;
            let set = cosmeticSiteMap.get(host);
            if (!set) {
              set = new Set();
              cosmeticSiteMap.set(host, set);
            }
            addAllToSet(set, sels);
          }
        }
        await yieldToEventLoop();
      }

      listMeta = nextMeta;

      if (succeeded === 0) {
        await idbSetMany([[IDB_KEYS.listMeta, listMeta]]);
        return {
          ok: false,
          succeeded: 0,
          total: enabledLists.length,
          error: "All enabled filter lists failed to download"
        };
      }

      const cosmeticSite = {};
      for (const [host, set] of cosmeticSiteMap.entries()) {
        cosmeticSite[host] = Array.from(set);
      }

      const pruneFn = typeof Shield.pruneSubdomainsAsync === "function"
        ? Shield.pruneSubdomainsAsync
        : async (s) => Shield.pruneSubdomains(s);
      const adsDomains = Array.from(await pruneFn(domainsByCat.ads));
      const trackerDomains = Array.from(await pruneFn(domainsByCat.trackers));
      const malwareDomains = Array.from(await pruneFn(domainsByCat.malware));
      const annoyanceDomains = Array.from(await pruneFn(domainsByCat.annoyances));
      const allowDomains = Array.from(await pruneFn(allowDomainSet));
      await yieldToEventLoop();

      const now = Date.now();
      const compiledPack = {
        version: 1,
        updatedAt: now,
        listsLoaded: succeeded,
        domains: {
          ads: adsDomains,
          trackers: trackerDomains,
          malware: malwareDomains,
          annoyances: annoyanceDomains
        },
        allowDomains,
        patterns,
        cosmeticGeneric: Array.from(cosmeticGenericSet),
        cosmeticSite
      };

      lastUpdated = now;
      rebuildEngine(compiledPack);
      await idbSetMany([
        [IDB_KEYS.livePack, compiledPack],
        [IDB_KEYS.listMeta, listMeta],
        [IDB_KEYS.lastUpdated, lastUpdated]
      ]);

      return {
        ok: true,
        succeeded,
        total: enabledLists.length,
        lastUpdated,
        stats: engine ? engine.stats : null
      };
    })();

    try {
      return await updatePromise;
    } finally {
      updating = false;
      updatePromise = null;
    }
  }

  function evaluateRequest(details) {
    if (!engine || !settings.enabled) return {};
    const url = details.url || "";
    if (!url.startsWith("http://") && !url.startsWith("https://")) return {};

    const host = extractHost(url);
    if (!host) return {};

    let initiatorHost = "";
    const tabEntry = details.tabId != null && details.tabId >= 0 ? tabState.get(details.tabId) : null;
    if (details.originUrl) {
      initiatorHost = extractHost(details.originUrl);
    } else if (details.documentUrl) {
      initiatorHost = extractHost(details.documentUrl);
    } else if (tabEntry && tabEntry.host) {
      initiatorHost = tabEntry.host;
    }

    if (details.type === "main_frame" && details.tabId != null && details.tabId >= 0) {
      const entry = getOrCreateTab(details.tabId);
      entry.host = host;
      entry.count = 0;
      entry.cosmeticCount = 0;
      entry.log = [];
      updateBadge(details.tabId);
      initiatorHost = host;
    }

    const req = {
      url,
      host,
      initiatorHost,
      type: details.type || "other",
      isThirdParty: isThirdPartyHost(host, initiatorHost)
    };

    const result = Shield.matchRequest(engine, req, settings);
    if (result && result.action === "block") {
      recordBlock(details.tabId, req, result);
      return { cancel: true };
    }
    return {};
  }

  function onBeforeRequest(details) {
    if (!engine) {
      return ensureReady().then(() => evaluateRequest(details));
    }
    return evaluateRequest(details);
  }

  browser.webRequest.onBeforeRequest.addListener(
    onBeforeRequest,
    { urls: ["http://*/*", "https://*/*"] },
    ["blocking"]
  );

  browser.tabs.onRemoved.addListener((tabId) => {
    tabState.delete(tabId);
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url) {
      const host = extractHost(changeInfo.url);
      if (host) {
        getOrCreateTab(tabId).host = host;
      }
    }
  });

  async function getActiveTabInfo(requestedTabId) {
    if (typeof requestedTabId === "number" && requestedTabId >= 0) {
      try {
        const tab = await browser.tabs.get(requestedTabId);
        return { tabId: tab.id, host: extractHost(tab.url || "") };
      } catch (_) {
        return { tabId: requestedTabId, host: "" };
      }
    }
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0]) {
        return { tabId: tabs[0].id, host: extractHost(tabs[0].url || "") };
      }
    } catch (_) {
      // Ignore
    }
    return { tabId: -1, host: "" };
  }

  function toggleAllowlistDomain(domain, forceAdd) {
    const clean = String(domain || "").trim().toLowerCase();
    if (!clean) return false;
    const list = new Set(settings.allowlistDomains || []);
    let allowlisted = false;
    if (list.has(clean) && !forceAdd) {
      list.delete(clean);
      allowlisted = false;
    } else {
      list.add(clean);
      allowlisted = true;
    }
    settings = Shield.normalizeSettings({
      ...settings,
      allowlistDomains: Array.from(list)
    });
    storageSet({ [STORAGE_KEYS.settings]: settings });
    refreshAllBadges();
    return allowlisted;
  }

  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== "object" || !msg.type) return false;

    const handle = async () => {
      await ensureReady();

      if (msg.type === "FB_SHIELD_GET_STATE") {
        const active = await getActiveTabInfo(msg.tabId);
        const entry = active.tabId >= 0 ? tabState.get(active.tabId) : null;
        return {
          ok: true,
          settings,
          stats,
          tabId: active.tabId,
          host: active.host || (entry ? entry.host : ""),
          tabCount: entry ? entry.count : 0,
          tabCosmeticCount: entry ? entry.cosmeticCount : 0,
          tabLog: entry ? entry.log : [],
          filterLists: Shield.FILTER_LISTS,
          listMeta,
          lastUpdated,
          updating,
          engineStats: engine ? engine.stats : null
        };
      }

      if (msg.type === "FB_SHIELD_GET_CONTENT_CONFIG") {
        const host = String(msg.host || "").toLowerCase();
        const allowlisted = Boolean(host && settings.allowlistDomains.includes(host));
        const active = Boolean(settings.enabled && !allowlisted);
        const css =
          active && settings.cosmeticEnabled && engine
            ? Shield.getCosmeticCss(engine, host, settings)
            : "";
        return {
          ok: true,
          enabled: active,
          host,
          cosmeticEnabled: Boolean(active && settings.cosmeticEnabled),
          scriptletsEnabled: Boolean(active && settings.scriptletsEnabled),
          categories: settings.categories,
          css
        };
      }

      if (msg.type === "FB_SHIELD_SET_SETTINGS") {
        const prevCustom = settings.customRules;
        settings = Shield.normalizeSettings({
          ...settings,
          ...(msg.patch || {})
        });
        await storageSet({ [STORAGE_KEYS.settings]: settings });
        if (settings.customRules !== prevCustom) {
          rebuildEngine(activePack || corePack);
        }
        refreshAllBadges();
        return {
          ok: true,
          settings,
          engineStats: engine ? engine.stats : null
        };
      }

      if (msg.type === "FB_SHIELD_TOGGLE_SITE") {
        const host = String(msg.host || "").trim().toLowerCase();
        const allowlisted = toggleAllowlistDomain(host, false);
        return { ok: true, host, allowlisted, settings };
      }

      if (msg.type === "FB_SHIELD_ALLOW_DOMAIN") {
        const domain = String(msg.domain || "").trim().toLowerCase();
        const allowlisted = toggleAllowlistDomain(domain, true);
        return { ok: true, domain, allowlisted, settings };
      }

      if (msg.type === "FB_SHIELD_UPDATE_LISTS") {
        return await refreshAllLists();
      }

      if (msg.type === "FB_SHIELD_REPORT_COSMETIC") {
        const delta = Math.max(0, Math.min(200, Number(msg.count) || 0));
        if (delta > 0) {
          stats.totalCosmetic += delta;
          scheduleStatsFlush();
          const tabId = sender && sender.tab ? sender.tab.id : -1;
          if (tabId >= 0) {
            const entry = getOrCreateTab(tabId);
            entry.cosmeticCount += delta;
          }
        }
        return { ok: true };
      }

      return { ok: false, error: "Unknown message" };
    };

    handle()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : "Error" }));
    return true;
  });

  ensureReady();
})();
