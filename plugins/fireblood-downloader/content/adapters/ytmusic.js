(function (root) {
  "use strict";

  const P = globalThis.FirebloodDL;
  const UI = globalThis.FirebloodDLUI;

  const BTN_CLASS = "fb-dl-ytm-btn";
  const STYLE_ID = "fb-dl-ytm-style";

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .${BTN_CLASS} {
        box-sizing: border-box;
        appearance: none;
        border: 0;
        background: transparent;
        color: var(--fb-ytm-icon-color, var(--yt-spec-icon-active-other, var(--ytmusic-text-primary, rgba(255, 255, 255, 0.85))));
        width: 40px;
        height: 40px;
        padding: 8px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: color 120ms cubic-bezier(0.22, 1, 0.36, 1), background-color 120ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .${BTN_CLASS} svg {
        display: block;
        width: 24px;
        height: 24px;
        flex-shrink: 0;
      }
      .${BTN_CLASS}:hover {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.1);
      }
      .${BTN_CLASS}:active {
        transform: scale(0.92);
      }
      .${BTN_CLASS}:focus-visible { outline: 2px solid #ffffff; outline-offset: 2px; }
      .${BTN_CLASS}.fb-dl-ytm-pill {
        width: auto;
        height: 36px;
        padding: 0 14px;
        gap: 6px;
        border-radius: 18px;
        margin-left: 8px;
        background: rgba(255, 255, 255, 0.1);
        color: #f1f1f1;
        font-family: "Roboto", sans-serif;
        font-size: 13px;
        font-weight: 500;
      }
      .${BTN_CLASS}.fb-dl-ytm-pill:hover { background: rgba(255, 255, 255, 0.2); }
    `;
    document.head.appendChild(style);
  }

  function extractPlayerContext() {
    const bar = document.querySelector("ytmusic-player-bar");
    const titleEl = bar ? bar.querySelector(".title") : null;
    const bylineEl = bar ? bar.querySelector(".byline") : null;
    const imgEl = bar ? bar.querySelector("img.image") : null;
    const linkEl = bar ? bar.querySelector("a.ytp-title-link, a[href*='watch?v=']") : null;

    let url = location.href;
    if (linkEl && linkEl.href) {
      url = linkEl.href;
    } else {
      const watchLink = document.querySelector("ytmusic-player-queue-item[selected] a[href*='watch?v=']");
      if (watchLink && watchLink.href) url = watchLink.href;
    }
    const info = P.parseMediaInfo(url);

    let artist = "";
    let album = "";
    if (bylineEl && bylineEl.textContent) {
      const parts = bylineEl.textContent.split("•").map((s) => s.trim()).filter(Boolean);
      artist = parts[0] || "";
      album = parts[1] || "";
    }
    const thumb = imgEl && imgEl.src ? P.sanitizeUrl(imgEl.src) : "";

    return {
      site: "ytmusic",
      theme: "ytmusic",
      url: info.canonicalUrl || P.cleanTrackingParams(url),
      isPlaylist: info.isPlaylist,
      defaultPatch: { mode: "audio", container: "mp3" },
      metaHint: {
        title: titleEl ? titleEl.textContent.trim() : document.title.replace(/\s*-\s*YouTube Music$/, ""),
        artist,
        album,
        thumbnail_url: thumb
      },
      directImageUrls: thumb ? [thumb] : [],
      getMediaElement: () => document.querySelector("video") || document.querySelector("audio")
    };
  }

  function syncNativeIconColor(controls, btn) {
    if (!controls || !btn) return;
    const ref = controls.querySelector(
      ".repeat svg, .shuffle svg, .volume svg, .repeat, .shuffle, .volume, tp-yt-paper-icon-button.toggle-player-page-button"
    );
    if (!ref) return;
    const cs = getComputedStyle(ref);
    const valid = (v) => v && v !== "none" && v !== "transparent" && v !== "rgba(0, 0, 0, 0)" && v !== "rgb(0, 0, 0)";
    const c = valid(cs.stroke) ? cs.stroke : (valid(cs.fill) ? cs.fill : cs.color);
    if (valid(c)) {
      btn.style.setProperty("--fb-ytm-icon-color", c);
    }
  }

  function injectPlayerBarButton() {
    const controls = document.querySelector("ytmusic-player-bar .right-controls-buttons");
    if (!controls) return;
    const existing = controls.querySelector(`.${BTN_CLASS}`);
    if (existing) {
      syncNativeIconColor(controls, existing);
      return;
    }
    const btn = UI.el("button", {
      type: "button",
      class: BTN_CLASS,
      "aria-label": "Download track with Fireblood",
      title: "Download",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        UI.openPopover(btn, extractPlayerContext());
      }
    }, [UI.downloadIcon(24, 1.6)]);
    const expandBtn = controls.querySelector(".toggle-player-page-button, tp-yt-paper-icon-button.toggle-player-page-button");
    if (expandBtn && expandBtn.parentElement === controls) {
      controls.insertBefore(btn, expandBtn);
    } else {
      controls.appendChild(btn);
    }
    syncNativeIconColor(controls, btn);
  }

  function injectHeaderButton() {
    const header =
      document.querySelector("ytmusic-responsive-header-renderer .action-buttons") ||
      document.querySelector("ytmusic-detail-header-renderer #action-buttons") ||
      document.querySelector("ytmusic-editable-playlist-detail-header-renderer #action-buttons");
    if (!header || header.querySelector(`.${BTN_CLASS}`)) return;
    const info = P.parseMediaInfo(location.href);
    const titleEl = document.querySelector("ytmusic-responsive-header-renderer h1, ytmusic-detail-header-renderer h2");
    const btn = UI.el("button", {
      type: "button",
      class: `${BTN_CLASS} fb-dl-ytm-pill`,
      "aria-label": "Download release with Fireblood",
      title: "Download release with Fireblood",
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        UI.openPopover(btn, {
          site: "ytmusic",
          theme: "ytmusic",
          url: info.canonicalUrl || P.cleanTrackingParams(location.href),
          isPlaylist: info.isPlaylist,
          defaultPatch: {
            mode: "audio",
            container: "mp3",
            playlist_mode: info.isPlaylist ? "playlist" : "single"
          },
          metaHint: {
            title: titleEl ? titleEl.textContent.trim() : document.title.replace(/\s*-\s*YouTube Music$/, ""),
            artist: ""
          },
          directImageUrls: [],
          getMediaElement: () => document.querySelector("video")
        });
      }
    }, [UI.downloadIcon(16, 1.75), UI.el("span", { text: "Download" })]);
    header.appendChild(btn);
  }

  function scan() {
    injectStyles();
    injectPlayerBarButton();
    injectHeaderButton();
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
  root.FirebloodDLAdapters.ytmusic = { start, scan };
})(typeof globalThis !== "undefined" ? globalThis : this);
