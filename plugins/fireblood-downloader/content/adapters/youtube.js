(function (root) {
  "use strict";

  const P = globalThis.FirebloodDL;
  const UI = globalThis.FirebloodDLUI;

  const BTN_CLASS = "fb-dl-yt-btn";
  const STYLE_ID = "fb-dl-yt-style";

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .${BTN_CLASS} {
        box-sizing: border-box;
        appearance: none;
        border: 1px solid rgba(255, 255, 255, 0.08);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 40px;
        padding: 0 16px;
        margin: 0 0 0 8px;
        border-radius: 20px;
        font-family: "Roboto", "Arial", sans-serif;
        font-size: 14px;
        font-weight: 500;
        line-height: 40px;
        vertical-align: middle;
        cursor: pointer;
        white-space: nowrap;
        flex-shrink: 0;
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
        transition: background 120ms ease, border-color 120ms ease;
      }
      .${BTN_CLASS} svg {
        display: block;
        flex-shrink: 0;
      }
      .${BTN_CLASS}:hover { background: rgba(255, 255, 255, 0.2); }
      .${BTN_CLASS}[data-theme="youtube-light"] {
        border-color: rgba(0, 0, 0, 0.08);
        background: rgba(0, 0, 0, 0.05);
        color: #0f0f0f;
      }
      .${BTN_CLASS}[data-theme="youtube-light"]:hover { background: rgba(0, 0, 0, 0.1); }
      .${BTN_CLASS}:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
      .${BTN_CLASS}.fb-dl-yt-short {
        margin: 12px 0 0 0;
        padding: 0;
        width: 48px;
        height: 48px;
        border-radius: 50%;
      }
      .${BTN_CLASS}.fb-dl-yt-playlist {
        margin: 8px 0 0 0;
      }
    `;
    document.head.appendChild(style);
  }

  function currentTheme() {
    return document.documentElement.hasAttribute("dark") ? "youtube-dark" : "youtube-light";
  }

  function extractWatchContext(url) {
    const info = P.parseMediaInfo(url || location.href);
    const titleEl =
      document.querySelector("ytd-watch-metadata h1 yt-formatted-string") ||
      document.querySelector("h1.ytd-video-primary-info-renderer");
    const channelEl =
      document.querySelector("ytd-watch-metadata ytd-channel-name a") ||
      document.querySelector("#owner #channel-name a");
    const thumb = info.mediaId ? `https://i.ytimg.com/vi/${info.mediaId}/maxresdefault.jpg` : "";
    return {
      site: "youtube",
      theme: currentTheme(),
      url: info.canonicalUrl || P.cleanTrackingParams(location.href),
      isPlaylist: info.isPlaylist,
      metaHint: {
        title: titleEl ? titleEl.textContent.trim() : document.title.replace(/\s*-\s*YouTube$/, ""),
        artist: channelEl ? channelEl.textContent.trim() : "",
        thumbnail_url: thumb
      },
      directImageUrls: thumb ? [thumb] : [],
      getMediaElement: () => document.querySelector("video.html5-main-video") || document.querySelector("video")
    };
  }

  function makeButton(kind, onClick) {
    const btn = UI.el("button", {
      type: "button",
      class: kind === "short" ? `${BTN_CLASS} fb-dl-yt-short` : kind === "playlist" ? `${BTN_CLASS} fb-dl-yt-playlist` : BTN_CLASS,
      "data-theme": currentTheme(),
      "data-fb-dl-kind": kind,
      "aria-label": "Download with Fireblood",
      title: "Download with Fireblood",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick(btn);
      }
    }, kind === "short"
      ? [UI.downloadIcon(22, 1.85)]
      : [UI.downloadIcon(22, 1.85), UI.el("span", { text: "Download" })]);
    return btn;
  }

  function syncButtonStyleFromSibling(btn, container) {
    if (!btn || !container || typeof getComputedStyle !== "function") return;
    const sibling = container.querySelector(
      "yt-button-view-model button:not(." + BTN_CLASS + "), button.yt-spec-button-shape-next:not(." + BTN_CLASS + ")"
    );
    if (!sibling) return;
    try {
      const cs = getComputedStyle(sibling);
      const h = parseFloat(cs.height);
      if (Number.isFinite(h) && h >= 32 && h <= 48) {
        const px = `${Math.round(h)}px`;
        btn.style.height = px;
        btn.style.lineHeight = px;
        btn.style.borderRadius = `${Math.round(h / 2)}px`;
      }
      if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") {
        btn.style.backgroundColor = cs.backgroundColor;
      }
      if (cs.color) btn.style.color = cs.color;
      if (cs.fontFamily) btn.style.fontFamily = cs.fontFamily;
      if (cs.fontSize) btn.style.fontSize = cs.fontSize;
      if (cs.fontWeight) btn.style.fontWeight = cs.fontWeight;
      if (cs.borderTopWidth && cs.borderTopWidth !== "0px" && cs.borderTopStyle !== "none") {
        btn.style.border = `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`;
      }
      if (cs.boxShadow && cs.boxShadow !== "none") btn.style.boxShadow = cs.boxShadow;
      if (cs.backdropFilter && cs.backdropFilter !== "none") btn.style.backdropFilter = cs.backdropFilter;
    } catch (_) {
      // Keep default CSS geometry
    }
  }

  function injectWatchButton() {
    if (!location.pathname.startsWith("/watch")) return;
    const container =
      document.querySelector("ytd-watch-metadata #top-level-buttons-computed") ||
      document.querySelector("#actions-inner #top-level-buttons-computed") ||
      document.querySelector("#actions-inner #menu");
    if (!container) return;
    const existing = container.querySelector(`.${BTN_CLASS}`);
    if (existing) {
      existing.setAttribute("data-theme", currentTheme());
      syncButtonStyleFromSibling(existing, container);
      return;
    }
    const btn = makeButton("watch", (anchor) => UI.openPopover(anchor, extractWatchContext(location.href)));
    container.appendChild(btn);
    syncButtonStyleFromSibling(btn, container);
  }

  function injectShortButton() {
    if (!location.pathname.startsWith("/shorts/")) return;
    const activeReel = document.querySelector("ytd-reel-video-renderer[is-active]");
    if (!activeReel) return;
    const actions = activeReel.querySelector("#actions");
    if (!actions || actions.querySelector(`.${BTN_CLASS}`)) return;
    const btn = makeButton("short", (anchor) => {
      const ctx = extractWatchContext(location.href);
      ctx.getMediaElement = () => activeReel.querySelector("video") || document.querySelector("video");
      UI.openPopover(anchor, ctx);
    });
    actions.appendChild(btn);
  }

  function injectPlaylistButton() {
    if (location.pathname !== "/playlist") return;
    const header =
      document.querySelector("yt-page-header-view-model .page-header-view-model-wiz__page-header-content-metadata") ||
      document.querySelector("ytd-playlist-header-renderer #action-buttons");
    if (!header || header.querySelector(`.${BTN_CLASS}`)) return;
    const info = P.parseMediaInfo(location.href);
    const titleEl = document.querySelector("ytd-playlist-header-renderer h1, yt-dynamic-sizing-formatted-string");
    const btn = makeButton("playlist", (anchor) => {
      UI.openPopover(anchor, {
        site: "youtube",
        theme: currentTheme(),
        url: info.canonicalUrl || P.cleanTrackingParams(location.href),
        isPlaylist: true,
        defaultPatch: { playlist_mode: "playlist" },
        metaHint: {
          title: titleEl ? titleEl.textContent.trim() : document.title.replace(/\s*-\s*YouTube$/, ""),
          artist: ""
        },
        directImageUrls: [],
        getMediaElement: () => null
      });
    });
    header.appendChild(btn);
  }

  function scan() {
    injectStyles();
    injectWatchButton();
    injectShortButton();
    injectPlaylistButton();
  }

  function start() {
    let rafId = null;
    const schedule = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        scan();
      });
    };
    scan();
    window.addEventListener("yt-navigate-finish", schedule, { passive: true });
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  root.FirebloodDLAdapters = root.FirebloodDLAdapters || {};
  root.FirebloodDLAdapters.youtube = { start, scan };
})(typeof globalThis !== "undefined" ? globalThis : this);
