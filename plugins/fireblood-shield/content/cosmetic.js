(function () {
  "use strict";

  const STYLE_ID = "fb-shield-cosmetic";
  const HIDDEN_ATTR = "data-fb-shield-hidden";
  const REPORT_DEBOUNCE_MS = 1200;
  const MUTATION_DEBOUNCE_MS = 250;

  let config = null;
  let observer = null;
  let scanTimer = null;
  let reportTimer = null;
  let pendingHiddenCount = 0;

  const HOST = (location.hostname || "").toLowerCase();

  function isHost(domain) {
    return HOST === domain || HOST.endsWith("." + domain);
  }

  function injectStyle(cssText) {
    if (!cssText || typeof cssText !== "string") return;
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      style.setAttribute("type", "text/css");
    }
    style.textContent = cssText;
    const parent = document.head || document.documentElement;
    if (parent && style.parentNode !== parent) {
      parent.appendChild(style);
    }
  }

  function queueReport(delta) {
    if (delta <= 0) return;
    pendingHiddenCount += delta;
    if (reportTimer) return;
    reportTimer = setTimeout(() => {
      const count = pendingHiddenCount;
      pendingHiddenCount = 0;
      reportTimer = null;
      if (count <= 0) return;
      try {
        browser.runtime.sendMessage({ type: "FB_SHIELD_REPORT_COSMETIC", count });
      } catch (_) {
        // Ignore
      }
    }, REPORT_DEBOUNCE_MS);
  }

  function hideElement(el) {
    if (!el || el.getAttribute(HIDDEN_ATTR) === "1") return false;
    el.setAttribute(HIDDEN_ATTR, "1");
    el.style.setProperty("display", "none", "important");
    return true;
  }

  function hideBySelectors(selectors) {
    let hidden = 0;
    for (let i = 0; i < selectors.length; i++) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selectors[i]);
      } catch (_) {
        continue;
      }
      for (let j = 0; j < nodes.length; j++) {
        if (hideElement(nodes[j])) hidden += 1;
      }
    }
    return hidden;
  }

  function hideSponsoredTweets() {
    let hidden = 0;
    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    for (let i = 0; i < articles.length; i++) {
      const article = articles[i];
      if (article.getAttribute(HIDDEN_ATTR) === "1") continue;
      const spans = article.querySelectorAll("span");
      for (let j = 0; j < spans.length; j++) {
        const text = (spans[j].textContent || "").trim();
        if (text === "Ad" || text === "Promoted") {
          const parent = spans[j].closest('[data-testid="cellInnerDiv"]') || article;
          if (hideElement(parent)) hidden += 1;
          break;
        }
      }
    }
    return hidden;
  }

  function runSponsoredSweep() {
    if (!config || !config.cosmeticEnabled) return;
    let hidden = 0;

    if (isHost("youtube.com")) {
      hidden += hideBySelectors([
        "ytd-ad-slot-renderer",
        "ytd-promoted-sparkles-web-renderer",
        "ytd-in-feed-ad-layout-renderer",
        "ytd-display-ad-renderer",
        "ytd-banner-promo-renderer",
        "ytmusic-mealbar-promo-renderer",
        "#masthead-ad"
      ]);
    } else if (isHost("x.com") || isHost("twitter.com")) {
      hidden += hideSponsoredTweets();
    } else if (isHost("reddit.com")) {
      hidden += hideBySelectors([
        "shreddit-ad-post",
        ".promotedlink",
        "[data-promoted='true']"
      ]);
    } else if (isHost("spotify.com")) {
      hidden += hideBySelectors([
        '[data-testid="billboard-ad"]',
        '[data-testid="ad-slot-container"]',
        '[data-testid="upgrade-button"]'
      ]);
    }

    if (hidden > 0) queueReport(hidden);
  }

  function scheduleSweep() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      runSponsoredSweep();
    }, MUTATION_DEBOUNCE_MS);
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(scheduleSweep);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  function getStaticSponsoredCss() {
    if (isHost("youtube.com")) {
      return [
        "ytd-ad-slot-renderer",
        "ytd-promoted-sparkles-web-renderer",
        "ytd-in-feed-ad-layout-renderer",
        "ytd-display-ad-renderer",
        "ytd-banner-promo-renderer",
        "ytmusic-mealbar-promo-renderer",
        "#masthead-ad"
      ].join(", ") + " { display: none !important; }\n";
    }
    if (isHost("reddit.com")) {
      return "shreddit-ad-post, .promotedlink { display: none !important; }\n";
    }
    if (isHost("spotify.com")) {
      return '[data-testid="billboard-ad"], [data-testid="ad-slot-container"] { display: none !important; }\n';
    }
    return "";
  }

  async function init() {
    if (!HOST) return;
    let resp;
    try {
      resp = await browser.runtime.sendMessage({
        type: "FB_SHIELD_GET_CONTENT_CONFIG",
        host: HOST
      });
    } catch (_) {
      return;
    }
    if (!resp || !resp.ok || !resp.enabled || !resp.cosmeticEnabled) return;
    config = resp;

    const css = (resp.css || "") + "\n" + getStaticSponsoredCss();
    if (css.trim()) {
      injectStyle(css);
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        runSponsoredSweep();
        startObserver();
      }, { once: true });
    } else {
      runSponsoredSweep();
      startObserver();
    }
  }

  init();
})();
