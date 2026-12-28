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
        color: #f4f4f5;
        border: 1px solid #2b2a33;
        border-radius: 8px;
        padding: 8px 12px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
        font-size: 12.5px;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.42);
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

  function wrapPageApis() {
    // Use Firefox wrappedJSObject + exportFunction (zero inline <script> injection, CSP-safe)
    const canExport = typeof exportFunction === "function";
    const pageWin = typeof window !== "undefined" ? window.wrappedJSObject : null;
    if (!canExport || !pageWin) return;

    try {
      const clip = pageWin.navigator && pageWin.navigator.clipboard;
      if (clip && typeof clip.writeText === "function" && !clip.__fbLcWrapped) {
        const origWrite = clip.writeText.bind(clip);
        const wrappedWrite = exportFunction(function (text) {
          const cleaned = cleanTextPayload(String(text || ""), "clipboard-api", true);
          return origWrite(cleaned);
        }, pageWin);
        clip.writeText = wrappedWrite;
        clip.__fbLcWrapped = true;
      }
    } catch (_) {
      // Graceful fallback
    }

    try {
      const nav = pageWin.navigator;
      if (nav && typeof nav.share === "function" && !nav.__fbLcShareWrapped) {
        const origShare = nav.share.bind(nav);
        const wrappedShare = exportFunction(function (data) {
          if (data && typeof data === "object") {
            const cloned = cloneInto({}, pageWin);
            if (typeof data.title === "string") cloned.title = data.title;
            if (typeof data.text === "string") cloned.text = cleanTextPayload(data.text, "share-api", true);
            if (typeof data.url === "string") cloned.url = cleanTextPayload(data.url, "share-api", true);
            return origShare(cloned);
          }
          return origShare(data);
        }, pageWin);
        nav.share = wrappedShare;
        nav.__fbLcShareWrapped = true;
      }
    } catch (_) {
      // Graceful fallback
    }

    try {
      const hist = pageWin.history;
      if (hist && typeof hist.pushState === "function" && !hist.__fbLcHistWrapped) {
        const origPush = hist.pushState.bind(hist);
        const origReplace = hist.replaceState.bind(hist);
        hist.pushState = exportFunction(function (state, title, url) {
          const out = origPush(state, title, url);
          cleanAddressBar();
          return out;
        }, pageWin);
        hist.replaceState = exportFunction(function (state, title, url) {
          const out = origReplace(state, title, url);
          cleanAddressBar();
          return out;
        }, pageWin);
        hist.__fbLcHistWrapped = true;
      }
    } catch (_) {
      // Graceful fallback
    }
  }

  // Layer A: Capture copy events (selected links or share input values)
  document.addEventListener("copy", (e) => {
    if (!settings.enabled || !settings.cleanCopyShare || !compiled) return;
    if (!e.clipboardData) return;
    let raw = "";
    const active = document.activeElement;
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

  // Layer B: Clean anchors on click, middle-click, and context menu
  for (const evtName of ["click", "auxclick", "contextmenu"]) {
    document.addEventListener(evtName, (e) => {
      const target = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (target) cleanAnchor(target, evtName);
    }, true);
  }

  // Layer C: Address bar hygiene on load / SPA navigation
  document.addEventListener("DOMContentLoaded", () => {
    cleanAddressBar();
    if (settings.blockPings) {
      const pings = document.querySelectorAll("a[ping]");
      for (const a of pings) a.removeAttribute("ping");
    }
  }, { once: true });
  window.addEventListener("popstate", cleanAddressBar, { passive: true });
  window.addEventListener("yt-navigate-finish", cleanAddressBar, { passive: true });

  function applyBundle(bundle) {
    if (!bundle) return;
    if (bundle.settings) settings = LC.normalizeSettings(bundle.settings);
    if (bundle.clearUrlsRaw || bundle.adguardRaw) {
      compiled = LC.compileRules(bundle.clearUrlsRaw || { providers: {} }, bundle.adguardRaw || {});
    }
    cleanAddressBar();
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
