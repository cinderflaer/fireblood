(function () {
  "use strict";

  let state = null;
  let activeTab = "shield";

  const el = {
    masterToggle: document.getElementById("master-toggle"),
    statusSub: document.getElementById("status-sub"),
    currentHost: document.getElementById("current-host"),
    siteState: document.getElementById("site-state"),
    siteToggleBtn: document.getElementById("site-toggle-btn"),
    statTab: document.getElementById("stat-tab"),
    statTotal: document.getElementById("stat-total"),
    statCosmetic: document.getElementById("stat-cosmetic"),
    logSummary: document.getElementById("log-summary"),
    logList: document.getElementById("log-list"),
    logEmpty: document.getElementById("log-empty"),
    listsCountLabel: document.getElementById("lists-count-label"),
    listsUpdated: document.getElementById("lists-updated"),
    updateListsBtn: document.getElementById("update-lists-btn"),
    updateStatus: document.getElementById("update-status"),
    listsContainer: document.getElementById("lists-container"),
    customRules: document.getElementById("custom-rules"),
    customStatus: document.getElementById("custom-status"),
    saveCustomBtn: document.getElementById("save-custom-btn"),
    engineSummary: document.getElementById("engine-summary")
  };

  function send(msg) {
    return new Promise((resolve) => {
      try {
        browser.runtime.sendMessage(msg).then(resolve, () => resolve({ ok: false }));
      } catch (_) {
        resolve({ ok: false });
      }
    });
  }

  function formatNumber(n) {
    const val = Number(n) || 0;
    return val.toLocaleString("en-US");
  }

  function formatUpdated(ts) {
    if (!ts) return "Using bundled core pack";
    const diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 1) return "Updated just now";
    if (diffMin < 60) return `Updated ${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `Updated ${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    return `Updated ${diffDays}d ago`;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function switchTab(name) {
    activeTab = name;
    const buttons = document.querySelectorAll(".tab");
    const panels = document.querySelectorAll(".panel");
    buttons.forEach((btn) => {
      const selected = btn.dataset.tab === name;
      btn.classList.toggle("active", selected);
      btn.setAttribute("aria-selected", String(selected));
    });
    panels.forEach((panel) => {
      const show = panel.id === `panel-${name}`;
      panel.classList.toggle("active", show);
      panel.hidden = !show;
    });
  }

  function renderHeaderAndStats() {
    if (!state) return;
    const settings = state.settings;
    const enabled = Boolean(settings.enabled);
    const host = state.host || "";
    const allowlisted = Boolean(host && settings.allowlistDomains && settings.allowlistDomains.includes(host));

    el.masterToggle.checked = enabled;
    el.statusSub.textContent = !enabled
      ? "Protection paused"
      : allowlisted
      ? "Paused on this site"
      : "Protection active";

    el.currentHost.textContent = host || "Browser page";
    el.siteState.textContent = !host
      ? "Not an HTTP(S) site"
      : allowlisted
      ? "Allowlisted"
      : "Protected";
    el.siteToggleBtn.disabled = !host;
    el.siteToggleBtn.textContent = allowlisted ? "Resume here" : "Pause here";

    el.statTab.textContent = formatNumber(state.tabCount || 0);
    el.statTotal.textContent = formatNumber(state.stats ? state.stats.totalBlocked : 0);
    el.statCosmetic.textContent = formatNumber(state.tabCosmeticCount || 0);

    document.querySelectorAll("[data-category]").forEach((input) => {
      const cat = input.dataset.category;
      input.checked = Boolean(settings.categories && settings.categories[cat]);
    });
    document.querySelectorAll("[data-setting]").forEach((input) => {
      const key = input.dataset.setting;
      input.checked = Boolean(settings[key]);
    });

    const eStats = state.engineStats;
    if (eStats) {
      el.engineSummary.textContent = `${formatNumber(eStats.totalDomains)} domains · ${formatNumber(eStats.totalPatterns)} patterns`;
    } else {
      el.engineSummary.textContent = "Rules loading";
    }
  }

  function renderLog() {
    if (!state) return;
    const entries = Array.isArray(state.tabLog) ? state.tabLog : [];
    const allowSet = new Set(state.settings.allowlistDomains || []);
    el.logSummary.textContent = `${formatNumber(entries.length)} recent blocked request${entries.length === 1 ? "" : "s"}`;

    clearNode(el.logList);
    if (entries.length === 0) {
      el.logEmpty.hidden = false;
      return;
    }
    el.logEmpty.hidden = true;

    for (const item of entries) {
      const row = document.createElement("div");
      row.className = "log-item";

      const main = document.createElement("div");
      main.className = "log-main";

      const host = document.createElement("span");
      host.className = "log-host";
      host.textContent = item.host || item.url;
      host.title = item.url || "";

      const meta = document.createElement("span");
      meta.className = "log-meta";
      meta.textContent = `${item.category || "ads"} · ${item.type || "other"} · ${item.rule || "domain"}`;

      main.append(host, meta);

      const allowBtn = document.createElement("button");
      allowBtn.type = "button";
      allowBtn.className = "ghost-btn";
      const isAllowed = item.host && allowSet.has(item.host);
      allowBtn.textContent = isAllowed ? "Allowed" : "Allow";
      allowBtn.disabled = !item.host || isAllowed;
      allowBtn.addEventListener("click", async () => {
        if (!item.host) return;
        const res = await send({ type: "FB_SHIELD_ALLOW_DOMAIN", domain: item.host });
        if (res.ok) {
          state.settings = res.settings;
          renderHeaderAndStats();
          renderLog();
        }
      });

      row.append(main, allowBtn);
      el.logList.appendChild(row);
    }
  }

  function renderLists() {
    if (!state) return;
    const lists = Array.isArray(state.filterLists) ? state.filterLists : [];
    const disabledSet = new Set(state.settings.disabledLists || []);
    const meta = state.listMeta || {};

    el.listsCountLabel.textContent = `${lists.length} Filter Lists`;
    el.listsUpdated.textContent = formatUpdated(state.lastUpdated);
    el.updateListsBtn.textContent = state.updating ? "Updating..." : `Update All ${lists.length} Lists`;
    el.updateListsBtn.disabled = Boolean(state.updating);

    if (document.activeElement !== el.customRules) {
      el.customRules.value = state.settings.customRules || "";
    }

    clearNode(el.listsContainer);
    for (const list of lists) {
      const row = document.createElement("div");
      row.className = "list-row";

      const label = document.createElement("label");
      label.className = "list-label";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = !disabledSet.has(list.id);
      checkbox.addEventListener("change", async () => {
        const nextDisabled = new Set(state.settings.disabledLists || []);
        if (checkbox.checked) {
          nextDisabled.delete(list.id);
        } else {
          nextDisabled.add(list.id);
        }
        const res = await send({
          type: "FB_SHIELD_SET_SETTINGS",
          patch: { disabledLists: Array.from(nextDisabled) }
        });
        if (res.ok) {
          state.settings = res.settings;
        }
      });

      const info = document.createElement("div");
      info.className = "list-info";

      const name = document.createElement("span");
      name.className = "list-name";
      name.textContent = list.name;

      const sub = document.createElement("span");
      sub.className = "list-sub";
      const listInfo = meta[list.id];
      if (listInfo && !listInfo.ok && listInfo.error) {
        sub.textContent = `${list.category} · ${listInfo.error}`;
      } else {
        sub.textContent = list.category;
      }

      info.append(name, sub);
      label.append(checkbox, info);

      const count = document.createElement("span");
      count.className = "list-count";
      count.textContent = listInfo && listInfo.ruleCount > 0
        ? formatNumber(listInfo.ruleCount)
        : "Core";

      row.append(label, count);
      el.listsContainer.appendChild(row);
    }
  }

  function renderAll() {
    renderHeaderAndStats();
    renderLog();
    renderLists();
  }

  async function refreshState() {
    const res = await send({ type: "FB_SHIELD_GET_STATE" });
    if (res && res.ok) {
      state = res;
      renderAll();
    }
  }

  function bindEvents() {
    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    el.masterToggle.addEventListener("change", async () => {
      const res = await send({
        type: "FB_SHIELD_SET_SETTINGS",
        patch: { enabled: el.masterToggle.checked }
      });
      if (res.ok) {
        state.settings = res.settings;
        renderHeaderAndStats();
      }
    });

    el.siteToggleBtn.addEventListener("click", async () => {
      if (!state || !state.host) return;
      const res = await send({ type: "FB_SHIELD_TOGGLE_SITE", host: state.host });
      if (res.ok) {
        state.settings = res.settings;
        renderHeaderAndStats();
        renderLog();
      }
    });

    document.querySelectorAll("[data-category]").forEach((input) => {
      input.addEventListener("change", async () => {
        if (!state) return;
        const nextCats = {
          ...state.settings.categories,
          [input.dataset.category]: input.checked
        };
        const res = await send({
          type: "FB_SHIELD_SET_SETTINGS",
          patch: { categories: nextCats }
        });
        if (res.ok) {
          state.settings = res.settings;
          renderHeaderAndStats();
        }
      });
    });

    document.querySelectorAll("[data-setting]").forEach((input) => {
      input.addEventListener("change", async () => {
        if (!state) return;
        const key = input.dataset.setting;
        const res = await send({
          type: "FB_SHIELD_SET_SETTINGS",
          patch: { [key]: input.checked }
        });
        if (res.ok) {
          state.settings = res.settings;
          renderHeaderAndStats();
        }
      });
    });

    el.updateListsBtn.addEventListener("click", async () => {
      el.updateListsBtn.disabled = true;
      el.updateListsBtn.textContent = "Updating...";
      el.updateStatus.textContent = "Downloading enabled filter lists...";
      const res = await send({ type: "FB_SHIELD_UPDATE_LISTS" });
      if (res && res.ok) {
        el.updateStatus.textContent = `Updated ${res.succeeded}/${res.total} lists.`;
        await refreshState();
      } else {
        el.updateStatus.textContent = res && res.error ? res.error : "Update failed.";
        await refreshState();
      }
    });

    el.saveCustomBtn.addEventListener("click", async () => {
      const res = await send({
        type: "FB_SHIELD_SET_SETTINGS",
        patch: { customRules: el.customRules.value }
      });
      if (res.ok) {
        state.settings = res.settings;
        state.engineStats = res.engineStats;
        el.customStatus.textContent = "Custom rules saved.";
        renderHeaderAndStats();
      } else {
        el.customStatus.textContent = "Failed to save rules.";
      }
    });
  }

  bindEvents();
  switchTab(activeTab);
  refreshState();
})();
