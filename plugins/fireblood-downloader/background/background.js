(function () {
  "use strict";

  const P = globalThis.FirebloodDL;
  const STORAGE_KEYS = {
    defaults: "fb_dl_defaults",
    history: "fb_dl_history"
  };

  let port = null;
  let seq = 1;
  let reconnectTimer = null;
  let reconnectAttempts = 0;

  const pendingRequests = new Map();
  const activeJobs = new Map();
  const nativeDownloads = new Map();
  let history = [];
  let defaults = P.normalizeDownloadOptions(P.DEFAULT_OPTIONS);

  function isValidLoopbackDownloadUrl(rawUrl) {
    if (typeof rawUrl !== "string") return false;
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (_) {
      return false;
    }
    return parsed.protocol === "http:" &&
      parsed.hostname === "127.0.0.1" &&
      Boolean(parsed.port) &&
      parsed.pathname.startsWith("/dl/") &&
      !parsed.pathname.includes("..");
  }

  const hostState = {
    connected: false,
    connecting: false,
    version: "",
    downloads_dir: "",
    tools: {
      yt_dlp: false,
      ffmpeg: false,
      ffprobe: false,
      spotdl: false,
      gallery_dl: false,
      nix_fallback: false
    },
    last_error: ""
  };

  function nextId(prefix) {
    seq += 1;
    return `${prefix}-${Date.now()}-${seq}`;
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        browser.storage.local.get(keys).then(resolve, () => resolve({}));
      } catch (_) {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    try {
      return browser.storage.local.set(obj).catch(() => {});
    } catch (_) {
      return Promise.resolve();
    }
  }

  function updateBadge() {
    let running = 0;
    for (const job of activeJobs.values()) {
      if (job.status === "queued" || job.status === "downloading" || job.status === "postprocessing") {
        running += 1;
      }
    }
    try {
      browser.browserAction.setBadgeText({ text: running > 0 ? String(running) : "" });
      browser.browserAction.setBadgeBackgroundColor({ color: "#c85a3b" });
    } catch (_) {
      // Ignore if unavailable in context
    }
  }

  function getSnapshot() {
    return {
      host: Object.assign({}, hostState, { tools: Object.assign({}, hostState.tools) }),
      jobs: Array.from(activeJobs.values()),
      history: history.slice(0, P.MAX_HISTORY_ITEMS),
      defaults: Object.assign({}, defaults, { audio_fx: Object.assign({}, defaults.audio_fx) })
    };
  }

  function broadcast(payload) {
    try {
      browser.runtime.sendMessage(payload).catch(() => {});
    } catch (_) {
      // No popup open
    }
    try {
      browser.tabs.query({}).then((tabs) => {
        for (const tab of tabs) {
          if (tab.id != null) {
            browser.tabs.sendMessage(tab.id, payload).catch(() => {});
          }
        }
      }).catch(() => {});
    } catch (_) {
      // Ignore
    }
  }

  function pushHistory(entry) {
    history = [entry, ...history.filter((h) => h.id !== entry.id)].slice(0, P.MAX_HISTORY_ITEMS);
    storageSet({ [STORAGE_KEYS.history]: history });
  }

  function failAllPending(reason) {
    for (const [id, pending] of pendingRequests.entries()) {
      clearTimeout(pending.timer);
      pending.resolve({ id, type: "error", ok: false, error: reason });
    }
    pendingRequests.clear();
  }

  function handleHostMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    const id = msg.id;

    if (msg.type === "pong" && msg.ok) {
      hostState.connected = true;
      hostState.connecting = false;
      hostState.version = typeof msg.version === "string" ? msg.version : "";
      hostState.downloads_dir = typeof msg.downloads_dir === "string" ? msg.downloads_dir : "";
      hostState.last_error = "";
      if (msg.tools && typeof msg.tools === "object") {
        hostState.tools = {
          yt_dlp: Boolean(msg.tools.yt_dlp),
          ffmpeg: Boolean(msg.tools.ffmpeg),
          ffprobe: Boolean(msg.tools.ffprobe),
          spotdl: Boolean(msg.tools.spotdl),
          gallery_dl: Boolean(msg.tools.gallery_dl),
          nix_fallback: Boolean(msg.tools.nix_fallback)
        };
      }
      reconnectAttempts = 0;
      broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
    }

    if (id && pendingRequests.has(id)) {
      const pending = pendingRequests.get(id);
      if (msg.type !== "progress") {
        pendingRequests.delete(id);
        clearTimeout(pending.timer);
        pending.resolve(msg);
      }
    }

    if (id && activeJobs.has(id)) {
      const job = activeJobs.get(id);
      if (msg.type === "browser_download") {
        if (!isValidLoopbackDownloadUrl(msg.url)) {
          job.status = "error";
          job.stage = "error";
          job.error = "Rejected invalid loopback download URL";
          job.updated_at = Date.now();
          pushHistory(Object.assign({}, job));
          updateBadge();
          broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
          return;
        }
        const safeName = P.sanitizeSubfolder(msg.filename || "") || "download.bin";
        job.status = "downloading";
        job.stage = "browser_download";
        job.updated_at = Date.now();
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
        if (browser.downloads && typeof browser.downloads.download === "function") {
          browser.downloads.download({
            url: msg.url,
            filename: safeName,
            conflictAction: "uniquify",
            saveAs: false
          }).then(
            (downloadId) => {
              nativeDownloads.set(downloadId, id);
              job.browser_download_id = downloadId;
              job.updated_at = Date.now();
              broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
            },
            (err) => {
              job.status = "error";
              job.stage = "error";
              job.error = err && err.message ? err.message : "Browser download failed";
              job.updated_at = Date.now();
              pushHistory(Object.assign({}, job));
              updateBadge();
              broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
            }
          );
        }
      } else if (msg.type === "progress") {
        job.status = msg.stage === "postprocessing" ? "postprocessing" : "downloading";
        job.percent = Math.max(0, Math.min(100, Number(msg.percent) || 0));
        job.speed = typeof msg.speed === "string" ? msg.speed : "";
        job.eta = typeof msg.eta === "string" ? msg.eta : "";
        job.stage = typeof msg.stage === "string" ? msg.stage : "downloading";
        job.updated_at = Date.now();
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
      } else if (msg.type === "complete") {
        job.status = "complete";
        job.percent = 100;
        job.speed = "";
        job.eta = "";
        job.stage = "complete";
        job.output_path = typeof msg.output_path === "string" ? msg.output_path : "";
        job.size_bytes = Number(msg.size_bytes) || 0;
        job.updated_at = Date.now();
        pushHistory(Object.assign({}, job));
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
        broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
      } else if (msg.type === "cancelled") {
        job.status = "cancelled";
        job.speed = "";
        job.eta = "";
        job.stage = "cancelled";
        job.updated_at = Date.now();
        pushHistory(Object.assign({}, job));
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
        broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
      } else if (msg.type === "error") {
        job.status = "error";
        job.speed = "";
        job.eta = "";
        job.stage = "error";
        job.error = typeof msg.error === "string" ? msg.error : "Download failed";
        job.updated_at = Date.now();
        pushHistory(Object.assign({}, job));
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
        broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
      }
    }
  }

  function handleHostDisconnect() {
    const err = browser.runtime.lastError ? browser.runtime.lastError.message : "Native host disconnected";
    port = null;
    hostState.connected = false;
    hostState.connecting = false;
    hostState.last_error = err || "Native host unavailable";
    failAllPending(hostState.last_error);

    for (const job of activeJobs.values()) {
      if (job.status === "queued" || job.status === "downloading" || job.status === "postprocessing") {
        job.status = "error";
        job.error = "Native host disconnected";
        job.updated_at = Date.now();
        pushHistory(Object.assign({}, job));
      }
    }
    updateBadge();
    broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
  }

  function connectNativeHost() {
    if (port) return true;
    hostState.connecting = true;
    try {
      port = browser.runtime.connectNative(P.NATIVE_HOST_NAME);
      port.onMessage.addListener(handleHostMessage);
      port.onDisconnect.addListener(handleHostDisconnect);
      return true;
    } catch (err) {
      port = null;
      hostState.connected = false;
      hostState.connecting = false;
      hostState.last_error = err && err.message ? err.message : "Native messaging unavailable";
      return false;
    }
  }

  function sendNative(message, timeoutMs) {
    if (!port && !connectNativeHost()) {
      return Promise.resolve({
        id: message.id,
        type: "error",
        ok: false,
        error: hostState.last_error || "Native host unavailable"
      });
    }
    return new Promise((resolve) => {
      const waitMs = timeoutMs || 15000;
      const timer = setTimeout(() => {
        pendingRequests.delete(message.id);
        resolve({ id: message.id, type: "error", ok: false, error: "Request timed out" });
      }, waitMs);
      pendingRequests.set(message.id, { resolve, timer });
      try {
        port.postMessage(message);
      } catch (err) {
        clearTimeout(timer);
        pendingRequests.delete(message.id);
        hostState.connected = false;
        hostState.last_error = err && err.message ? err.message : "Failed to send message";
        resolve({ id: message.id, type: "error", ok: false, error: hostState.last_error });
      }
    });
  }

  function pingHost() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    return sendNative(P.buildPingRequest(nextId("ping")), 4000).then((res) => {
      if (!res || !res.ok) {
        hostState.connected = false;
        hostState.connecting = false;
        if (res && res.error) hostState.last_error = res.error;
        reconnectAttempts = Math.min(reconnectAttempts + 1, 5);
        broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
      }
      return { ok: Boolean(res && res.ok), host: getSnapshot().host };
    });
  }

  function startDownloadJob(rawUrl, rawOptions, rawMetaHint) {
    let request;
    try {
      const merged = Object.assign({}, defaults, rawOptions || {});
      request = P.buildDownloadRequest(nextId("job"), rawUrl, merged, rawMetaHint);
    } catch (err) {
      return Promise.resolve({ ok: false, error: err.message });
    }

    const fallbackCommand = P.buildYtDlpCommand(request.url, request, request.meta_hint);
    if (!port && !connectNativeHost()) {
      return Promise.resolve({
        ok: false,
        fallback: true,
        error: "Native host is not connected. Copy the yt-dlp command or save direct media instead.",
        command: fallbackCommand
      });
    }

    const job = {
      id: request.id,
      url: request.url,
      site: request.site,
      title: request.meta_hint.title || request.url,
      artist: request.meta_hint.artist || "",
      mode: request.mode,
      container: request.container,
      quality: request.quality,
      audio_fx_enabled: Boolean(request.audio_fx && request.audio_fx.enabled),
      status: "queued",
      stage: "queued",
      percent: 0,
      speed: "",
      eta: "",
      output_path: "",
      error: "",
      created_at: Date.now(),
      updated_at: Date.now()
    };

    activeJobs.set(job.id, job);
    updateBadge();
    broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
    broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });

    try {
      port.postMessage(request);
      return Promise.resolve({ ok: true, jobId: job.id, job: Object.assign({}, job), command: fallbackCommand });
    } catch (err) {
      job.status = "error";
      job.error = err && err.message ? err.message : "Native host send failed";
      pushHistory(Object.assign({}, job));
      updateBadge();
      broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
      return Promise.resolve({ ok: false, fallback: true, error: job.error, command: fallbackCommand });
    }
  }

  function cancelJob(jobId) {
    if (!jobId || !activeJobs.has(jobId)) {
      return Promise.resolve({ ok: false, error: "Job not found" });
    }
    return sendNative(P.buildCancelRequest(jobId), 4000).then((res) => {
      const job = activeJobs.get(jobId);
      if (job && (job.status === "queued" || job.status === "downloading" || job.status === "postprocessing")) {
        job.status = "cancelled";
        job.stage = "cancelled";
        job.updated_at = Date.now();
        pushHistory(Object.assign({}, job));
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
      }
      return { ok: Boolean(res && res.ok) };
    });
  }

  function directDownload(url, filename) {
    const safeUrl = P.sanitizeUrl(url);
    if (!safeUrl) return Promise.resolve({ ok: false, error: "Invalid direct download URL" });
    const safeName = P.sanitizeSubfolder(filename || "media.bin") || "media.bin";
    return browser.downloads.download({
      url: safeUrl,
      filename: safeName,
      saveAs: false
    }).then(
      (downloadId) => ({ ok: true, downloadId }),
      (err) => ({ ok: false, error: err && err.message ? err.message : "Browser download failed" })
    );
  }

  function setupContextMenus() {
    try {
      browser.contextMenus.removeAll(() => {
        browser.contextMenus.create({
          id: "fb-dl-context",
          title: "Download with Fireblood",
          contexts: ["page", "link", "video", "audio", "image"],
          documentUrlPatterns: [
            "https://www.youtube.com/*",
            "https://m.youtube.com/*",
            "https://music.youtube.com/*",
            "https://open.spotify.com/*",
            "https://twitter.com/*",
            "https://x.com/*"
          ]
        });
      });
      browser.contextMenus.onClicked.addListener((info, tab) => {
        if (info.menuItemId !== "fb-dl-context") return;
        const candidateUrl = info.linkUrl || info.pageUrl || (tab && tab.url) || "";
        const safeUrl = P.cleanTrackingParams(candidateUrl);
        if (!safeUrl) return;
        if (info.mediaType === "image" && info.srcUrl) {
          const upgraded = P.upgradeTwitterImageUrl(info.srcUrl);
          directDownload(upgraded, P.buildSuggestedFilename(defaults, { title: "image" }, "jpg"));
          return;
        }
        startDownloadJob(safeUrl, defaults, { title: (tab && tab.title) || "" });
      });
    } catch (_) {
      // Ignore if contextMenus unavailable
    }
  }

  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;

    switch (msg.type) {
      case "FB_DL_GET_STATE":
        sendResponse({ ok: true, state: getSnapshot() });
        return false;

      case "FB_DL_PING":
        pingHost().then(sendResponse);
        return true;

      case "FB_DL_PROBE": {
        let req;
        try {
          req = P.buildProbeRequest(nextId("probe"), msg.url);
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
          return false;
        }
        sendNative(req, 20000).then(sendResponse);
        return true;
      }

      case "FB_DL_START":
        startDownloadJob(msg.url, msg.options, msg.meta_hint).then(sendResponse);
        return true;

      case "FB_DL_CANCEL":
        cancelJob(msg.jobId).then(sendResponse);
        return true;

      case "FB_DL_OPEN_FOLDER": {
        let req;
        try {
          req = P.buildOpenFolderRequest(nextId("open"), msg.path);
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
          return false;
        }
        sendNative(req, 5000).then(sendResponse);
        return true;
      }

      case "FB_DL_SAVE_DEFAULTS":
        defaults = P.normalizeDownloadOptions(msg.defaults);
        storageSet({ [STORAGE_KEYS.defaults]: defaults }).then(() => {
          broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
          sendResponse({ ok: true, defaults });
        });
        return true;

      case "FB_DL_CLEAR_HISTORY":
        history = [];
        for (const [id, job] of activeJobs.entries()) {
          if (job.status === "complete" || job.status === "cancelled" || job.status === "error") {
            activeJobs.delete(id);
          }
        }
        storageSet({ [STORAGE_KEYS.history]: [] }).then(() => {
          updateBadge();
          broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
          sendResponse({ ok: true });
        });
        return true;

      case "FB_DL_DIRECT_DOWNLOAD":
        directDownload(msg.url, msg.filename).then(sendResponse);
        return true;

      default:
        return false;
    }
  });

  if (browser.runtime.onMessageExternal) {
    browser.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
      const check = P.validateExternalFxMessage(msg, sender && sender.id);
      if (!check.ok) {
        sendResponse({ ok: false, error: check.error });
        return false;
      }
      const fxOptions = Object.assign({}, defaults, {
        mode: "audio",
        container: P.AUDIO_CONTAINERS.includes(defaults.container) ? defaults.container : "mp3",
        audio_bitrate: defaults.audio_bitrate || "320k",
        audio_fx: check.audio_fx
      });
      startDownloadJob(check.url, fxOptions, check.meta_hint).then(sendResponse);
      return true;
    });
  }

  if (browser.downloads && browser.downloads.onChanged) {
    browser.downloads.onChanged.addListener((delta) => {
      if (!delta || !nativeDownloads.has(delta.id)) return;
      const jobId = nativeDownloads.get(delta.id);
      const job = activeJobs.get(jobId);
      if (!job || !delta.state || !delta.state.current) return;
      if (delta.state.current === "complete") {
        nativeDownloads.delete(delta.id);
        job.status = "complete";
        job.percent = 100;
        job.stage = "complete";
        job.updated_at = Date.now();
        pushHistory(Object.assign({}, job));
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
        broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
      } else if (delta.state.current === "interrupted") {
        nativeDownloads.delete(delta.id);
        job.status = "error";
        job.stage = "error";
        job.error = (delta.error && delta.error.current) || "Download interrupted";
        job.updated_at = Date.now();
        pushHistory(Object.assign({}, job));
        updateBadge();
        broadcast({ type: "FB_DL_JOB_UPDATE", job: Object.assign({}, job) });
        broadcast({ type: "FB_DL_STATE_UPDATE", state: getSnapshot() });
      }
    });
  }

  storageGet([STORAGE_KEYS.defaults, STORAGE_KEYS.history]).then((stored) => {
    if (stored[STORAGE_KEYS.defaults]) {
      defaults = P.normalizeDownloadOptions(stored[STORAGE_KEYS.defaults]);
    }
    if (Array.isArray(stored[STORAGE_KEYS.history])) {
      history = stored[STORAGE_KEYS.history].slice(0, P.MAX_HISTORY_ITEMS);
    }
    setupContextMenus();
    pingHost();
  });
})();
