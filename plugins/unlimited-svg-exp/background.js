"use strict";

const BASE_URL = "http://127.0.0.1:11439";
const TIMEOUT_MS = 8000;
const tabStats = new Map();

function getTabState(tabId) {
  if (!tabStats.has(tabId)) {
    tabStats.set(tabId, {
      enabled: true,
      vectorized: 0,
      skipped: 0,
      totalMs: 0,
    });
  }
  return tabStats.get(tabId);
}

function updateBadge(tabId) {
  if (tabId == null || tabId < 0) return;
  const st = getTabState(tabId);
  if (!st.enabled) {
    browser.browserAction.setBadgeText({ tabId, text: "OFF" });
    browser.browserAction.setBadgeBackgroundColor({ tabId, color: "#5c534d" });
    return;
  }
  browser.browserAction.setBadgeText({
    tabId,
    text: st.vectorized > 0 ? String(st.vectorized) : "",
  });
  browser.browserAction.setBadgeBackgroundColor({ tabId, color: "#d97757" });
}

async function checkHealth() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const resp = await fetch(BASE_URL + "/health", { signal: ctrl.signal });
    if (!resp.ok) return { ok: false };
    return await resp.json();
  } catch (_err) {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

async function postVectorize(payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(BASE_URL + "/vectorize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!resp.ok) return { ok: false, error: "http_" + resp.status };
    return await resp.json();
  } catch (err) {
    return { ok: false, error: String(err && err.name ? err.name : err) };
  } finally {
    clearTimeout(timer);
  }
}

browser.tabs.onRemoved.addListener((tabId) => {
  tabStats.delete(tabId);
});

browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    const st = getTabState(tabId);
    st.vectorized = 0;
    st.skipped = 0;
    st.totalMs = 0;
    updateBadge(tabId);
  }
});

browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg.type !== "string") return undefined;

  if (msg.type === "usvg:get-state") {
    const tabId = msg.tabId;
    const st = getTabState(tabId);
    return checkHealth().then((health) => ({
      enabled: st.enabled,
      vectorized: st.vectorized,
      skipped: st.skipped,
      avgMs: st.vectorized > 0 ? (st.totalMs / st.vectorized).toFixed(1) : "0.0",
      mode: "Pure-Blood",
      daemonOnline: Boolean(health && health.ok),
      cachedTotal: health && typeof health.cached === "number" ? health.cached : 0,
    }));
  }

  if (msg.type === "usvg:set-enabled") {
    const tabId = msg.tabId;
    const st = getTabState(tabId);
    st.enabled = Boolean(msg.enabled);
    if (!st.enabled) {
      st.vectorized = 0;
      st.skipped = 0;
      st.totalMs = 0;
    }
    updateBadge(tabId);
    return browser.tabs
      .sendMessage(tabId, { type: "usvg:toggle", enabled: st.enabled })
      .catch(() => undefined)
      .then(() => ({ ok: true, enabled: st.enabled }));
  }

  if (msg.type === "usvg:vectorize") {
    const tabId = sender && sender.tab ? sender.tab.id : -1;
    const st = getTabState(tabId);
    if (!st.enabled) {
      return Promise.resolve({ ok: false, status: "disabled" });
    }
    return postVectorize({
      id: msg.id || "",
      data_url: msg.data_url || "",
    }).then((res) => {
      if (res && res.ok) {
        if (res.class === "Graphic" && res.data_uri) {
          st.vectorized += 1;
          st.totalMs += Number(res.ms || 0);
        } else if (res.class === "Photo") {
          st.skipped += 1;
        }
        updateBadge(tabId);
      }
      return res;
    });
  }

  return undefined;
});
