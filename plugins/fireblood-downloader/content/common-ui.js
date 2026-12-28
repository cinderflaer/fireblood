(function (root) {
  "use strict";

  const P = globalThis.FirebloodDL;
  const SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === "class") {
          node.className = v;
        } else if (k === "text") {
          node.textContent = String(v);
        } else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, "");
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (Array.isArray(children)) {
      for (const child of children) {
        if (child) node.appendChild(child);
      }
    }
    return node;
  }

  function svgIcon(paths, size, strokeWidth) {
    const s = size || 18;
    const sw = strokeWidth || 1.6;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(s));
    svg.setAttribute("height", String(s));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", String(sw));
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function downloadIcon(size, strokeWidth) {
    return svgIcon(["M12 3v13", "M6.5 11.5L12 17l5.5-5.5", "M4 21h16"], size || 20, strokeWidth || 1.85);
  }

  function closeIcon(size) {
    return svgIcon(["M6 6l12 12", "M18 6L6 18"], size || 16, 1.75);
  }

  function copyIcon(size) {
    return svgIcon([
      "M9 9h10v10H9z",
      "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"
    ], size || 15, 1.6);
  }

  function folderIcon(size) {
    return svgIcon(["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"], size || 15, 1.6);
  }

  function chevronIcon(open) {
    return svgIcon([open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"], 15, 1.75);
  }

  const POPOVER_CSS = `
    :host {
      all: initial;
      font-family: "Roboto", "Arial", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      line-height: 1.4;
      color-scheme: dark;
    }
    *, *::before, *::after { box-sizing: border-box; }

    /* Default: Native YouTube Dark Menu (#282828, white high-contrast pills) */
    .fb-panel {
      --bg: #282828;
      --bg-subtle: rgba(255, 255, 255, 0.08);
      --bg-hover: rgba(255, 255, 255, 0.14);
      --border: rgba(255, 255, 255, 0.1);
      --field-bg: #1c1c1c;
      --text: #f1f1f1;
      --muted: #aaaaaa;
      --cta-bg: #f1f1f1;
      --cta-hover: #d9d9d9;
      --cta-ink: #0f0f0f;
      --chip-active-bg: #f1f1f1;
      --chip-active-ink: #0f0f0f;
      --progress: #ff0033;
      --focus: #f1f1f1;
      --radius: 12px;
      --cta-radius: 18px;
      --ok: #34d399;
      --warn: #f59e0b;
      --err: #ff6b6b;
      position: fixed;
      z-index: 2147483645;
      width: 336px;
      max-width: calc(100vw - 32px);
      max-height: calc(100vh - 32px);
      overflow-y: auto;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: 0 4px 32px rgba(0, 0, 0, 0.56), 0 1px 4px rgba(0, 0, 0, 0.35);
      padding: 14px;
      scrollbar-width: thin;
      scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
    }

    /* Native YouTube Light Menu */
    .fb-panel[data-theme="youtube-light"],
    .fb-panel[data-theme="light"] {
      color-scheme: light;
      --bg: #ffffff;
      --bg-subtle: rgba(0, 0, 0, 0.05);
      --bg-hover: rgba(0, 0, 0, 0.1);
      --border: rgba(0, 0, 0, 0.1);
      --field-bg: #f2f2f2;
      --text: #0f0f0f;
      --muted: #606060;
      --cta-bg: #0f0f0f;
      --cta-hover: #272727;
      --cta-ink: #ffffff;
      --chip-active-bg: #0f0f0f;
      --chip-active-ink: #ffffff;
      --progress: #ff0033;
      --focus: #0f0f0f;
      box-shadow: 0 4px 28px rgba(0, 0, 0, 0.16), 0 1px 4px rgba(0, 0, 0, 0.08);
    }

    /* Native YouTube Music Menu (#212121) */
    .fb-panel[data-theme="ytmusic"] {
      --bg: #212121;
      --bg-subtle: rgba(255, 255, 255, 0.08);
      --bg-hover: rgba(255, 255, 255, 0.14);
      --border: rgba(255, 255, 255, 0.1);
      --field-bg: #181818;
      --text: #ffffff;
      --muted: #aaaaaa;
      --cta-bg: #ffffff;
      --cta-hover: #e5e5e5;
      --cta-ink: #030303;
      --chip-active-bg: #ffffff;
      --chip-active-ink: #030303;
      --progress: #ff0033;
      --focus: #ffffff;
      --radius: 12px;
      --cta-radius: 18px;
    }

    /* Native Spotify Menu (#282828 + #1db954) */
    .fb-panel[data-theme="spotify"] {
      font-family: "CircularSp", "Helvetica Neue", Helvetica, Arial, sans-serif;
      --bg: #282828;
      --bg-subtle: rgba(255, 255, 255, 0.07);
      --bg-hover: rgba(255, 255, 255, 0.13);
      --border: rgba(255, 255, 255, 0.08);
      --field-bg: #1e1e1e;
      --text: #ffffff;
      --muted: #b3b3b3;
      --cta-bg: #1db954;
      --cta-hover: #1ed760;
      --cta-ink: #000000;
      --chip-active-bg: #ffffff;
      --chip-active-ink: #000000;
      --progress: #1db954;
      --focus: #1db954;
      --radius: 8px;
      --cta-radius: 999px;
      box-shadow: 0 16px 24px rgba(0, 0, 0, 0.45), 0 6px 8px rgba(0, 0, 0, 0.25);
    }

    /* Native X / Twitter Dim */
    .fb-panel[data-theme="dim"] {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      --bg: #15202b;
      --bg-subtle: rgba(255, 255, 255, 0.07);
      --bg-hover: rgba(255, 255, 255, 0.12);
      --border: #38444d;
      --field-bg: #1e2732;
      --text: #f7f9f9;
      --muted: #8b98a5;
      --cta-bg: #1d9bf0;
      --cta-hover: #1a8cd8;
      --cta-ink: #ffffff;
      --chip-active-bg: #1d9bf0;
      --chip-active-ink: #ffffff;
      --progress: #1d9bf0;
      --focus: #1d9bf0;
      --radius: 16px;
      --cta-radius: 999px;
      box-shadow: rgba(136, 153, 166, 0.2) 0 0 15px, rgba(136, 153, 166, 0.15) 0 0 3px 1px;
    }

    /* Native X / Twitter Lights Out */
    .fb-panel[data-theme="lights-out"] {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      --bg: #000000;
      --bg-subtle: #16181c;
      --bg-hover: #1d1f23;
      --border: #2f3336;
      --field-bg: #16181c;
      --text: #e7e9ea;
      --muted: #71767b;
      --cta-bg: #eff3f4;
      --cta-hover: #d7dbdc;
      --cta-ink: #0f1419;
      --chip-active-bg: #1d9bf0;
      --chip-active-ink: #ffffff;
      --progress: #1d9bf0;
      --focus: #1d9bf0;
      --radius: 16px;
      --cta-radius: 999px;
      box-shadow: rgba(255, 255, 255, 0.2) 0 0 15px, rgba(255, 255, 255, 0.15) 0 0 3px 1px;
    }

    /* Native X / Twitter Light */
    .fb-panel[data-theme="x-light"] {
      color-scheme: light;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      --bg: #ffffff;
      --bg-subtle: #eff3f4;
      --bg-hover: #e7e7e8;
      --border: #eff3f4;
      --field-bg: #f7f9f9;
      --text: #0f1419;
      --muted: #536471;
      --cta-bg: #0f1419;
      --cta-hover: #272c30;
      --cta-ink: #ffffff;
      --chip-active-bg: #1d9bf0;
      --chip-active-ink: #ffffff;
      --progress: #1d9bf0;
      --focus: #1d9bf0;
      --radius: 16px;
      --cta-radius: 999px;
      box-shadow: rgba(101, 119, 134, 0.2) 0 0 15px, rgba(101, 119, 134, 0.15) 0 0 3px 1px;
    }

    button:focus-visible, input:focus-visible, select:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }

    .fb-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .fb-title-wrap { min-width: 0; flex: 1; }
    .fb-meta-row {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      color: var(--muted);
      margin-bottom: 2px;
    }
    .fb-site { font-weight: 500; color: var(--muted); }
    .fb-title {
      font-size: 13.5px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--text);
    }
    .fb-icon-btn {
      appearance: none;
      border: 0;
      background: transparent;
      color: var(--muted);
      width: 30px;
      height: 30px;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .fb-icon-btn:hover { background: var(--bg-hover); color: var(--text); }

    .fb-section {
      padding-top: 10px;
    }
    .fb-label {
      display: block;
      font-size: 11px;
      font-weight: 500;
      color: var(--muted);
      margin-bottom: 6px;
    }

    .fb-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .fb-chip {
      appearance: none;
      border: 0;
      background: var(--bg-subtle);
      color: var(--text);
      font-size: 12px;
      font-weight: 500;
      height: 30px;
      padding: 0 11px;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      white-space: nowrap;
      transition: background 120ms ease, color 120ms ease;
    }
    .fb-chip:hover { background: var(--bg-hover); }
    .fb-chip[aria-pressed="true"] {
      background: var(--chip-active-bg);
      color: var(--chip-active-ink);
    }

    .fb-chip.pill {
      border-radius: 999px;
      height: 28px;
      font-size: 11.5px;
      padding: 0 10px;
    }

    .fb-adv-toggle {
      appearance: none;
      width: 100%;
      margin-top: 10px;
      border: 0;
      border-top: 1px solid var(--border);
      background: transparent;
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
      padding: 9px 2px 2px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
    }
    .fb-adv-toggle:hover { color: var(--text); }

    .fb-adv-body {
      padding-top: 4px;
    }

    .fb-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .fb-field { display: flex; flex-direction: column; min-width: 0; }
    .fb-select, .fb-input {
      appearance: none;
      width: 100%;
      background: var(--field-bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 6px 9px;
      font-size: 12px;
      font-family: inherit;
    }
    .fb-input.mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-variant-numeric: tabular-nums;
    }

    .fb-clip-row {
      display: grid;
      grid-template-columns: 1fr auto 1fr auto;
      gap: 5px;
      align-items: center;
    }
    .fb-now-btn {
      appearance: none;
      border: 0;
      background: var(--bg-subtle);
      color: var(--text);
      font-size: 11.5px;
      font-weight: 500;
      padding: 6px 8px;
      border-radius: 8px;
      cursor: pointer;
    }
    .fb-now-btn:hover { background: var(--bg-hover); }

    .fb-checks {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 12px;
      padding-top: 2px;
    }
    .fb-check {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      color: var(--text);
      cursor: pointer;
      user-select: none;
    }
    .fb-check input[type="checkbox"] {
      appearance: none;
      -webkit-appearance: none;
      position: relative;
      width: 15px;
      height: 15px;
      margin: 0;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.24);
      background: #2a2a2a;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 120ms ease, border-color 120ms ease;
    }
    .fb-check input[type="checkbox"]:hover {
      border-color: rgba(255, 255, 255, 0.42);
    }
    .fb-check input[type="checkbox"]:checked {
      background: var(--cta-bg);
      border-color: var(--cta-bg);
    }
    .fb-check input[type="checkbox"]:checked::after {
      content: "";
      position: absolute;
      left: 4px;
      top: 1px;
      width: 4px;
      height: 8px;
      border: solid var(--cta-ink);
      border-width: 0 2px 2px 0;
      transform: rotate(45deg);
    }
    .fb-panel[data-theme="youtube-light"] .fb-check input[type="checkbox"],
    .fb-panel[data-theme="light"] .fb-check input[type="checkbox"],
    .fb-panel[data-theme="x-light"] .fb-check input[type="checkbox"] {
      background: #f2f2f2;
      border-color: rgba(0, 0, 0, 0.26);
    }
    .fb-panel[data-theme="youtube-light"] .fb-check input[type="checkbox"]:checked,
    .fb-panel[data-theme="light"] .fb-check input[type="checkbox"]:checked,
    .fb-panel[data-theme="x-light"] .fb-check input[type="checkbox"]:checked {
      background: var(--cta-bg);
      border-color: var(--cta-bg);
    }

    .fb-note {
      font-size: 11.5px;
      color: var(--muted);
      background: var(--bg-subtle);
      border-radius: 8px;
      padding: 8px 10px;
      margin-top: 10px;
    }
    .fb-note.warn { color: var(--warn); }

    .fb-progress-wrap {
      margin-top: 10px;
      background: var(--bg-subtle);
      border-radius: 8px;
      padding: 8px 10px;
    }
    .fb-progress-meta {
      display: flex;
      justify-content: space-between;
      font-size: 11.5px;
      margin-bottom: 5px;
      font-variant-numeric: tabular-nums;
    }
    .fb-bar {
      height: 4px;
      border-radius: 99px;
      background: var(--border);
      overflow: hidden;
    }
    .fb-bar-fill {
      height: 100%;
      width: 100%;
      transform-origin: left;
      transform: scaleX(0);
      background: var(--progress);
      transition: transform 150ms ease;
    }

    .fb-actions {
      display: flex;
      gap: 8px;
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
    }
    .fb-btn {
      appearance: none;
      border: 0;
      background: var(--bg-subtle);
      color: var(--text);
      font-size: 13px;
      font-weight: 500;
      height: 36px;
      padding: 0 14px;
      border-radius: var(--cta-radius);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
      flex: 1;
      white-space: nowrap;
      transition: background 120ms ease;
    }
    .fb-btn:hover { background: var(--bg-hover); }
    .fb-btn.primary {
      background: var(--cta-bg);
      color: var(--cta-ink);
      font-weight: 600;
    }
    .fb-btn.primary:hover { background: var(--cta-hover); }
    .fb-btn.compact { flex: 0 0 auto; padding: 0 12px; }
    .fb-btn:disabled { opacity: 0.55; cursor: not-allowed; }

    .fb-toast {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 2147483646;
      background: #212121;
      color: #f1f1f1;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      padding: 9px 14px;
      font-size: 12.5px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      max-width: 340px;
    }
  `;

  let activeHost = null;
  let activeCleanup = null;
  let toastTimer = null;
  let toastHost = null;

  function showToast(message, durationMs) {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.setAttribute("data-fb-dl-toast", "");
      toastHost.attachShadow({ mode: "open" });
      document.documentElement.appendChild(toastHost);
    }
    const sr = toastHost.shadowRoot;
    while (sr.firstChild) sr.removeChild(sr.firstChild);
    sr.appendChild(el("style", { text: POPOVER_CSS }));
    sr.appendChild(el("div", { class: "fb-toast", role: "status", text: message }));
    toastTimer = setTimeout(() => {
      if (toastHost && toastHost.parentNode) {
        toastHost.parentNode.removeChild(toastHost);
      }
      toastHost = null;
      toastTimer = null;
    }, durationMs || 3200);
  }

  function closePopover() {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    if (activeHost && activeHost.parentNode) {
      activeHost.parentNode.removeChild(activeHost);
    }
    activeHost = null;
  }

  function positionPanel(panel, anchorEl) {
    const margin = 16;
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const rect = anchorEl.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const pw = panelRect.width || 336;
    const ph = panelRect.height || 260;

    // Prefer aligning popover cleanly under the anchor button; flip above only if below overflows
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    let top;
    if (spaceBelow >= ph + 8 || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + 8, vh - ph - margin);
    } else {
      top = Math.max(margin, rect.top - ph - 8);
    }
    if (top < margin) top = margin;

    // Align horizontally to the anchor's left (or right if near viewport edge), strictly within margin
    let left = rect.left;
    if (left + pw > vw - margin) {
      left = rect.right - pw;
    }
    if (left + pw > vw - margin) {
      left = vw - pw - margin;
    }
    if (left < margin) {
      left = margin;
    }

    panel.style.top = `${Math.round(top)}px`;
    panel.style.left = `${Math.round(left)}px`;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true, () => false);
    }
    return Promise.resolve(false);
  }

  function sendBg(message) {
    return browser.runtime.sendMessage(message).catch((err) => ({
      ok: false,
      error: err && err.message ? err.message : "Extension messaging failed"
    }));
  }

  function siteDisplayName(site) {
    switch (site) {
      case "youtube": return "YouTube";
      case "ytmusic": return "YouTube Music";
      case "spotify": return "Spotify";
      case "twitter": return "X";
      default: return "Media";
    }
  }

  async function openPopover(anchorEl, context) {
    if (activeHost && activeHost._anchor === anchorEl) {
      closePopover();
      return;
    }
    closePopover();
    document.dispatchEvent(new Event("fireblood:popover-open:downloader"));

    const stateRes = await sendBg({ type: "FB_DL_GET_STATE" });
    const bgState = stateRes && stateRes.ok ? stateRes.state : null;
    const hostConnected = Boolean(bgState && bgState.host && bgState.host.connected);
    const initialDefaults = bgState && bgState.defaults ? bgState.defaults : P.DEFAULT_OPTIONS;
    const opts = P.normalizeDownloadOptions(Object.assign({}, initialDefaults, context.defaultPatch || {}));
    if (context.site === "spotify" || context.site === "ytmusic") {
      opts.mode = context.defaultPatch && context.defaultPatch.mode ? context.defaultPatch.mode : "audio";
      if (!P.AUDIO_CONTAINERS.includes(opts.container)) opts.container = "mp3";
    }

    const host = document.createElement("div");
    host.setAttribute("data-fb-dl-popover", "");
    host._anchor = anchorEl;
    const sr = host.attachShadow({ mode: "open" });
    sr.appendChild(el("style", { text: POPOVER_CSS }));

    const panel = el("div", {
      class: "fb-panel",
      role: "dialog",
      "aria-label": `${siteDisplayName(context.site)} download options`,
      "data-theme": context.theme || "youtube-dark"
    });

    const meta = P.sanitizeMetaHint(context.metaHint);
    let activeJobId = null;
    let activeJob = null;
    let isSubmitting = false;
    let showAdvanced = false;

    const primaryModes = context.site === "twitter"
      ? [
          { id: "video_audio", label: "Video" },
          { id: "gif", label: "GIF" },
          { id: "all_media", label: "All Media" },
          { id: "audio", label: "Audio" }
        ]
      : context.site === "spotify" || context.site === "ytmusic"
        ? [
            { id: "audio", label: "Audio" },
            { id: "video_audio", label: "Video" },
            { id: "thumbnail", label: "Cover" }
          ]
        : [
            { id: "video_audio", label: "Video" },
            { id: "audio", label: "Audio" },
            { id: "video_only", label: "Muted" },
            { id: "thumbnail", label: "Thumbnail" }
          ];

    function makeSelect(labelText, current, options, onChange) {
      const sel = el("select", {
        class: "fb-select",
        "aria-label": labelText,
        onchange: (e) => onChange(e.target.value)
      }, options.map(([val, text]) =>
        el("option", { value: val, text, selected: String(current) === String(val) })
      ));
      return el("label", { class: "fb-field" }, [
        el("span", { class: "fb-label", text: labelText }),
        sel
      ]);
    }

    function makeCheckbox(labelText, checked, onChange) {
      return el("label", { class: "fb-check" }, [
        el("input", {
          type: "checkbox",
          checked: Boolean(checked),
          onchange: (e) => onChange(Boolean(e.target.checked))
        }),
        el("span", { text: labelText })
      ]);
    }

    function render() {
      while (panel.firstChild) panel.removeChild(panel.firstChild);

      const header = el("div", { class: "fb-head" }, [
        el("div", { class: "fb-title-wrap" }, [
          el("div", { class: "fb-meta-row" }, [
            el("span", { class: "fb-site", text: siteDisplayName(context.site) }),
            meta.artist ? el("span", { text: `· ${meta.artist}` }) : null
          ]),
          el("div", { class: "fb-title", text: meta.title || context.url, title: meta.title || context.url })
        ]),
        el("button", {
          type: "button",
          class: "fb-icon-btn",
          "aria-label": "Close download panel",
          onclick: closePopover
        }, [closeIcon(16)])
      ]);
      panel.appendChild(header);

      // Mode chips
      panel.appendChild(el("div", { class: "fb-section" }, [
        el("div", { class: "fb-chips", role: "group", "aria-label": "Download mode" }, primaryModes.map((m) =>
          el("button", {
            type: "button",
            class: "fb-chip",
            "aria-pressed": opts.mode === m.id ? "true" : "false",
            text: m.label,
            onclick: () => {
              opts.mode = m.id;
              if (m.id === "audio" && !P.AUDIO_CONTAINERS.includes(opts.container)) opts.container = "mp3";
              if ((m.id === "video_audio" || m.id === "video_only") && !P.VIDEO_CONTAINERS.includes(opts.container)) opts.container = "mp4";
              if (m.id === "gif") opts.container = "gif";
              render();
            }
          })
        ))
      ]));

      // Quick format & quality chips (compact, 1-click native look)
      if (opts.mode === "audio") {
        panel.appendChild(el("div", { class: "fb-section" }, [
          el("span", { class: "fb-label", text: "Format" }),
          el("div", { class: "fb-chips" }, P.AUDIO_CONTAINERS.map((c) =>
            el("button", {
              type: "button",
              class: "fb-chip pill",
              "aria-pressed": opts.container === c ? "true" : "false",
              text: c.toUpperCase(),
              onclick: () => {
                opts.container = c;
                if (c === "flac" || c === "wav") opts.audio_bitrate = "lossless";
                render();
              }
            })
          ))
        ]));
      } else if (opts.mode === "video_audio" || opts.mode === "video_only") {
        const quickQualities = [
          ["best", "Best"],
          ["2160", "4K"],
          ["1080", "1080p"],
          ["720", "720p"],
          ["480", "480p"]
        ];
        panel.appendChild(el("div", { class: "fb-section" }, [
          el("span", { class: "fb-label", text: "Quality & Format" }),
          el("div", { class: "fb-chips" }, [
            ...quickQualities.map(([q, lbl]) =>
              el("button", {
                type: "button",
                class: "fb-chip pill",
                "aria-pressed": opts.quality === q ? "true" : "false",
                text: lbl,
                onclick: () => { opts.quality = q; render(); }
              })
            ),
            ...P.VIDEO_CONTAINERS.map((c) =>
              el("button", {
                type: "button",
                class: "fb-chip pill",
                "aria-pressed": opts.container === c ? "true" : "false",
                text: c.toUpperCase(),
                onclick: () => { opts.container = c; render(); }
              })
            )
          ])
        ]));
      }

      // Quick hygiene toggle row
      const quickToggles = el("div", { class: "fb-section" }, [
        el("div", { class: "fb-chips" }, [
          el("button", {
            type: "button",
            class: "fb-chip pill",
            "aria-pressed": opts.metadata_mode === "strip" ? "true" : "false",
            text: "Clean / Strip Metadata",
            onclick: () => {
              opts.metadata_mode = opts.metadata_mode === "strip" ? "embed" : "strip";
              opts.embed_thumbnail = opts.metadata_mode === "embed";
              opts.embed_chapters = opts.metadata_mode === "embed";
              render();
            }
          }),
          context.isPlaylist ? el("button", {
            type: "button",
            class: "fb-chip pill",
            "aria-pressed": opts.playlist_mode === "playlist" ? "true" : "false",
            text: "Full Playlist",
            onclick: () => {
              opts.playlist_mode = opts.playlist_mode === "playlist" ? "single" : "playlist";
              render();
            }
          }) : null
        ])
      ]);
      panel.appendChild(quickToggles);

      // Expandable More Options drawer
      panel.appendChild(el("button", {
        type: "button",
        class: "fb-adv-toggle",
        "aria-expanded": showAdvanced ? "true" : "false",
        onclick: () => {
          showAdvanced = !showAdvanced;
          render();
        }
      }, [
        el("span", { text: showAdvanced ? "Hide advanced options" : "More options (clip, codec, metadata, subs…)" }),
        chevronIcon(showAdvanced)
      ]));

      if (showAdvanced) {
        const adv = el("div", { class: "fb-adv-body" });

        if (opts.mode === "audio") {
          adv.appendChild(el("div", { class: "fb-section fb-grid" }, [
            makeSelect("Bitrate", opts.audio_bitrate, P.BITRATES.map((b) => [b, b === "lossless" ? "Lossless" : b]), (v) => {
              opts.audio_bitrate = v;
            }),
            makeSelect("Metadata", opts.metadata_mode, [
              ["embed", "Embed tags"],
              ["strip", "Strip all"],
              ["scramble", "Scramble tags"]
            ], (v) => { opts.metadata_mode = v; })
          ]));
        } else if (opts.mode === "video_audio" || opts.mode === "video_only") {
          adv.appendChild(el("div", { class: "fb-section fb-grid" }, [
            makeSelect("FPS", opts.fps, [["auto", "Auto"], ["60", "60 fps"], ["30", "30 fps"]], (v) => {
              opts.fps = v;
            }),
            makeSelect("Codec", opts.codec, [["auto", "Auto"], ["avc", "H.264 (AVC)"], ["vp9", "VP9"], ["av1", "AV1"]], (v) => {
              opts.codec = v;
            })
          ]));
          adv.appendChild(el("div", { class: "fb-section fb-grid" }, [
            makeSelect("Metadata", opts.metadata_mode, [
              ["embed", "Embed tags"],
              ["strip", "Strip all"],
              ["scramble", "Scramble tags"]
            ], (v) => { opts.metadata_mode = v; }),
            makeSelect("Filename", opts.filename_template, [
              ["title", "Title"],
              ["artist_title", "Artist - Title"],
              ["uploader_title", "Uploader - Title"],
              ["date_title", "Date - Title"],
              ["random", "Random ID"]
            ], (v) => { opts.filename_template = v; })
          ]));
        }

        if (opts.mode === "audio") {
          adv.appendChild(el("div", { class: "fb-section" }, [
            makeSelect("Filename", opts.filename_template, [
              ["artist_title", "Artist - Title"],
              ["title", "Title"],
              ["uploader_title", "Uploader - Title"],
              ["date_title", "Date - Title"],
              ["random", "Random ID"]
            ], (v) => { opts.filename_template = v; })
          ]));
        }

        if (opts.mode !== "thumbnail" && context.site !== "spotify") {
          const getCurTime = () => {
            const mediaEl = typeof context.getMediaElement === "function" ? context.getMediaElement() : null;
            return mediaEl ? P.formatTime(mediaEl.currentTime || 0) : "00:00";
          };
          const startInput = el("input", {
            type: "text",
            class: "fb-input mono",
            placeholder: "00:00",
            value: opts.clip_start,
            "aria-label": "Clip start time",
            oninput: (e) => { opts.clip_start = e.target.value; }
          });
          const endInput = el("input", {
            type: "text",
            class: "fb-input mono",
            placeholder: "end",
            value: opts.clip_end,
            "aria-label": "Clip end time",
            oninput: (e) => { opts.clip_end = e.target.value; }
          });
          adv.appendChild(el("div", { class: "fb-section" }, [
            el("span", { class: "fb-label", text: "Trim / Clip" }),
            el("div", { class: "fb-clip-row" }, [
              startInput,
              el("button", {
                type: "button",
                class: "fb-now-btn",
                text: "In",
                title: "Set start to current playback time",
                onclick: () => {
                  opts.clip_start = getCurTime();
                  startInput.value = opts.clip_start;
                }
              }),
              endInput,
              el("button", {
                type: "button",
                class: "fb-now-btn",
                text: "Out",
                title: "Set end to current playback time",
                onclick: () => {
                  opts.clip_end = getCurTime();
                  endInput.value = opts.clip_end;
                }
              })
            ])
          ]));
        }

        const extras = el("div", { class: "fb-section" }, [
          el("div", { class: "fb-checks" }, [
            makeCheckbox("Cover / Thumb", opts.embed_thumbnail, (checked) => { opts.embed_thumbnail = checked; }),
            makeCheckbox("Chapters", opts.embed_chapters, (checked) => { opts.embed_chapters = checked; }),
            context.site === "youtube" ? makeCheckbox("SponsorBlock", opts.sponsorblock_remove, (checked) => { opts.sponsorblock_remove = checked; }) : null,
            makeCheckbox("Subtitles", opts.embed_subtitles, (checked) => {
              opts.embed_subtitles = checked;
              render();
            })
          ])
        ]);
        if (opts.embed_subtitles) {
          extras.appendChild(el("div", { style: "margin-top:6px" }, [
            el("input", {
              type: "text",
              class: "fb-input mono",
              placeholder: "en,de",
              value: opts.subtitle_langs,
              "aria-label": "Subtitle languages",
              oninput: (e) => { opts.subtitle_langs = e.target.value; }
            })
          ]));
        }
        adv.appendChild(extras);

        adv.appendChild(el("div", { class: "fb-section" }, [
          el("div", { class: "fb-field" }, [
            el("span", { class: "fb-label", text: "Subfolder (optional)" }),
            el("input", {
              type: "text",
              class: "fb-input",
              placeholder: "Music/Saved",
              value: opts.subfolder,
              oninput: (e) => { opts.subfolder = e.target.value; }
            })
          ])
        ]));

        panel.appendChild(adv);
      }

      if (!hostConnected) {
        panel.appendChild(el("div", {
          class: "fb-note warn",
          text: "Native host offline — copy the yt-dlp command or run fireblood plugins install."
        }));
      }

      if (activeJob) {
        const pct = Math.round(activeJob.percent || 0);
        const statusText = activeJob.status === "complete"
          ? "Saved"
          : activeJob.status === "error"
            ? (activeJob.error || "Failed")
            : activeJob.status === "cancelled"
              ? "Cancelled"
              : [activeJob.stage || "downloading", `${pct}%`, activeJob.speed, activeJob.eta].filter(Boolean).join(" · ");
        panel.appendChild(el("div", { class: "fb-progress-wrap" }, [
          el("div", { class: "fb-progress-meta" }, [
            el("span", { text: statusText })
          ]),
          el("div", { class: "fb-bar" }, [
            el("div", { class: "fb-bar-fill", style: `transform:scaleX(${pct / 100})` })
          ])
        ]));
      }

      const actions = el("div", { class: "fb-actions" });
      const directImageUrls = Array.isArray(context.directImageUrls) ? context.directImageUrls.filter(Boolean) : [];

      if (activeJob && (activeJob.status === "queued" || activeJob.status === "downloading" || activeJob.status === "postprocessing")) {
        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn",
          text: "Cancel",
          onclick: async () => {
            await sendBg({ type: "FB_DL_CANCEL", jobId: activeJobId });
          }
        }));
      } else if (activeJob && activeJob.status === "complete" && activeJob.output_path) {
        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn primary",
          onclick: () => sendBg({ type: "FB_DL_OPEN_FOLDER", path: activeJob.output_path })
        }, [folderIcon(15), el("span", { text: "Open Folder" })]));
      } else if (hostConnected) {
        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn primary",
          disabled: isSubmitting,
          onclick: async () => {
            isSubmitting = true;
            render();
            const res = await sendBg({
              type: "FB_DL_START",
              url: context.url,
              options: opts,
              meta_hint: meta
            });
            isSubmitting = false;
            if (res && res.ok) {
              activeJobId = res.jobId;
              activeJob = res.job;
              showToast("Download started");
            } else if (res && res.command) {
              await copyText(res.command);
              showToast(res.error || "Copied fallback yt-dlp command");
            } else {
              showToast((res && res.error) || "Download failed to start");
            }
            render();
          }
        }, [downloadIcon(16), el("span", { text: isSubmitting ? "Starting..." : "Download" })]));

        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn compact",
          title: "Copy yt-dlp command",
          "aria-label": "Copy yt-dlp command",
          onclick: async () => {
            const cmd = P.buildYtDlpCommand(context.url, opts, meta);
            const ok = await copyText(cmd);
            showToast(ok ? "Copied yt-dlp command" : "Clipboard blocked");
          }
        }, [copyIcon(15)]));
      } else {
        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn primary",
          onclick: async () => {
            const cmd = P.buildYtDlpCommand(context.url, opts, meta);
            const ok = await copyText(cmd);
            showToast(ok ? "Copied yt-dlp command" : "Clipboard blocked");
          }
        }, [copyIcon(15), el("span", { text: "Copy yt-dlp" })]));
      }

      if (directImageUrls.length > 0 && (!hostConnected || opts.mode === "thumbnail")) {
        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn compact",
          text: directImageUrls.length > 1 ? `Save ${directImageUrls.length}` : "Save Img",
          onclick: async () => {
            let count = 0;
            for (let i = 0; i < directImageUrls.length; i += 1) {
              const imgUrl = directImageUrls[i];
              const suffix = directImageUrls.length > 1 ? `_${i + 1}` : "";
              const filename = P.buildSuggestedFilename(opts, { title: `${meta.title || "media"}${suffix}` }, "jpg");
              const res = await sendBg({ type: "FB_DL_DIRECT_DOWNLOAD", url: imgUrl, filename });
              if (res && res.ok) count += 1;
            }
            showToast(count > 0 ? `Saved ${count} image(s)` : "Image save failed");
          }
        }));
      }

      panel.appendChild(actions);
      requestAnimationFrame(() => positionPanel(panel, anchorEl));
    }

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closePopover();
      }
    };
    const onPointerDown = (e) => {
      if (host.contains(e.target) || anchorEl.contains(e.target)) return;
      if (e.composedPath && e.composedPath().includes(panel)) return;
      closePopover();
    };
    const onRuntimeMsg = (msg) => {
      if (!msg || msg.type !== "FB_DL_JOB_UPDATE" || !msg.job) return;
      if (activeJobId && msg.job.id === activeJobId) {
        activeJob = msg.job;
        if (msg.job.stage === "browser_download") {
          closePopover();
          showToast("Downloading in Fireblood Downloads", 1800);
          return;
        }
        render();
      }
    };
    const onResize = () => positionPanel(panel, anchorEl);

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize, { passive: true });
    browser.runtime.onMessage.addListener(onRuntimeMsg);

    activeCleanup = () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
      try {
        browser.runtime.onMessage.removeListener(onRuntimeMsg);
      } catch (_) {
        // Ignore
      }
    };

    sr.appendChild(panel);
    document.documentElement.appendChild(host);
    activeHost = host;
    render();
    const firstBtn = panel.querySelector("button");
    if (firstBtn) firstBtn.focus();
  }

  document.addEventListener("fireblood:popover-open:music-tweaks", () => {
    closePopover();
  });

  const ui = {
    el,
    svgIcon,
    downloadIcon,
    showToast,
    openPopover,
    closePopover
  };

  root.FirebloodDLUI = ui;
})(typeof globalThis !== "undefined" ? globalThis : this);
