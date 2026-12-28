(function () {
  "use strict";

  const Presets = globalThis.FirebloodSlowedPresets;
  let state = { ...Presets.DEFAULT_STATE };
  let customPresets = [];
  let toastTimer = null;

  const els = {
    trackStatus: document.getElementById("track-status"),
    powerBtn: document.getElementById("power-btn"),
    modeTape: document.getElementById("mode-tape"),
    modeIndep: document.getElementById("mode-indep"),
    chips: document.getElementById("preset-chips"),
    speedSlider: document.getElementById("speed-slider"),
    speedVal: document.getElementById("speed-val"),
    pitchSlider: document.getElementById("pitch-slider"),
    pitchVal: document.getElementById("pitch-val"),
    wetSlider: document.getElementById("wet-slider"),
    wetVal: document.getElementById("wet-val"),
    lowpassSlider: document.getElementById("lowpass-slider"),
    lowpassVal: document.getElementById("lowpass-val"),
    resetBtn: document.getElementById("reset-btn"),
    copyBtn: document.getElementById("copy-btn"),
    toast: document.getElementById("toast")
  };

  function showToast(text) {
    els.toast.textContent = text;
    els.toast.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove("visible"), 2200);
  }

  function renderChips() {
    while (els.chips.firstChild) {
      els.chips.removeChild(els.chips.firstChild);
    }
    const all = [...Presets.BUILTIN_PRESETS, ...customPresets];
    for (const preset of all) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (state.preset_id === preset.id ? " active" : "");
      btn.textContent = preset.name;
      btn.addEventListener("click", () => {
        commit({ ...preset.params, preset_id: preset.id });
      });
      els.chips.appendChild(btn);
    }
  }

  function render() {
    els.powerBtn.textContent = state.enabled ? "Active" : "Bypass";
    els.powerBtn.classList.toggle("on", Boolean(state.enabled));
    els.powerBtn.setAttribute("aria-pressed", String(Boolean(state.enabled)));

    els.modeTape.classList.toggle("active", Boolean(state.tape_linked));
    els.modeIndep.classList.toggle("active", !state.tape_linked);

    const effSt = Presets.effectivePitchSemitones({ ...state, enabled: true });
    els.speedSlider.value = String(state.speed);
    els.speedVal.textContent = `${state.speed.toFixed(2)}× (${effSt > 0 ? "+" : ""}${effSt.toFixed(1)} st)`;

    els.pitchSlider.disabled = Boolean(state.tape_linked);
    const pitchShow = state.tape_linked ? Presets.rateToSemitones(state.speed) : state.semitones;
    els.pitchSlider.value = String(Math.round(pitchShow * 2) / 2);
    els.pitchVal.textContent = state.tape_linked
      ? `${pitchShow > 0 ? "+" : ""}${pitchShow.toFixed(1)} st (linked)`
      : `${pitchShow > 0 ? "+" : ""}${pitchShow.toFixed(1)} st`;

    els.wetSlider.value = String(state.reverb_wet);
    els.wetVal.textContent = `${Math.round(state.reverb_wet * 100)}%`;

    els.lowpassSlider.value = String(state.lowpass_hz);
    els.lowpassVal.textContent = state.lowpass_hz >= 19500
      ? "Open"
      : (state.lowpass_hz >= 1000 ? `${(state.lowpass_hz / 1000).toFixed(1)} kHz` : `${state.lowpass_hz} Hz`);

    renderChips();
  }

  async function commit(patch) {
    state = Presets.sanitizeParams({ ...state, ...patch });
    render();
    try {
      await browser.runtime.sendMessage({ type: "FB_SLOWED_SET_PARAMS", params: state, broadcast: true });
    } catch {
      // Ignore popup background sync error.
    }
  }

  async function init() {
    try {
      const res = await browser.runtime.sendMessage({ type: "FB_SLOWED_GET_STATE" });
      if (res && res.ok) {
        state = Presets.sanitizeParams(res.settings);
        customPresets = Array.isArray(res.customPresets) ? res.customPresets : [];
      }
    } catch {
      // Keep defaults.
    }

    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const active = tabs && tabs[0];
      if (active && active.url && active.url.startsWith("https://music.youtube.com/")) {
        const info = await browser.tabs.sendMessage(active.id, { type: "FB_SLOWED_GET_TRACK_INFO" });
        if (info && info.ok && info.meta && info.meta.title) {
          els.trackStatus.textContent = info.meta.artist
            ? `${info.meta.title} — ${info.meta.artist}`
            : info.meta.title;
        } else {
          els.trackStatus.textContent = "Connected to YT Music";
        }
      } else {
        els.trackStatus.textContent = "Open music.youtube.com";
      }
    } catch {
      els.trackStatus.textContent = "Open music.youtube.com";
    }

    render();
  }

  els.powerBtn.addEventListener("click", () => commit({ enabled: !state.enabled }));
  els.modeTape.addEventListener("click", () => commit({ enabled: true, tape_linked: true, preset_id: "custom" }));
  els.modeIndep.addEventListener("click", () => commit({ enabled: true, tape_linked: false, preset_id: "custom" }));

  els.speedSlider.addEventListener("input", () => commit({ enabled: true, preset_id: "custom", speed: Number(els.speedSlider.value) }));
  els.pitchSlider.addEventListener("input", () => commit({ enabled: true, tape_linked: false, preset_id: "custom", semitones: Number(els.pitchSlider.value) }));
  els.wetSlider.addEventListener("input", () => commit({ enabled: true, preset_id: "custom", reverb_wet: Number(els.wetSlider.value) }));
  els.lowpassSlider.addEventListener("input", () => commit({ enabled: true, preset_id: "custom", lowpass_hz: Number(els.lowpassSlider.value) }));

  els.resetBtn.addEventListener("click", () => commit({ ...Presets.DEFAULT_STATE, preset_id: "normal" }));
  els.copyBtn.addEventListener("click", async () => {
    const cmd = Presets.buildFfmpegCommand("input.opus", state, "output_slowed.flac");
    try {
      await navigator.clipboard.writeText(cmd);
      showToast("Copied FFmpeg command");
    } catch {
      showToast(cmd);
    }
  });

  init();
})();
