(function () {
  "use strict";

  const LC = globalThis.FirebloodLC;
  const CLEARURLS_REMOTE = "https://raw.githubusercontent.com/ClearURLs/Rules/master/data.min.json";
  const STORAGE_KEYS = {
    settings: "fb_lc_settings",
    stats: "fb_lc_stats",
    clearUrlsCache: "fb_lc_clearurls_cache"
  };

  let settings = LC.normalizeSettings(LC.DEFAULT_SETTINGS);
  let compiled = null;
  let clearUrlsRaw = null;
  let adguardRaw = null;
  let readyPromise = null;

  const stats = {
    totalParamsRemoved: 0,
    totalRedirectsUnwrapped: 0,
    totalUrlsCleaned: 0
  };
  const tabLogs = new Map();
  const redirectGuard = new Map();
  const MAX_TAB_LOG = 30;
  const REDIRECT_GUARD_TTL_MS = 4000;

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

  function updateTabBadge(tabId) {
    if (tabId == null || tabId < 0) return;
    const entry = tabLogs.get(tabId);
    const count = entry ? entry.count : 0;
    try {
      browser.browserAction.setBadgeText({
        tabId,
        text: count > 0 ? String(count > 99 ? "99+" : count) : ""
      });
      browser.browserAction.setBadgeBackgroundColor({ tabId, color: "#dc1126" });
    } catch (_) {
      // Ignore
    }
  }

  function recordClean(tabId, result, source) {
    if (!result || !result.changed) return;
    stats.totalUrlsCleaned += 1;
    stats.totalParamsRemoved += result.removedParams.length;
    stats.totalRedirectsUnwrapped += result.unwrappedCount || 0;
    storageSet({ [STORAGE_KEYS.stats]: stats });

    if (tabId != null && tabId >= 0) {
      let entry = tabLogs.get(tabId);
      if (!entry) {
        entry = { count: 0, recent: [] };
        tabLogs.set(tabId, entry);
      }
      entry.count += Math.max(1, result.removedParams.length + (result.unwrappedCount || 0));
      entry.recent.unshift({
        source: source || "nav",
        removedParams: result.removedParams.slice(0, 10),
        unwrappedCount: result.unwrappedCount || 0,
        url: result.url,
        at: Date.now()
      });
      if (entry.recent.length > MAX_TAB_LOG) entry.recent.length = MAX_TAB_LOG;
      updateTabBadge(tabId);
    }
  }

  function isRedirectLoop(tabId, targetUrl) {
    const now = Date.now();
    const key = `${tabId}:${targetUrl}`;
    const prev = redirectGuard.get(key);
    if (prev && now - prev < REDIRECT_GUARD_TTL_MS) {
      return true;
    }
    redirectGuard.set(key, now);
    if (redirectGuard.size > 200) {
      for (const [k, ts] of redirectGuard.entries()) {
        if (now - ts >= REDIRECT_GUARD_TTL_MS) redirectGuard.delete(k);
      }
    }
    return false;
  }

  function handleBeforeRequestSync(details) {
    if (!settings.enabled || !compiled) return {};

    if (details.type === "ping") {
      if (settings.blockPings) {
        stats.totalUrlsCleaned += 1;
        return { cancel: true };
      }
      return {};
    }

    if (!settings.cleanNavigation) return {};
    if (details.type !== "main_frame" && details.type !== "sub_frame") return {};
    if (details.method && details.method !== "GET") return {};

    const res = LC.cleanUrl(details.url, compiled, settings);
    if (!res.changed || !LC.safeHttpUrl(res.url)) return {};
    if (isRedirectLoop(details.tabId, res.url)) return {};

    recordClean(details.tabId, res, details.type === "main_frame" ? "navigation" : "frame");
    return { redirectUrl: res.url };
  }

  function onBeforeRequest(details) {
    if (!compiled && readyPromise) {
      return readyPromise.then(() => handleBeforeRequestSync(details)).catch(() => ({}));
    }
    return handleBeforeRequestSync(details);
  }

  function writeClipboardFallback(tabId, text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true, () => false);
    }
    if (tabId != null && tabId >= 0) {
      return browser.tabs.sendMessage(tabId, { type: "FB_LC_WRITE_CLIPBOARD", text })
        .then((r) => Boolean(r && r.ok), () => false);
    }
    return Promise.resolve(false);
  }

  function setupContextMenus() {
    try {
      browser.contextMenus.removeAll(() => {
        browser.contextMenus.create({
          id: "fb-lc-copy-link",
          title: "Copy Clean Link",
          contexts: ["link"]
        });
        browser.contextMenus.create({
          id: "fb-lc-open-link",
          title: "Open Clean Link in New Tab",
          contexts: ["link"]
        });
        browser.contextMenus.create({
          id: "fb-lc-copy-page",
          title: "Copy Clean Page URL",
          contexts: ["page"]
        });
      });

      browser.contextMenus.onClicked.addListener((info, tab) => {
        if (!compiled) return;
        const tabId = tab && tab.id;
        if (info.menuItemId === "fb-lc-copy-link" && info.linkUrl) {
          const res = LC.cleanUrl(info.linkUrl, compiled, settings);
          recordClean(tabId, res, "context-copy");
          writeClipboardFallback(tabId, res.url);
        } else if (info.menuItemId === "fb-lc-open-link" && info.linkUrl) {
          const res = LC.cleanUrl(info.linkUrl, compiled, settings);
          recordClean(tabId, res, "context-open");
          browser.tabs.create({ url: res.url, active: true }).catch(() => {});
        } else if (info.menuItemId === "fb-lc-copy-page") {
          const rawUrl = (tab && tab.url) || info.pageUrl || "";
          const res = LC.cleanUrl(rawUrl, compiled, settings);
          recordClean(tabId, res, "context-page");
          writeClipboardFallback(tabId, res.url);
        }
      });
    } catch (_) {
      // Ignore if contextMenus unavailable
    }
  }

  async function loadBundledRules() {
    const stored = await storageGet([STORAGE_KEYS.settings, STORAGE_KEYS.stats, STORAGE_KEYS.clearUrlsCache]);
    if (stored[STORAGE_KEYS.settings]) {
      settings = LC.normalizeSettings(stored[STORAGE_KEYS.settings]);
    }
    if (stored[STORAGE_KEYS.stats] && typeof stored[STORAGE_KEYS.stats] === "object") {
      stats.totalParamsRemoved = Number(stored[STORAGE_KEYS.stats].totalParamsRemoved) || 0;
      stats.totalRedirectsUnwrapped = Number(stored[STORAGE_KEYS.stats].totalRedirectsUnwrapped) || 0;
      stats.totalUrlsCleaned = Number(stored[STORAGE_KEYS.stats].totalUrlsCleaned) || 0;
    }

    if (stored[STORAGE_KEYS.clearUrlsCache] && LC.validateClearUrlsSchema(stored[STORAGE_KEYS.clearUrlsCache])) {
      clearUrlsRaw = stored[STORAGE_KEYS.clearUrlsCache];
    } else {
      try {
        const res = await fetch(browser.runtime.getURL("rules/clearurls.min.json"));
        if (res.ok) clearUrlsRaw = await res.json();
      } catch (_) {
        clearUrlsRaw = { providers: {} };
      }
    }

    try {
      const res = await fetch(browser.runtime.getURL("rules/adguard-extra.json"));
      if (res.ok) adguardRaw = await res.json();
    } catch (_) {
      adguardRaw = {};
    }

    compiled = LC.compileRules(clearUrlsRaw, adguardRaw);
  }

  function broadcastRulesAndSettings() {
    const payload = {
      type: "FB_LC_SYNC",
      settings,
      clearUrlsRaw,
      adguardRaw
    };
    browser.tabs.query({}).then((tabs) => {
      for (const tab of tabs) {
        if (tab.id != null) {
          browser.tabs.sendMessage(tab.id, payload).catch(() => {});
        }
      }
    }).catch(() => {});
  }

  async function refreshRemoteRules() {
    const res = await fetch(CLEARURLS_REMOTE, { credentials: "omit", cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!LC.validateClearUrlsSchema(data)) {
      throw new Error("Invalid ClearURLs rules schema");
    }
    clearUrlsRaw = data;
    compiled = LC.compileRules(clearUrlsRaw, adguardRaw);
    await storageSet({ [STORAGE_KEYS.clearUrlsCache]: data });
    broadcastRulesAndSettings();
    return {
      ok: true,
      providerCount: compiled.providerCount,
      adguardSiteCount: compiled.adguardSiteCount,
      adguardParamCount: compiled.adguardParamCount
    };
  }

  browser.tabs.onRemoved.addListener((tabId) => {
    tabLogs.delete(tabId);
  });

  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    const tabId = sender && sender.tab ? sender.tab.id : msg.tabId;

    switch (msg.type) {
      case "FB_LC_GET_BUNDLE":
        (readyPromise || Promise.resolve()).then(() => {
          sendResponse({
            ok: Boolean(compiled),
            settings,
            clearUrlsRaw,
            adguardRaw
          });
        });
        return true;

      case "FB_LC_GET_STATE": {
        (readyPromise || Promise.resolve()).then(() => {
          const entry = tabId != null ? tabLogs.get(tabId) : null;
          sendResponse({
            ok: true,
            settings,
            stats: Object.assign({}, stats),
            tabStats: entry ? { count: entry.count, recent: entry.recent.slice(0, 12) } : { count: 0, recent: [] },
            counts: compiled
              ? {
                  providers: compiled.providerCount,
                  adguardParams: compiled.adguardParamCount,
                  adguardSites: compiled.adguardSiteCount
                }
              : { providers: 0, adguardParams: 0, adguardSites: 0 }
          });
        });
        return true;
      }

      case "FB_LC_SAVE_SETTINGS":
        settings = LC.normalizeSettings(msg.settings);
        storageSet({ [STORAGE_KEYS.settings]: settings }).then(() => {
          broadcastRulesAndSettings();
          sendResponse({ ok: true, settings });
        });
        return true;

      case "FB_LC_TOGGLE_WHITELIST": {
        const host = typeof msg.host === "string" ? msg.host.trim().toLowerCase() : "";
        if (!host) {
          sendResponse({ ok: false, error: "Invalid host" });
          return false;
        }
        const list = new Set(settings.whitelistDomains);
        const paused = list.has(host);
        if (paused) list.delete(host);
        else list.add(host);
        settings = LC.normalizeSettings(Object.assign({}, settings, { whitelistDomains: Array.from(list) }));
        storageSet({ [STORAGE_KEYS.settings]: settings }).then(() => {
          broadcastRulesAndSettings();
          sendResponse({ ok: true, paused: !paused, settings });
        });
        return true;
      }

      case "FB_LC_RECORD_CLEAN":
        if (msg.result && msg.result.changed) {
          recordClean(tabId, msg.result, msg.source || "page");
        }
        sendResponse({ ok: true });
        return false;

      case "FB_LC_CLEAN_URL":
        if (!compiled) {
          sendResponse({ ok: false, error: "Rules not loaded yet" });
          return false;
        }
        sendResponse({ ok: true, result: LC.cleanUrl(msg.url || "", compiled, settings) });
        return false;

      case "FB_LC_UPDATE_RULES":
        refreshRemoteRules()
          .then(sendResponse)
          .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : "Update failed" }));
        return true;

      default:
        return false;
    }
  });

  browser.webRequest.onBeforeRequest.addListener(
    onBeforeRequest,
    { urls: ["<all_urls>"], types: ["main_frame", "sub_frame", "ping"] },
    ["blocking"]
  );

  setupContextMenus();
  readyPromise = loadBundledRules().then(() => {
    broadcastRulesAndSettings();
  });
})();
