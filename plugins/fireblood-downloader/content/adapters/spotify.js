(function (root) {
  "use strict";

  const P = globalThis.FirebloodDL;
  const UI = globalThis.FirebloodDLUI;

  const BTN_CLASS = "fb-dl-sp-btn";
  const STYLE_ID = "fb-dl-sp-style";

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .${BTN_CLASS} {
        appearance: none;
        border: 0;
        background: transparent;
        color: #b3b3b3;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        margin-left: 6px;
        transition: color 120ms ease, background 120ms ease;
      }
      .${BTN_CLASS}:hover {
        color: #1db954;
        background: rgba(29, 185, 84, 0.12);
      }
      .${BTN_CLASS}:focus-visible { outline: 2px solid #1db954; outline-offset: 2px; }
      .${BTN_CLASS}.fb-dl-sp-bar {
        width: auto;
        height: 36px;
        padding: 0 14px;
        gap: 6px;
        border-radius: 18px;
        border: 1px solid rgba(255, 255, 255, 0.25);
        color: #ffffff;
        font-family: "CircularSp", "Helvetica Neue", Helvetica, Arial, sans-serif;
        font-size: 13px;
        font-weight: 700;
      }
      .${BTN_CLASS}.fb-dl-sp-bar:hover {
        border-color: #1db954;
        color: #1db954;
        transform: none;
      }
    `;
    document.head.appendChild(style);
  }

  function extractNowPlayingContext() {
    const widget = document.querySelector('[data-testid="now-playing-widget"]');
    const titleEl = widget ? widget.querySelector('[data-testid="context-item-info-title"] a, [data-testid="context-item-info-title"]') : null;
    const artistEl = widget ? widget.querySelector('[data-testid="context-item-info-subtitles"]') : null;
    const imgEl = widget ? widget.querySelector('[data-testid="cover-art-image"], img') : null;
    const cover = imgEl && imgEl.src ? P.sanitizeUrl(imgEl.src) : "";
    const href = titleEl && titleEl.href ? titleEl.href : location.href;
    const info = P.parseMediaInfo(href);

    return {
      site: "spotify",
      theme: "spotify",
      url: info.canonicalUrl || P.cleanTrackingParams(href),
      isPlaylist: info.isPlaylist,
      defaultPatch: { mode: "audio", container: "mp3" },
      metaHint: {
        title: titleEl ? titleEl.textContent.trim() : document.title.replace(/\s*\|\s*Spotify$/, ""),
        artist: artistEl ? artistEl.textContent.trim() : "",
        thumbnail_url: cover
      },
      directImageUrls: cover ? [cover] : [],
      getMediaElement: () => null
    };
  }

  function extractActionBarContext() {
    const info = P.parseMediaInfo(location.href);
    const titleEl = document.querySelector('[data-testid="entityTitle"] h1, h1');
    const coverEl = document.querySelector('img[data-testid="entity-image"], main img[src*="i.scdn.co"]');
    const cover = coverEl && coverEl.src ? P.sanitizeUrl(coverEl.src) : "";
    const artistEl = document.querySelector('[data-testid="creator-link"], [data-testid="entityTitle"] ~ div a');
    return {
      site: "spotify",
      theme: "spotify",
      url: info.canonicalUrl || P.cleanTrackingParams(location.href),
      isPlaylist: info.isPlaylist,
      defaultPatch: {
        mode: "audio",
        container: "mp3",
        playlist_mode: info.isPlaylist ? "playlist" : "single"
      },
      metaHint: {
        title: titleEl ? titleEl.textContent.trim() : document.title.replace(/\s*\|\s*Spotify$/, ""),
        artist: artistEl ? artistEl.textContent.trim() : "",
        thumbnail_url: cover
      },
      directImageUrls: cover ? [cover] : [],
      getMediaElement: () => null
    };
  }

  async function enrichWithOEmbed(ctx) {
    if (ctx.metaHint.title && ctx.metaHint.thumbnail_url) return ctx;
    try {
      const endpoint = `https://open.spotify.com/oembed?url=${encodeURIComponent(ctx.url)}`;
      const res = await fetch(endpoint, { credentials: "omit" });
      if (!res.ok) return ctx;
      const data = await res.json();
      if (data && typeof data === "object") {
        if (!ctx.metaHint.title && typeof data.title === "string") {
          ctx.metaHint.title = data.title;
        }
        if (!ctx.metaHint.thumbnail_url && typeof data.thumbnail_url === "string") {
          const safe = P.sanitizeUrl(data.thumbnail_url);
          if (safe) {
            ctx.metaHint.thumbnail_url = safe;
            if (ctx.directImageUrls.length === 0) ctx.directImageUrls.push(safe);
          }
        }
      }
    } catch (_) {
      // Optional enrichment
    }
    return ctx;
  }

  function injectNowPlayingButton() {
    const widget = document.querySelector('[data-testid="now-playing-widget"]');
    if (!widget || widget.querySelector(`.${BTN_CLASS}`)) return;
    const btn = UI.el("button", {
      type: "button",
      class: BTN_CLASS,
      "aria-label": "Download track with Fireblood",
      title: "Download track with Fireblood",
      onclick: async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const ctx = await enrichWithOEmbed(extractNowPlayingContext());
        UI.openPopover(btn, ctx);
      }
    }, [UI.downloadIcon(16)]);
    widget.appendChild(btn);
  }

  function injectActionBarButton() {
    const bar = document.querySelector('[data-testid="action-bar-row"]');
    if (!bar || bar.querySelector(`.${BTN_CLASS}`)) return;
    const btn = UI.el("button", {
      type: "button",
      class: `${BTN_CLASS} fb-dl-sp-bar`,
      "aria-label": "Download with Fireblood",
      title: "Download with Fireblood",
      onclick: async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const ctx = await enrichWithOEmbed(extractActionBarContext());
        UI.openPopover(btn, ctx);
      }
    }, [UI.downloadIcon(15), UI.el("span", { text: "Download" })]);
    bar.appendChild(btn);
  }

  function scan() {
    injectStyles();
    injectNowPlayingButton();
    injectActionBarButton();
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
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  root.FirebloodDLAdapters = root.FirebloodDLAdapters || {};
  root.FirebloodDLAdapters.spotify = { start, scan };
})(typeof globalThis !== "undefined" ? globalThis : this);
