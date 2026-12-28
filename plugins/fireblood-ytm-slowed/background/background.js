(function () {
  "use strict";

  const Presets = globalThis.FirebloodSlowedPresets;
  const DOWNLOADER_ID = "fireblood-downloader@fireblood.local";
  const STORAGE_KEYS = {
    settings: "fb_slowed_settings",
    customPresets: "fb_slowed_custom_presets",
    songMemory: "fb_slowed_song_memory",
    rememberPerSong: "fb_slowed_remember_per_song"
  };

  async function loadState() {
    const data = await browser.storage.local.get([
      STORAGE_KEYS.settings,
      STORAGE_KEYS.customPresets,
      STORAGE_KEYS.songMemory,
      STORAGE_KEYS.rememberPerSong
    ]);
    return {
      settings: Presets.sanitizeParams(data[STORAGE_KEYS.settings] || Presets.DEFAULT_STATE),
      customPresets: Array.isArray(data[STORAGE_KEYS.customPresets]) ? data[STORAGE_KEYS.customPresets] : [],
      songMemory: data[STORAGE_KEYS.songMemory] && typeof data[STORAGE_KEYS.songMemory] === "object"
        ? data[STORAGE_KEYS.songMemory]
        : {},
      rememberPerSong: Boolean(data[STORAGE_KEYS.rememberPerSong])
    };
  }

  function updateBadge(params) {
    const text = Presets.formatSpeedBadge(params);
    browser.browserAction.setBadgeText({ text });
    browser.browserAction.setBadgeBackgroundColor({
      color: params.enabled ? "#e5484d" : "#27272a"
    });
  }

  async function broadcastToYtm(message) {
    const tabs = await browser.tabs.query({ url: "https://music.youtube.com/*" });
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        browser.tabs.sendMessage(tab.id, message).catch(() => {});
      }
    }
  }

  async function saveSettings(nextParams, trackKey) {
    const state = await loadState();
    const safe = Presets.sanitizeParams(nextParams);
    const patch = { [STORAGE_KEYS.settings]: safe };

    if (state.rememberPerSong && trackKey) {
      patch[STORAGE_KEYS.songMemory] = Presets.lruSet(
        state.songMemory,
        trackKey,
        safe,
        Presets.MAX_SONG_MEMORY
      );
    }

    await browser.storage.local.set(patch);
    updateBadge(safe);
    return safe;
  }

  async function sendCommandToActiveYtm(command) {
    const activeTabs = await browser.tabs.query({ active: true, currentWindow: true, url: "https://music.youtube.com/*" });
    if (activeTabs.length > 0 && activeTabs[0].id !== undefined) {
      try {
        await browser.tabs.sendMessage(activeTabs[0].id, { type: "FB_SLOWED_COMMAND", command });
        return;
      } catch {
        // Fall through to storage update.
      }
    }

    const state = await loadState();
    let next = { ...state.settings };
    if (command === "toggle-enabled") {
      next.enabled = !next.enabled;
    } else if (command === "speed-down") {
      next.enabled = true;
      next.preset_id = "custom";
      next.speed = Presets.clamp(next.speed - 0.02, Presets.SPEED_MIN, Presets.SPEED_MAX, next.speed);
    } else if (command === "speed-up") {
      next.enabled = true;
      next.preset_id = "custom";
      next.speed = Presets.clamp(next.speed + 0.02, Presets.SPEED_MIN, Presets.SPEED_MAX, next.speed);
    } else if (command === "reset-normal") {
      next = { ...Presets.DEFAULT_STATE };
    }
    const saved = await saveSettings(next, "");
    await broadcastToYtm({ type: "FB_SLOWED_SYNC", params: saved });
  }

  browser.commands.onCommand.addListener((command) => {
    sendCommandToActiveYtm(command).catch(() => {});
  });

  browser.runtime.onInstalled.addListener(async () => {
    const state = await loadState();
    updateBadge(state.settings);
  });

  browser.runtime.onStartup.addListener(async () => {
    const state = await loadState();
    updateBadge(state.settings);
  });

  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;

    (async () => {
      if (msg.type === "FB_SLOWED_GET_STATE") {
        const state = await loadState();
        updateBadge(state.settings);
        sendResponse({ ok: true, ...state });
        return;
      }

      if (msg.type === "FB_SLOWED_SET_PARAMS") {
        const saved = await saveSettings(msg.params, msg.trackKey || "");
        if (msg.broadcast !== false) {
          await broadcastToYtm({ type: "FB_SLOWED_SYNC", params: saved });
        }
        sendResponse({ ok: true, params: saved });
        return;
      }

      if (msg.type === "FB_SLOWED_SET_REMEMBER") {
        const enabled = Boolean(msg.enabled);
        await browser.storage.local.set({ [STORAGE_KEYS.rememberPerSong]: enabled });
        sendResponse({ ok: true, rememberPerSong: enabled });
        return;
      }

      if (msg.type === "FB_SLOWED_SAVE_PRESET") {
        const name = typeof msg.name === "string" ? msg.name.trim().slice(0, 32) : "";
        if (!name) {
          sendResponse({ ok: false, error: "Preset name is required." });
          return;
        }
        const state = await loadState();
        const id = "custom_" + name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 24) + "_" + Date.now().toString(36).slice(-4);
        const entry = {
          id,
          name,
          custom: true,
          params: { ...Presets.sanitizeParams(msg.params), preset_id: id, enabled: true }
        };
        const updated = [...state.customPresets, entry].slice(-Presets.MAX_CUSTOM_PRESETS);
        await browser.storage.local.set({ [STORAGE_KEYS.customPresets]: updated });
        sendResponse({ ok: true, customPresets: updated, preset: entry });
        return;
      }

      if (msg.type === "FB_SLOWED_DELETE_PRESET") {
        const state = await loadState();
        const updated = state.customPresets.filter((p) => p && p.id !== msg.id);
        await browser.storage.local.set({ [STORAGE_KEYS.customPresets]: updated });
        sendResponse({ ok: true, customPresets: updated });
        return;
      }

      if (msg.type === "FB_SLOWED_LOOKUP_TRACK") {
        const state = await loadState();
        const recalled = state.rememberPerSong ? Presets.lruGet(state.songMemory, msg.trackKey || "") : null;
        sendResponse({
          ok: true,
          rememberPerSong: state.rememberPerSong,
          params: recalled || state.settings,
          recalled: Boolean(recalled)
        });
        return;
      }

      if (msg.type === "FB_SLOWED_EXPORT_DOWNLOAD") {
        const payload = {
          type: "FB_DL_EXPORT_WITH_FX",
          url: typeof msg.url === "string" ? msg.url : "",
          site: "ytmusic",
          meta_hint: {
            title: msg.meta_hint && msg.meta_hint.title ? String(msg.meta_hint.title) : "",
            artist: msg.meta_hint && msg.meta_hint.artist ? String(msg.meta_hint.artist) : "",
            album: msg.meta_hint && msg.meta_hint.album ? String(msg.meta_hint.album) : "",
            thumbnail_url: msg.meta_hint && msg.meta_hint.thumbnail_url ? String(msg.meta_hint.thumbnail_url) : ""
          },
          audio_fx: Presets.toExportFxPayload(msg.params)
        };
        try {
          const response = await browser.runtime.sendMessage(DOWNLOADER_ID, payload);
          if (response && response.ok) {
            sendResponse({ ok: true, response });
          } else {
            sendResponse({
              ok: false,
              error: (response && response.error) || "Fireblood Media Downloader rejected the export.",
              response
            });
          }
        } catch {
          sendResponse({
            ok: false,
            error: "Fireblood Media Downloader is not installed.",
            fallbackCommand: Presets.buildFfmpegCommand("input.opus", msg.params, "output_slowed.flac")
          });
        }
        return;
      }

      sendResponse({ ok: false, error: "Unknown message type" });
    })().catch((err) => {
      sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    });

    return true;
  });

  loadState().then((state) => updateBadge(state.settings)).catch(() => {});
})();
