(function () {
  "use strict";

  const LC = globalThis.FirebloodLC;
  let activeHost = "";
  let activeTabId = null;
  let currentSettings = LC.normalizeSettings(LC.DEFAULT_SETTINGS);

  function sendBg(msg) {
    return browser.runtime.sendMessage(msg).catch((err) => ({
      ok: false,
      error: err && err.message ? err.message : "Messaging failed"
    }));
  }

  function renderState(state) {
    if (!state) return;
    currentSettings = LC.normalizeSettings(state.settings);
    document.getElementById("master-toggle").checked = currentSettings.enabled;

    for (const input of document.querySelectorAll("input[data-setting]")) {
      const key = input.getAttribute("data-setting");
      input.checked = Boolean(currentSettings[key]);
    }

    const stats = state.stats || {};
    document.getElementById("stat-params").textContent = String(stats.totalParamsRemoved || 0);
    document.getElementById("stat-redirects").textContent = String(stats.totalRedirectsUnwrapped || 0);
    document.getElementById("stat-tab").textContent = String((state.tabStats && state.tabStats.count) || 0);

    const counts = state.counts || {};
    document.getElementById("rule-counts").textContent =
      `${counts.providers || 0} ClearURLs + ${counts.adguardSites || 0} AdGuard sites`;

    const wlBtn = document.getElementById("whitelist-btn");
    if (activeHost) {
      document.getElementById("current-host").textContent = activeHost;
      const isPaused = currentSettings.whitelistDomains.includes(activeHost);
      wlBtn.textContent = isPaused ? "Resume here" : "Pause here";
      wlBtn.disabled = false;
    } else {
      document.getElementById("current-host").textContent = "No active website";
      wlBtn.textContent = "Pause here";
      wlBtn.disabled = true;
    }

    const recentWrap = document.getElementById("recent-wrap");
    const recentList = document.getElementById("recent-list");
    while (recentList.firstChild) recentList.removeChild(recentList.firstChild);
    const items = (state.tabStats && state.tabStats.recent) || [];
    if (items.length > 0) {
      recentWrap.hidden = false;
      for (const item of items.slice(0, 6)) {
        const div = document.createElement("div");
        div.className = "recent-item";
        const parts = [];
        if (item.unwrappedCount > 0) parts.push(`unwrap(${item.unwrappedCount})`);
        if (item.removedParams && item.removedParams.length > 0) parts.push(`-${item.removedParams.join(", -")}`);
        div.textContent = parts.length > 0 ? parts.join(" · ") : item.source;
        recentList.appendChild(div);
      }
    } else {
      recentWrap.hidden = true;
    }
  }

  async function saveSettings(patch) {
    currentSettings = LC.normalizeSettings(Object.assign({}, currentSettings, patch));
    const res = await sendBg({ type: "FB_LC_SAVE_SETTINGS", settings: currentSettings });
    if (res && res.ok) {
      const stateRes = await sendBg({ type: "FB_LC_GET_STATE", tabId: activeTabId });
      if (stateRes && stateRes.ok) renderState(stateRes);
    }
  }

  document.getElementById("master-toggle").addEventListener("change", (e) => {
    saveSettings({ enabled: Boolean(e.target.checked) });
  });

  for (const input of document.querySelectorAll("input[data-setting]")) {
    input.addEventListener("change", (e) => {
      const key = e.target.getAttribute("data-setting");
      saveSettings({ [key]: Boolean(e.target.checked) });
    });
  }

  document.getElementById("whitelist-btn").addEventListener("click", async () => {
    if (!activeHost) return;
    const res = await sendBg({ type: "FB_LC_TOGGLE_WHITELIST", host: activeHost });
    if (res && res.ok) {
      const stateRes = await sendBg({ type: "FB_LC_GET_STATE", tabId: activeTabId });
      if (stateRes && stateRes.ok) renderState(stateRes);
    }
  });

  document.getElementById("manual-btn").addEventListener("click", async () => {
    const input = document.getElementById("manual-input");
    const out = document.getElementById("manual-result");
    const raw = input.value.trim();
    if (!raw) {
      out.textContent = "Paste a URL first.";
      return;
    }
    const res = await sendBg({ type: "FB_LC_CLEAN_URL", url: raw });
    if (!res || !res.ok || !res.result) {
      out.textContent = "Could not clean URL.";
      return;
    }
    const clean = res.result.url;
    try {
      await navigator.clipboard.writeText(clean);
    } catch (_) {
      // Clipboard may be unavailable
    }
    input.value = clean;
    if (res.result.changed) {
      const total = res.result.removedParams.length + res.result.unwrappedCount;
      out.textContent = `Copied clean link (${total} removed/unwrapped).`;
    } else {
      out.textContent = "Already clean (copied).";
    }
  });

  document.getElementById("update-btn").addEventListener("click", async () => {
    const btn = document.getElementById("update-btn");
    btn.disabled = true;
    btn.textContent = "Updating...";
    const res = await sendBg({ type: "FB_LC_UPDATE_RULES" });
    if (res && res.ok) {
      document.getElementById("rule-counts").textContent =
        `${res.providerCount} ClearURLs + ${res.adguardSiteCount} AdGuard sites`;
      btn.textContent = "Updated";
    } else {
      btn.textContent = "Failed";
    }
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = "Update Rules";
    }, 1800);
  });

  browser.tabs.query({ active: true, currentWindow: true }).then(async (tabs) => {
    const tab = tabs && tabs[0];
    if (tab) {
      activeTabId = tab.id;
      try {
        const parsed = new URL(tab.url || "");
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          activeHost = parsed.hostname.toLowerCase();
        }
      } catch (_) {
        activeHost = "";
      }
    }
    const stateRes = await sendBg({ type: "FB_LC_GET_STATE", tabId: activeTabId });
    if (stateRes && stateRes.ok) renderState(stateRes);
  }).catch(() => {});
})();
