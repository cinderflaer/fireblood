(function (root) {
  "use strict";

  const P = globalThis.FirebloodDL;
  const UI = globalThis.FirebloodDLUI;

  const BTN_CLASS = "fb-dl-x-btn";
  const STYLE_ID = "fb-dl-x-style";

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .${BTN_CLASS} {
        appearance: none;
        border: 0;
        background: transparent;
        color: #71767b;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: color 120ms ease, background 120ms ease;
      }
      .${BTN_CLASS}:hover {
        color: #1d9bf0;
        background: rgba(29, 155, 240, 0.12);
      }
      .${BTN_CLASS}:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 2px; }
    `;
    document.head.appendChild(style);
  }

  function detectXTheme() {
    const bg = getComputedStyle(document.body).backgroundColor || "";
    if (bg.includes("255, 255, 255")) return "x-light";
    if (bg.includes("21, 32, 43")) return "dim";
    return "lights-out";
  }

  function findTweetUrl(article) {
    const statusLink = article.querySelector('a[href*="/status/"] time');
    if (statusLink && statusLink.parentElement && statusLink.parentElement.href) {
      return statusLink.parentElement.href;
    }
    const anyStatus = article.querySelector('a[href*="/status/"]');
    if (anyStatus && anyStatus.href) return anyStatus.href;
    return location.href;
  }

  function collectDirectImages(article) {
    const imgs = article.querySelectorAll('img[src*="pbs.twimg.com/media/"]');
    const urls = [];
    const seen = new Set();
    for (const img of imgs) {
      const orig = P.upgradeTwitterImageUrl(img.src);
      if (orig && !seen.has(orig)) {
        seen.add(orig);
        urls.push(orig);
      }
    }
    return urls;
  }

  function tweetHasMedia(article) {
    return Boolean(
      article.querySelector("video") ||
      article.querySelector('[data-testid="videoPlayer"]') ||
      article.querySelector('img[src*="pbs.twimg.com/media/"]')
    );
  }

  function extractTweetContext(article) {
    const rawUrl = findTweetUrl(article);
    const info = P.parseMediaInfo(rawUrl);
    const textEl = article.querySelector('[data-testid="tweetText"]');
    const handleMatch = info.authorHandle || "";
    const directImageUrls = collectDirectImages(article);
    const hasVideo = Boolean(article.querySelector('video, [data-testid="videoPlayer"]'));

    const rawSnippet = textEl ? textEl.textContent.trim().slice(0, 90) : "";
    const title = rawSnippet || (handleMatch ? `@${handleMatch} post` : "X media");

    return {
      site: "twitter",
      theme: detectXTheme(),
      url: info.canonicalUrl || P.cleanTrackingParams(rawUrl),
      isPlaylist: false,
      defaultPatch: hasVideo ? { mode: "video_audio", container: "mp4" } : { mode: "all_media", container: "mp4" },
      metaHint: {
        title,
        artist: handleMatch ? `@${handleMatch}` : "",
        thumbnail_url: directImageUrls[0] || ""
      },
      directImageUrls,
      getMediaElement: () => article.querySelector("video")
    };
  }

  function scanTweets() {
    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    for (const article of articles) {
      if (article.getAttribute("data-fb-dl-injected") === "1") continue;
      if (!tweetHasMedia(article)) continue;
      const group = article.querySelector('[role="group"]');
      if (!group) continue;
      article.setAttribute("data-fb-dl-injected", "1");

      const btn = UI.el("button", {
        type: "button",
        class: BTN_CLASS,
        "aria-label": "Download post media with Fireblood",
        title: "Download media with Fireblood",
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          UI.openPopover(btn, extractTweetContext(article));
        }
      }, [UI.downloadIcon(17)]);
      group.appendChild(btn);
    }
  }

  function scan() {
    injectStyles();
    scanTweets();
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
  root.FirebloodDLAdapters.twitter = { start, scan };
})(typeof globalThis !== "undefined" ? globalThis : this);
