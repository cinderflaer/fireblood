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

  function svgIcon(paths, size) {
    const s = size || 16;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(s));
    svg.setAttribute("height", String(s));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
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

  function downloadIcon(size) {
    return svgIcon(["M12 4v12", "M7 11l5 5 5-5", "M5 20h14"], size);
  }

  function closeIcon(size) {
    return svgIcon(["M6 6l12 12", "M18 6L6 18"], size);
  }

  function copyIcon(size) {
    return svgIcon([
      "M9 9h10v10H9z",
      "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"
    ], size);
  }

  function folderIcon(size) {
    return svgIcon(["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"], size);
  }

  const POPOVER_CSS = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.4;
      color-scheme: dark;
    }
    *, *::before, *::after { box-sizing: border-box; }

    .fb-panel {
      --bg: #18181b;
      --bg-subtle: #222226;
      --bg-hover: #2a2a30;
      --border: #2f2f36;
      --text: #f4f4f5;
      --muted: #a1a1aa;
      --accent: #e06142;
      --accent-hover: #e97559;
      --accent-ink: #ffffff;
      --ok: #34d399;
      --warn: #f59e0b;
      --err: #f87171;
      position: fixed;
      z-index: 2147483645;
      width: 348px;
      max-width: calc(100vw - 24px);
      max-height: calc(100vh - 24px);
      overflow-y: auto;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 12px;
      box-shadow: 0 18px 44px rgba(0, 0, 0, 0.48), 0 2px 8px rgba(0, 0, 0, 0.32);
      padding: 14px;
    }
    .fb-panel[data-theme="light"] {
      color-scheme: light;
      --bg: #ffffff;
      --bg-subtle: #f4f4f5;
      --bg-hover: #e4e4e7;
      --border: #e4e4e7;
      --text: #18181b;
      --muted: #52525b;
      --accent: #c84b2c;
      --accent-hover: #b34023;
    }
    .fb-panel[data-theme="dim"] {
      --bg: #15202b;
      --bg-subtle: #1e2732;
      --bg-hover: #273340;
      --border: #38444d;
      --text: #f7f9f9;
      --muted: #8b98a5;
      --accent: #1d9bf0;
      --accent-hover: #1a8cd8;
    }
    .fb-panel[data-theme="lights-out"] {
      --bg: #0f0f10;
      --bg-subtle: #18181b;
      --bg-hover: #242428;
      --border: #2f3336;
      --text: #e7e9ea;
      --muted: #71767b;
      --accent: #1d9bf0;
      --accent-hover: #1a8cd8;
    }
    .fb-panel[data-theme="spotify"] {
      --bg: #181818;
      --bg-subtle: #242424;
      --bg-hover: #2e2e2e;
      --border: #333333;
      --text: #ffffff;
      --muted: #a7a7a7;
      --accent: #1db954;
      --accent-hover: #1ed760;
      --accent-ink: #07140b;
    }
    .fb-panel[data-theme="ytmusic"] {
      --bg: #181818;
      --bg-subtle: #242424;
      --bg-hover: #303030;
      --border: #323232;
      --text: #f1f1f1;
      --muted: #aaaaaa;
      --accent: #e06142;
      --accent-hover: #eb7355;
    }

    button:focus-visible, input:focus-visible, select:focus-visible {
      outline: 2px solid var(--accent);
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
      gap: 6px;
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 2px;
    }
    .fb-site { font-weight: 600; color: var(--text); }
    .fb-title {
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .fb-icon-btn {
      appearance: none;
      border: 0;
      background: transparent;
      color: var(--muted);
      width: 28px;
      height: 28px;
      border-radius: 6px;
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
      margin-bottom: 5px;
    }
    .fb-presets {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .fb-chip {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--text);
      font-size: 11px;
      font-weight: 500;
      padding: 4px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .fb-chip:hover { background: var(--bg-hover); }
    .fb-chip[aria-pressed="true"] {
      border-color: var(--accent);
      color: var(--accent);
    }

    .fb-seg {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      background: var(--bg-subtle);
      padding: 3px;
      border-radius: 8px;
    }
    .fb-seg button {
      appearance: none;
      border: 0;
      background: transparent;
      color: var(--muted);
      font-size: 11.5px;
      font-weight: 500;
      padding: 5px 6px;
      border-radius: 6px;
      cursor: pointer;
    }
    .fb-seg button[aria-pressed="true"] {
      background: var(--bg);
      color: var(--text);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
    }

    .fb-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .fb-grid-3 {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 6px;
    }
    .fb-field { display: flex; flex-direction: column; min-width: 0; }
    .fb-select, .fb-input {
      appearance: none;
      width: 100%;
      background: var(--bg-subtle);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 6px 8px;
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
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--muted);
      font-size: 11px;
      padding: 6px 7px;
      border-radius: 7px;
      cursor: pointer;
    }
    .fb-now-btn:hover { color: var(--text); background: var(--bg-hover); }

    .fb-checks {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 12px;
      padding-top: 2px;
    }
    .fb-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      color: var(--text);
      cursor: pointer;
    }
    .fb-check input {
      accent-color: var(--accent);
      margin: 0;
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
      height: 6px;
      border-radius: 99px;
      background: var(--border);
      overflow: hidden;
    }
    .fb-bar-fill {
      height: 100%;
      width: 100%;
      transform-origin: left;
      transform: scaleX(0);
      background: var(--accent);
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
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--text);
      font-size: 12.5px;
      font-weight: 600;
      padding: 8px 12px;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
      flex: 1;
      white-space: nowrap;
    }
    .fb-btn:hover { background: var(--bg-hover); }
    .fb-btn.primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-ink);
    }
    .fb-btn.primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
    .fb-btn.compact { flex: 0 0 auto; padding: 8px 10px; }
    .fb-btn:disabled { opacity: 0.55; cursor: not-allowed; }

    .fb-toast {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 2147483646;
      background: #18181b;
      color: #f4f4f5;
      border: 1px solid #32323a;
      border-radius: 8px;
      padding: 9px 13px;
      font-size: 12.5px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
      max-width: 340px;
    }
  `;

  let activeHost = null;
  let activeCleanup = null;
  let toastTimer = null;
  let toastHost = null;

  function showToast(message) {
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
    }, 3200);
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
    const rect = anchorEl.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const margin = 12;
    let top = rect.bottom + 8;
    let left = rect.right - panelRect.width;

    if (left < margin) left = margin;
    if (left + panelRect.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - panelRect.width - margin);
    }
    if (top + panelRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - panelRect.height - 8);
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
      case "ytmusic": return "YT Music";
      case "spotify": return "Spotify";
      case "twitter": return "X / Twitter";
      default: return "Media";
    }
  }

  async function openPopover(anchorEl, context) {
    if (activeHost && activeHost._anchor === anchorEl) {
      closePopover();
      return;
    }
    closePopover();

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
      "data-theme": context.theme || "dark"
    });

    const meta = P.sanitizeMetaHint(context.metaHint);
    let activeJobId = null;
    let activeJob = null;
    let isSubmitting = false;

    const availableModes = context.site === "twitter"
      ? [
          { id: "video_audio", label: "Video" },
          { id: "gif", label: "GIF" },
          { id: "all_media", label: "All Media" },
          { id: "audio", label: "Audio" },
          { id: "thumbnail", label: "Image" },
          { id: "video_only", label: "Video Only" }
        ]
      : [
          { id: "video_audio", label: "Video+Audio" },
          { id: "audio", label: "Audio" },
          { id: "video_only", label: "Video" },
          { id: "gif", label: "GIF" },
          { id: "thumbnail", label: "Thumb" },
          { id: "all_media", label: "All Media" }
        ];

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
        }, [closeIcon(15)])
      ]);
      panel.appendChild(header);

      const presetRow = el("div", { class: "fb-section" }, [
        el("span", { class: "fb-label", text: "Presets" }),
        el("div", { class: "fb-presets" }, P.QUICK_PRESETS.map((preset) =>
          el("button", {
            type: "button",
            class: "fb-chip",
            "aria-pressed": "false",
            text: preset.label,
            onclick: () => {
              Object.assign(opts, P.normalizeDownloadOptions(Object.assign({}, opts, preset.patch)));
              render();
            }
          })
        ))
      ]);
      panel.appendChild(presetRow);

      const modeRow = el("div", { class: "fb-section" }, [
        el("span", { class: "fb-label", text: "Mode" }),
        el("div", { class: "fb-seg", role: "group", "aria-label": "Download mode" }, availableModes.map((m) =>
          el("button", {
            type: "button",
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
      ]);
      panel.appendChild(modeRow);

      if (opts.mode === "audio") {
        const audioGrid = el("div", { class: "fb-section fb-grid" }, [
          makeSelect("Format", opts.container, P.AUDIO_CONTAINERS.map((c) => [c, c.toUpperCase()]), (v) => {
            opts.container = v;
            if (v === "flac" || v === "wav") opts.audio_bitrate = "lossless";
            render();
          }),
          makeSelect("Bitrate", opts.audio_bitrate, P.BITRATES.map((b) => [b, b === "lossless" ? "Lossless" : b]), (v) => {
            opts.audio_bitrate = v;
          })
        ]);
        panel.appendChild(audioGrid);
      } else if (opts.mode === "video_audio" || opts.mode === "video_only") {
        const videoGrid = el("div", { class: "fb-section fb-grid" }, [
          makeSelect("Container", opts.container, P.VIDEO_CONTAINERS.map((c) => [c, c.toUpperCase()]), (v) => {
            opts.container = v;
          }),
          makeSelect("Quality", opts.quality, P.QUALITIES.map((q) => [q, q === "best" ? "Best available" : `${q}p`]), (v) => {
            opts.quality = v;
          }),
          makeSelect("FPS", opts.fps, [["auto", "Auto"], ["60", "60 fps"], ["30", "30 fps"]], (v) => {
            opts.fps = v;
          }),
          makeSelect("Codec", opts.codec, [["auto", "Auto"], ["avc", "H.264 (AVC)"], ["vp9", "VP9"], ["av1", "AV1"]], (v) => {
            opts.codec = v;
          })
        ]);
        panel.appendChild(videoGrid);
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
        panel.appendChild(el("div", { class: "fb-section" }, [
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

      const metaSection = el("div", { class: "fb-section fb-grid" }, [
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
      ]);
      panel.appendChild(metaSection);

      const extras = el("div", { class: "fb-section" }, [
        el("div", { class: "fb-checks" }, [
          makeCheckbox("Thumbnail", opts.embed_thumbnail, (checked) => { opts.embed_thumbnail = checked; }),
          makeCheckbox("Chapters", opts.embed_chapters, (checked) => { opts.embed_chapters = checked; }),
          makeCheckbox("SponsorBlock", opts.sponsorblock_remove, (checked) => { opts.sponsorblock_remove = checked; }),
          makeCheckbox("Subtitles", opts.embed_subtitles, (checked) => {
            opts.embed_subtitles = checked;
            render();
          }),
          context.isPlaylist ? makeCheckbox("Playlist", opts.playlist_mode === "playlist", (checked) => {
            opts.playlist_mode = checked ? "playlist" : "single";
          }) : null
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
      panel.appendChild(extras);

      panel.appendChild(el("div", { class: "fb-section" }, [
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

      if (context.site === "spotify" && !hostConnected) {
        panel.appendChild(el("div", {
          class: "fb-note",
          text: "Native host is offline. Cover art saves directly, or copy the yt-dlp search command for audio matching."
        }));
      } else if (!hostConnected) {
        panel.appendChild(el("div", {
          class: "fb-note warn",
          text: "Native host offline. Run fireblood plugins install for direct yt-dlp downloads, or copy the command below."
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
        }, [folderIcon(14), el("span", { text: "Open Folder" })]));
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
              showToast("Download queued");
            } else if (res && res.command) {
              await copyText(res.command);
              showToast(res.error || "Copied fallback yt-dlp command");
            } else {
              showToast((res && res.error) || "Download failed to start");
            }
            render();
          }
        }, [downloadIcon(14), el("span", { text: isSubmitting ? "Starting..." : "Download" })]));
      } else {
        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn primary",
          onclick: async () => {
            const cmd = P.buildYtDlpCommand(context.url, opts, meta);
            const ok = await copyText(cmd);
            showToast(ok ? "Copied yt-dlp command" : "Clipboard blocked");
          }
        }, [copyIcon(14), el("span", { text: "Copy yt-dlp" })]));
      }

      if (directImageUrls.length > 0 && (!hostConnected || opts.mode === "thumbnail")) {
        actions.appendChild(el("button", {
          type: "button",
          class: "fb-btn compact",
          text: directImageUrls.length > 1 ? `Save ${directImageUrls.length} Imgs` : "Save Img",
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
      positionPanel(panel, anchorEl);
    }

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
