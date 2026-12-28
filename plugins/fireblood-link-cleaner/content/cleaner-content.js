(function () {
  "use strict";

  const LC = globalThis.FirebloodLC;
  if (!LC) return;

  let settings = LC.normalizeSettings(LC.DEFAULT_SETTINGS);
  let compiled = null;
  let toastHost = null;
  let toastTimer = null;

  function showToast(message) {
    if (!settings.showToast || !document.documentElement) return;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.setAttribute("data-fb-lc-toast", "");
      toastHost.attachShadow({ mode: "open" });
      document.documentElement.appendChild(toastHost);
    }
    const sr = toastHost.shadowRoot;
    while (sr.firstChild) sr.removeChild(sr.firstChild);

    const style = document.createElement("style");
    style.textContent = `
      .fb-lc-toast {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 2147483646;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: #1c1b22;
        color: #fbfbfe;
        border: 1px solid #4a4957;
        border-radius: 10px;
        padding: 8px 13px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12.5px;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
      }
      .fb-lc-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #dc1126;
        flex-shrink: 0;
      }
    `;
    const box = document.createElement("div");
    box.className = "fb-lc-toast";
    box.setAttribute("role", "status");
    const dot = document.createElement("span");
    dot.className = "fb-lc-dot";
    const text = document.createElement("span");
    text.textContent = message;
    box.appendChild(dot);
    box.appendChild(text);
    sr.appendChild(style);
    sr.appendChild(box);

    toastTimer = setTimeout(() => {
      if (toastHost && toastHost.parentNode) toastHost.parentNode.removeChild(toastHost);
      toastHost = null;
      toastTimer = null;
    }, 1800);
  }

  function reportClean(result, source) {
    if (!result || !result.changed) return;
    try {
      browser.runtime.sendMessage({
        type: "FB_LC_RECORD_CLEAN",
        source,
        result: {
          changed: true,
          url: result.url,
          removedParams: result.removedParams,
          unwrappedCount: result.unwrappedCount
        }
      }).catch(() => {});
    } catch (_) {
      // Ignore
    }
  }

  function cleanTextPayload(raw, source, notify) {
    if (!settings.enabled || !settings.cleanCopyShare || !compiled) return raw;
    if (typeof raw !== "string" || !raw.includes("http")) return raw;
    const res = LC.cleanUrlsInText(raw, compiled, settings);
    if (res.cleanedCount > 0) {
      reportClean({
        changed: true,
        url: res.text.slice(0, 200),
        removedParams: res.removedParams,
        unwrappedCount: res.unwrappedCount
      }, source);
      if (notify) {
        const count = res.removedParams.length + res.unwrappedCount;
        showToast(count === 1 ? "Cleaned 1 tracking param" : `Cleaned ${count} tracking items`);
      }
      return res.text;
    }
    return raw;
  }

  function cleanAddressBar() {
    if (!settings.enabled || !settings.cleanAddressBar || !compiled) return;
    try {
      const res = LC.cleanUrl(location.href, compiled, settings);
      if (!res.changed) return;
      const target = new URL(res.url);
      if (target.origin !== location.origin) return;
      history.replaceState(history.state, "", target.pathname + target.search + target.hash);
      reportClean(res, "address-bar");
    } catch (_) {
      // Ignore History API security errors
    }
  }

  function cleanAnchor(anchor, source) {
    if (!anchor || !settings.enabled || !compiled) return;
    if (settings.blockPings && anchor.hasAttribute("ping")) {
      anchor.removeAttribute("ping");
    }
    if (anchor.hasAttribute("onmousedown")) {
      const md = anchor.getAttribute("onmousedown") || "";
      if (md.includes("rwt(") || md.includes("return rwt")) {
        anchor.removeAttribute("onmousedown");
      }
    }
    if (anchor.hasAttribute("data-jsarwt")) {
      anchor.removeAttribute("data-jsarwt");
    }
    const rawHref = anchor.getAttribute("href");
    if (!rawHref) return;
    let absolute;
    try {
      absolute = new URL(rawHref, location.href).href;
    } catch (_) {
      return;
    }
    const res = LC.cleanUrl(absolute, compiled, settings);
    if (res.changed) {
      anchor.setAttribute("href", res.url);
      reportClean(res, source);
    }
  }

  function cleanShareInput(input) {
    if (!input || !settings.enabled || !settings.cleanCopyShare || !compiled) return;
    const val = input.value;
    if (typeof val !== "string" || !val.includes("http")) return;
    const res = LC.cleanUrlsInText(val, compiled, settings);
    if (res.cleanedCount > 0 && res.text !== val) {
      input.value = res.text;
      if (input.hasAttribute("value")) input.setAttribute("value", res.text);
      reportClean({
        changed: true,
        url: res.text.slice(0, 200),
        removedParams: res.removedParams,
        unwrappedCount: res.unwrappedCount
      }, "share-input");
    }
  }

  function scanShareInputs() {
    if (!settings.enabled || !settings.cleanCopyShare || !compiled) return;
    const inputs = document.querySelectorAll(
      "input#share-url, yt-copy-link-renderer input, ytd-unified-share-panel-renderer input, input[readonly]"
    );
    for (const inp of inputs) {
      cleanShareInput(inp);
    }
  }

  function getDeepActiveElement() {
    let active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function wrapPageApis() {
    // Use Firefox wrappedJSObject + exportFunction on prototypes (CSP-safe, zero inline <script>)
    const canExport = typeof exportFunction === "function";
    const pageWin = typeof window !== "undefined" ? window.wrappedJSObject : null;
    if (!canExport || !pageWin) return;

    // 1. Clipboard.prototype.writeText (catches modern navigator.clipboard.writeText)
    try {
      const clipProto = pageWin.Clipboard && pageWin.Clipboard.prototype;
      if (clipProto && typeof clipProto.writeText === "function" && !clipProto.__fbLcWrapped) {
        const origWriteText = clipProto.writeText;
        exportFunction(function (text) {
          const cleaned = cleanTextPayload(String(text || ""), "clipboard-api", true);
          return origWriteText.call(this, cleaned);
        }, clipProto, { defineAs: "writeText" });
        clipProto.__fbLcWrapped = true;
      }
    } catch (_) {
      // Fallback to instance property
      try {
        const clip = pageWin.navigator && pageWin.navigator.clipboard;
        if (clip && typeof clip.writeText === "function" && !clip.__fbLcWrapped) {
          const origWrite = clip.writeText.bind(clip);
          exportFunction(function (text) {
            const cleaned = cleanTextPayload(String(text || ""), "clipboard-api", true);
            return origWrite(cleaned);
          }, clip, { defineAs: "writeText" });
          clip.__fbLcWrapped = true;
        }
      } catch (_) {}
    }

    // 2. DataTransfer.prototype.setData (catches site copy listeners calling e.clipboardData.setData)
    try {
      const dtProto = pageWin.DataTransfer && pageWin.DataTransfer.prototype;
      if (dtProto && typeof dtProto.setData === "function" && !dtProto.__fbLcWrapped) {
        const origSetData = dtProto.setData;
        exportFunction(function (format, data) {
          const fmt = String(format || "").toLowerCase();
          if ((fmt === "text/plain" || fmt === "text" || fmt === "text/uri-list") && typeof data === "string") {
            const cleaned = cleanTextPayload(data, "clipboard-data", true);
            return origSetData.call(this, format, cleaned);
          }
          return origSetData.call(this, format, data);
        }, dtProto, { defineAs: "setData" });
        dtProto.__fbLcWrapped = true;
      }
    } catch (_) {}

    // 3. Navigator.prototype.share (Web Share API)
    try {
      const navProto = pageWin.Navigator && pageWin.Navigator.prototype;
      if (navProto && typeof navProto.share === "function" && !navProto.__fbLcShareWrapped) {
        const origShare = navProto.share;
        exportFunction(function (data) {
          if (data && typeof data === "object") {
            const cloned = cloneInto({}, pageWin);
            if (typeof data.title === "string") cloned.title = data.title;
            if (typeof data.text === "string") cloned.text = cleanTextPayload(data.text, "share-api", true);
            if (typeof data.url === "string") cloned.url = cleanTextPayload(data.url, "share-api", true);
            return origShare.call(this, cloned);
          }
          return origShare.call(this, data);
        }, navProto, { defineAs: "share" });
        navProto.__fbLcShareWrapped = true;
      }
    } catch (_) {}

    // 4. History.prototype.pushState / replaceState (SPA address bar hygiene)
    try {
      const histProto = pageWin.History && pageWin.History.prototype;
      if (histProto && typeof histProto.pushState === "function" && !histProto.__fbLcHistWrapped) {
        const origPush = histProto.pushState;
        const origReplace = histProto.replaceState;
        exportFunction(function (state, title, url) {
          const out = origPush.call(this, state, title, url);
          cleanAddressBar();
          return out;
        }, histProto, { defineAs: "pushState" });
        exportFunction(function (state, title, url) {
          const out = origReplace.call(this, state, title, url);
          cleanAddressBar();
          return out;
        }, histProto, { defineAs: "replaceState" });
        histProto.__fbLcHistWrapped = true;
      }
    } catch (_) {}
  }

  // Layer A: Capture copy events (selected links or share input values, including inside shadow DOM)
  document.addEventListener("copy", (e) => {
    if (!settings.enabled || !settings.cleanCopyShare || !compiled) return;
    if (!e.clipboardData) return;
    let raw = "";
    const active = getDeepActiveElement();
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
      const start = active.selectionStart;
      const end = active.selectionEnd;
      if (typeof start === "number" && typeof end === "number" && end > start) {
        raw = active.value.slice(start, end);
      } else {
        raw = active.value || "";
      }
    } else {
      const sel = window.getSelection();
      raw = sel ? sel.toString() : "";
    }
    if (!raw || !raw.includes("http")) return;
    const cleaned = cleanTextPayload(raw, "copy-event", true);
    if (cleaned !== raw) {
      e.clipboardData.setData("text/plain", cleaned);
      e.preventDefault();
    }
  }, true);

  // Layer B: Clean anchors on click, middle-click, and context menu + clean share boxes on click
  for (const evtName of ["click", "auxclick", "contextmenu"]) {
    document.addEventListener(evtName, (e) => {
      const target = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (target) cleanAnchor(target, evtName);
      if (evtName === "click") {
        scanShareInputs();
        setTimeout(scanShareInputs, 150);
      }
    }, true);
  }

  // Layer C: Address bar & share-input hygiene on load / SPA navigation / dialog opens
  const SHARE_SCAN_DEBOUNCE_MS = 300;
  let shareScanTimer = null;
  function scheduleShareScan() {
    if (shareScanTimer !== null) return;
    shareScanTimer = setTimeout(() => {
      shareScanTimer = null;
      scanShareInputs();
    }, SHARE_SCAN_DEBOUNCE_MS);
  }

  function hasRelevantShareMutation(mutations) {
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === "attributes" && m.target && m.target.tagName === "INPUT") {
        return true;
      }
      if (m.type === "childList" && m.addedNodes && m.addedNodes.length > 0) {
        for (let j = 0; j < m.addedNodes.length; j++) {
          if (m.addedNodes[j].nodeType === 1) return true;
        }
      }
    }
    return false;
  }

  document.addEventListener("DOMContentLoaded", () => {
    cleanAddressBar();
    scanShareInputs();
    if (settings.blockPings) {
      const pings = document.querySelectorAll("a[ping]");
      for (const a of pings) a.removeAttribute("ping");
    }
    if (document.body) {
      const obs = new MutationObserver((mutations) => {
        if (hasRelevantShareMutation(mutations)) scheduleShareScan();
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["value"] });
    }
  }, { once: true });
  window.addEventListener("popstate", cleanAddressBar, { passive: true });
  window.addEventListener("yt-navigate-finish", () => {
    cleanAddressBar();
    scheduleShareScan();
  }, { passive: true });

  function applyBundle(bundle) {
    if (!bundle) return;
    if (bundle.settings) settings = LC.normalizeSettings(bundle.settings);
    if (bundle.clearUrlsRaw || bundle.adguardRaw) {
      compiled = LC.compileRules(bundle.clearUrlsRaw || { providers: {} }, bundle.adguardRaw || {});
    }
    cleanAddressBar();
    scanShareInputs();
  }

  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (msg.type === "FB_LC_SYNC") {
      applyBundle(msg);
      return false;
    }
    if (msg.type === "FB_LC_WRITE_CLIPBOARD" && typeof msg.text === "string") {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(msg.text).then(
          () => {
            showToast("Copied clean link");
            sendResponse({ ok: true });
          },
          () => sendResponse({ ok: false })
        );
        return true;
      }
      sendResponse({ ok: false });
      return false;
    }
    return false;
  });

  wrapPageApis();
  browser.runtime.sendMessage({ type: "FB_LC_GET_BUNDLE" })
    .then((bundle) => {
      if (bundle && bundle.ok) applyBundle(bundle);
    })
    .catch(() => {});
})();
