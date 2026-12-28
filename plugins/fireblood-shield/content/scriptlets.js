(function () {
  "use strict";

  const HOST = (location.hostname || "").toLowerCase();
  const isYouTube = HOST === "youtube.com" || HOST.endsWith(".youtube.com");
  const AD_KEYS = ["adPlacements", "playerAds", "adSlots", "adBreakHeartbeatParams"];

  function createPageEmptyArray(win) {
    if (win && typeof cloneInto === "function") {
      try {
        return cloneInto([], win);
      } catch (_) {
        // Fallback below
      }
    }
    if (win && typeof win.Array === "function") {
      return new win.Array();
    }
    return [];
  }

  function pruneAdKeysInObject(obj, win) {
    if (!obj || typeof obj !== "object") return false;
    let changed = false;
    for (let i = 0; i < AD_KEYS.length; i++) {
      const key = AD_KEYS[i];
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        try {
          if (key === "adBreakHeartbeatParams") {
            delete obj[key];
          } else {
            obj[key] = createPageEmptyArray(win);
          }
          changed = true;
        } catch (_) {
          // Ignore non-configurable property
        }
      }
    }
    return changed;
  }

  function installGenericAntiAdblockDefuser(win) {
    if (!win || typeof exportFunction !== "function") return;
    try {
      Object.defineProperty(win, "canRunAds", {
        get: exportFunction(() => true, win),
        set: exportFunction(() => {}, win),
        configurable: true
      });
    } catch (_) {
      // Ignore if locked
    }

    const noop = exportFunction(() => {}, win);
    const noopChain = exportFunction(function () {
      return this;
    }, win);

    const stubNames = ["blockAdBlock", "fuckAdBlock", "sniffAdBlock"];
    for (let i = 0; i < stubNames.length; i++) {
      const name = stubNames[i];
      try {
        if (typeof cloneInto === "function") {
          const stub = cloneInto({}, win);
          stub.onDetected = noopChain;
          stub.onNotDetected = exportFunction(function (fn) {
            if (typeof fn === "function") {
              try {
                fn();
              } catch (_) {
                // Ignore
              }
            }
            return this;
          }, win);
          stub.on = noopChain;
          stub.check = exportFunction(() => false, win);
          stub.clearEvent = noop;
          stub.emitEvent = noop;
          stub.setOption = noopChain;
          Object.defineProperty(win, name, {
            get: exportFunction(() => stub, win),
            set: exportFunction(() => {}, win),
            configurable: true
          });
        }
      } catch (_) {
        // Ignore if page defines non-configurable property
      }
    }
  }

  function installYouTubePlayerPruner(win) {
    if (!win || typeof exportFunction !== "function") return;

    // Prune global ytInitialPlayerResponse immediately if present, and guard assignments.
    try {
      let current = win.ytInitialPlayerResponse;
      if (current && typeof current === "object") {
        pruneAdKeysInObject(current, win);
      }
      Object.defineProperty(win, "ytInitialPlayerResponse", {
        get: exportFunction(() => current, win),
        set: exportFunction((val) => {
          if (val && typeof val === "object") {
            pruneAdKeysInObject(val, win);
          }
          current = val;
        }, win),
        configurable: true
      });
    } catch (_) {
      // Ignore if property cannot be redefined
    }

    // Wrap window.fetch to strip adPlacements/playerAds/adSlots from /youtubei/v1/player JSON.
    const origFetch = win.fetch;
    if (typeof origFetch !== "function") return;

    const wrappedFetch = function (input, init) {
      let url = "";
      try {
        if (typeof input === "string") {
          url = input;
        } else if (input && typeof input.url === "string") {
          url = input.url;
        }
      } catch (_) {
        url = "";
      }

      const promise = origFetch.call(win, input, init);
      if (!url || !url.includes("/youtubei/v1/player")) {
        return promise;
      }

      return promise.then(
        exportFunction((resp) => {
          try {
            if (!resp || !resp.ok || typeof resp.clone !== "function") return resp;
            return resp.clone().json().then(
              exportFunction((data) => {
                try {
                  if (pruneAdKeysInObject(data, win)) {
                    const body = JSON.stringify(data);
                    const headers = new win.Headers(resp.headers);
                    headers.delete("content-length");
                    const respInit = typeof cloneInto === "function"
                      ? cloneInto({ status: resp.status, statusText: resp.statusText }, win)
                      : { status: resp.status, statusText: resp.statusText };
                    respInit.headers = headers;
                    return new win.Response(body, respInit);
                  }
                } catch (_) {
                  return resp;
                }
                return resp;
              }, win),
              exportFunction(() => resp, win)
            );
          } catch (_) {
            return resp;
          }
        }, win)
      );
    };

    try {
      exportFunction(wrappedFetch, win, { defineAs: "fetch" });
    } catch (_) {
      // Ignore if read-only
    }
  }

  function clickIfPresent(selector) {
    const btn = document.querySelector(selector);
    if (btn && typeof btn.click === "function") {
      try {
        btn.click();
        return true;
      } catch (_) {
        // Ignore
      }
    }
    return false;
  }

  let hooksInstalled = false;
  let scriptletsActive = true;

  function installYouTubeSkipAndDefuser() {
    let wasMutedByShield = false;
    let timer = null;

    function tick() {
      if (!scriptletsActive) return;
      // Dismiss anti-adblock enforcement modal if shown and resume playback.
      const enforcement = document.querySelector("ytd-enforcement-message-view-model");
      if (enforcement) {
        enforcement.style.setProperty("display", "none", "important");
        const dialog = enforcement.closest("tp-yt-paper-dialog");
        if (dialog) {
          dialog.style.setProperty("display", "none", "important");
        }
        const backdrops = document.querySelectorAll("tp-yt-iron-overlay-backdrop");
        for (let i = 0; i < backdrops.length; i++) {
          backdrops[i].style.setProperty("display", "none", "important");
        }
        const video = document.querySelector("video.html5-main-video");
        if (video && video.paused) {
          try {
            const p = video.play();
            if (p && typeof p.catch === "function") p.catch(() => {});
          } catch (_) {
            // Ignore
          }
        }
      }

      // Fast-skip & mute residual video ads.
      const player = document.querySelector(".html5-video-player");
      const video = document.querySelector("video.html5-main-video");
      const adShowing = Boolean(
        player && (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"))
      );

      if (adShowing && video) {
        if (!video.muted) {
          video.muted = true;
          wasMutedByShield = true;
        }
        clickIfPresent(".ytp-skip-ad-button");
        clickIfPresent(".ytp-ad-skip-button-modern");
        clickIfPresent(".ytp-ad-skip-button");
        if (Number.isFinite(video.duration) && video.duration > 0) {
          try {
            video.currentTime = video.duration;
          } catch (_) {
            // Ignore
          }
        }
      } else if (wasMutedByShield && video) {
        video.muted = false;
        wasMutedByShield = false;
      }
    }

    function start() {
      if (timer) return;
      tick();
      timer = setInterval(tick, 400);
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      start();
    }
  }

  function applyScriptlets() {
    if (hooksInstalled) return;
    hooksInstalled = true;
    const win = typeof window !== "undefined" ? window.wrappedJSObject : null;
    if (win) {
      installGenericAntiAdblockDefuser(win);
      if (isYouTube) {
        installYouTubePlayerPruner(win);
      }
    }
    if (isYouTube) {
      installYouTubeSkipAndDefuser();
    }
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
    if (!resp || !resp.ok || !resp.enabled || !resp.scriptletsEnabled) {
      scriptletsActive = false;
      return;
    }
    scriptletsActive = true;
    applyScriptlets();
  }

  // Install synchronous early page hooks immediately when running in Gecko content context.
  applyScriptlets();
  init();
})();
