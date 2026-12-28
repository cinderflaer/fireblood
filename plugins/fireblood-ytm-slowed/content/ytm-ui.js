(function () {
  "use strict";

  const Presets = globalThis.FirebloodSlowedPresets;
  const EngineCtor = globalThis.FirebloodSlowedEngine;
  if (!Presets || !EngineCtor) return;

  const BTN_ID = "fb-slowed-player-btn";
  const HOST_ID = "fb-slowed-popover-host";

  const engine = new EngineCtor();
  let state = { ...Presets.DEFAULT_STATE };
  let customPresets = [];
  let rememberPerSong = false;
  let popoverOpen = false;
  let activeTab = "speed";
  let activeTrackKey = "";
  let rafId = null;
  let toastTimer = null;

  let hostEl = null;
  let shadow = null;
  let ui = null;

  function createSvg(paths, size, strokeWidth) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size || 18));
    svg.setAttribute("height", String(size || 18));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", String(strokeWidth || 1.8));
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const d of paths) {
      const el = document.createElementNS(ns, d.tag || "path");
      for (const [k, v] of Object.entries(d.attrs)) {
        el.setAttribute(k, v);
      }
      svg.appendChild(el);
    }
    return svg;
  }

  function makeIcon(name, size) {
    if (name === "vinyl") {
      return createSvg([
        { tag: "circle", attrs: { cx: "12", cy: "12", r: "8.5" } },
        { tag: "circle", attrs: { cx: "12", cy: "12", r: "2.8" } },
        { tag: "path", attrs: { d: "M12 6.8a5.2 5.2 0 0 1 5.2 5.2" } }
      ], size, 1.85);
    }
    if (name === "close") {
      return createSvg([
        { tag: "path", attrs: { d: "M18 6L6 18M6 6l12 12" } }
      ], size);
    }
    if (name === "download") {
      return createSvg([
        { tag: "path", attrs: { d: "M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" } }
      ], size);
    }
    if (name === "copy") {
      return createSvg([
        { tag: "rect", attrs: { x: "9", y: "9", width: "10", height: "10", rx: "2" } },
        { tag: "path", attrs: { d: "M5 15V7a2 2 0 0 1 2-2h8" } }
      ], size);
    }
    return createSvg([
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "8" } }
    ], size);
  }

  function getTrackMeta() {
    const bar = document.querySelector("ytmusic-player-bar");
    const titleEl = bar ? bar.querySelector(".title") : null;
    const bylineEl = bar ? bar.querySelector(".byline") : null;
    const thumbEl = bar ? bar.querySelector("img.image") : null;
    const linkEl = bar ? bar.querySelector("a.ytp-title-link, a[href*='watch?v=']") : null;

    let url = "";
    if (linkEl && linkEl.href) {
      url = linkEl.href;
    } else {
      const watchLink = document.querySelector("ytmusic-player-queue-item[selected] a[href*='watch?v=']");
      if (watchLink && watchLink.href) {
        url = watchLink.href;
      }
    }
    if (!url && thumbEl && thumbEl.src) {
      const viMatch = thumbEl.src.match(/\/vi\/([A-Za-z0-9_-]{11})\//);
      if (viMatch) {
        url = `https://music.youtube.com/watch?v=${viMatch[1]}`;
      }
    }
    if (!url) {
      const canonical = document.querySelector("link[rel='canonical']");
      if (canonical && canonical.href && canonical.href.includes("watch?v=")) {
        url = canonical.href;
      }
    }
    if (!url) {
      url = location.href;
    }

    const bylineText = bylineEl ? bylineEl.textContent.trim() : "";
    const parts = bylineText.split("•").map((p) => p.trim()).filter(Boolean);
    return {
      url,
      trackKey: Presets.normalizeTrackKey(url),
      title: titleEl ? titleEl.textContent.trim() : "",
      artist: parts[0] || "",
      album: parts[1] || "",
      thumbnail_url: thumbEl && thumbEl.src ? thumbEl.src : ""
    };
  }

  function sendBg(message) {
    return new Promise((resolve) => {
      try {
        browser.runtime.sendMessage(message, (resp) => {
          resolve(resp || { ok: false });
        });
      } catch {
        resolve({ ok: false });
      }
    });
  }

  function showToast(text, durationMs) {
    if (!ui || !ui.toast) return;
    ui.toast.textContent = text;
    ui.toast.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (ui && ui.toast) ui.toast.classList.remove("visible");
    }, durationMs || 2600);
  }

  function updatePlayerButton() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;
    btn.classList.toggle("is-active", Boolean(state.enabled));
    btn.setAttribute("aria-pressed", String(Boolean(state.enabled)));
    btn.setAttribute("aria-expanded", String(Boolean(popoverOpen)));
    const badge = btn.querySelector(".fb-slowed-rate");
    if (badge) {
      badge.textContent = state.enabled ? Presets.formatSpeedBadge(state) : "";
      badge.style.display = state.enabled ? "inline-flex" : "none";
    }
  }

  function commitParams(patch, persist) {
    state = Presets.sanitizeParams({ ...state, ...patch });
    engine.applyParams(state, false);
    updatePlayerButton();
    syncUiValues();
    if (persist !== false) {
      sendBg({
        type: "FB_SLOWED_SET_PARAMS",
        params: state,
        trackKey: activeTrackKey,
        broadcast: false
      });
    }
  }

  function applyPreset(preset) {
    if (!preset || !preset.params) return;
    commitParams({ ...preset.params, preset_id: preset.id }, true);
  }

  function stepSpeed(delta) {
    const nextSpeed = Presets.clamp(
      Math.round((state.speed + delta) * 100) / 100,
      Presets.SPEED_MIN,
      Presets.SPEED_MAX,
      state.speed
    );
    commitParams({ enabled: true, preset_id: "custom", speed: nextSpeed }, true);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function createSliderRow(labelText, opts) {
    const row = el("div", "control-row");
    const head = el("div", "control-head");
    const label = el("label", "control-label", labelText);
    const val = el("span", "control-val", "");
    head.append(label, val);

    const input = document.createElement("input");
    input.type = "range";
    input.className = "slider";
    input.min = String(opts.min);
    input.max = String(opts.max);
    input.step = String(opts.step);
    input.id = "fb-sl-" + opts.key;
    label.setAttribute("for", input.id);

    input.addEventListener("input", () => opts.onInput(Number(input.value)));
    input.addEventListener("dblclick", () => opts.onInput(opts.defaultValue));
    input.title = "Double-click to reset";

    row.append(head, input);
    return { row, input, val };
  }

  function buildStyles() {
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        font-family: "Roboto", "Arial", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #ffffff;
      }
      * {
        box-sizing: border-box;
      }
      .panel {
        width: 316px;
        max-width: calc(100vw - 24px);
        max-height: calc(100vh - 96px);
        overflow-y: auto;
        background: #212121;
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 12px;
        box-shadow: 0 4px 32px rgba(0, 0, 0, 0.62), 0 1px 4px rgba(0, 0, 0, 0.35);
        padding: 12px;
        display: none;
        flex-direction: column;
        gap: 9px;
        scrollbar-width: thin;
        scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
      }
      .panel.open {
        display: flex;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
      }
      .brand-icon {
        color: #ff0033;
        display: flex;
        flex-shrink: 0;
      }
      .title {
        font-size: 13.5px;
        font-weight: 500;
        color: #ffffff;
        letter-spacing: -0.01em;
        white-space: nowrap;
      }
      .head-actions {
        display: flex;
        align-items: center;
        gap: 5px;
      }
      .toggle-btn {
        border: 0;
        background: rgba(255, 255, 255, 0.1);
        color: #aaaaaa;
        font-size: 11.5px;
        font-weight: 500;
        height: 26px;
        padding: 0 10px;
        border-radius: 13px;
        cursor: pointer;
        transition: background 120ms ease, color 120ms ease;
      }
      .toggle-btn:hover,
      .toggle-btn:focus-visible {
        background: rgba(255, 255, 255, 0.18);
        color: #ffffff;
      }
      .toggle-btn.on {
        background: #ffffff;
        color: #030303;
      }
      .icon-btn {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: #aaaaaa;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .icon-btn:hover,
      .icon-btn:focus-visible {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }
      button:focus-visible,
      input:focus-visible,
      select:focus-visible {
        outline: 2px solid #ffffff;
        outline-offset: 2px;
      }
      .viz {
        width: 100%;
        height: 48px;
        border-radius: 7px;
        background: #161616;
        border: 1px solid rgba(255, 255, 255, 0.06);
        display: block;
      }
      .tabs {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        background: rgba(255, 255, 255, 0.07);
        border-radius: 8px;
        padding: 2px;
        gap: 2px;
      }
      .tab-btn {
        border: none;
        background: transparent;
        color: #aaaaaa;
        font-size: 12px;
        font-weight: 500;
        height: 26px;
        border-radius: 6px;
        cursor: pointer;
        transition: background 120ms ease, color 120ms ease;
      }
      .tab-btn:hover,
      .tab-btn:focus-visible {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.08);
      }
      .tab-btn.active {
        background: #ffffff;
        color: #030303;
      }
      .tab-panel {
        display: none;
        flex-direction: column;
        gap: 9px;
      }
      .tab-panel.active {
        display: flex;
      }
      .segmented {
        display: grid;
        grid-template-columns: 1fr 1fr;
        background: rgba(255, 255, 255, 0.06);
        border-radius: 7px;
        padding: 2px;
        gap: 2px;
      }
      .seg-btn {
        border: none;
        background: transparent;
        color: #aaaaaa;
        font-size: 11.5px;
        font-weight: 500;
        height: 24px;
        padding: 0 8px;
        border-radius: 5px;
        cursor: pointer;
        white-space: nowrap;
      }
      .seg-btn.active {
        background: rgba(255, 255, 255, 0.16);
        color: #ffffff;
      }
      .section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .section-title {
        font-size: 11.5px;
        font-weight: 500;
        color: #aaaaaa;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .chip {
        border: 0;
        background: rgba(255, 255, 255, 0.08);
        color: #f1f1f1;
        font-size: 11.5px;
        font-weight: 500;
        height: 26px;
        padding: 0 9px;
        border-radius: 7px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        transition: background 120ms ease, color 120ms ease;
      }
      .chip:hover,
      .chip:focus-visible {
        background: rgba(255, 255, 255, 0.16);
      }
      .chip.active {
        background: #ffffff;
        color: #030303;
      }
      .chip-save {
        background: transparent;
        border: 1px dashed rgba(255, 255, 255, 0.24);
        color: #c8c8c8;
      }
      .chip-save:hover,
      .chip-save:focus-visible {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }
      .chip-del {
        border: none;
        background: transparent;
        color: inherit;
        opacity: 0.7;
        padding: 0 2px;
        font-size: 12px;
        cursor: pointer;
      }
      .control-row {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .control-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
      }
      .control-label {
        color: #d0d0d0;
      }
      .control-val {
        color: #ffffff;
        font-variant-numeric: tabular-nums;
        font-weight: 500;
      }
      .slider {
        -webkit-appearance: none;
        appearance: none;
        width: 100%;
        height: 4px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.2);
        accent-color: #ff0033;
        cursor: pointer;
      }
      .slider::-moz-range-progress {
        background: #ff0033;
        height: 4px;
        border-radius: 999px;
      }
      .slider::-moz-range-thumb {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #ffffff;
        border: 0;
        cursor: pointer;
      }
      .slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #ffffff;
        border: 0;
        cursor: pointer;
      }
      .slider:disabled {
        opacity: 0.35;
        cursor: not-allowed;
      }
      .grid-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .grid-3 {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
      }
      select.select {
        background: #181818;
        color: #ffffff;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 7px;
        padding: 4px 8px;
        font-size: 11.5px;
      }
      .switch-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        color: #e0e0e0;
        padding: 2px 0;
      }
      .pill-check {
        display: inline-flex;
        align-items: center;
        justify-content: space-between;
        gap: 7px;
        cursor: pointer;
        font-size: 12px;
        color: #e0e0e0;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .switch-row .pill-check {
        width: 100%;
      }
      .switch {
        position: relative;
        -webkit-appearance: none;
        appearance: none;
        width: 32px;
        height: 18px;
        flex-shrink: 0;
        margin: 0;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.16);
        border: 1px solid rgba(255, 255, 255, 0.14);
        cursor: pointer;
        transition: background 140ms cubic-bezier(0.22, 1, 0.36, 1), border-color 140ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .switch::before {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.85);
        transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background 140ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .switch:checked {
        background: #ff0033;
        border-color: #ff0033;
      }
      .switch:checked::before {
        transform: translateX(14px);
        background: #ffffff;
      }
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-top: 8px;
        border-top: 1px solid rgba(255, 255, 255, 0.1);
        flex-wrap: nowrap;
      }
      .action-group {
        display: flex;
        gap: 5px;
        flex-shrink: 0;
      }
      .btn-secondary,
      .btn-primary {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11.5px;
        font-weight: 500;
        height: 28px;
        padding: 0 10px;
        border-radius: 14px;
        cursor: pointer;
        border: 0;
        white-space: nowrap;
        transition: background 120ms ease;
      }
      .btn-secondary {
        background: rgba(255, 255, 255, 0.1);
        color: #f1f1f1;
      }
      .btn-secondary:hover,
      .btn-secondary:focus-visible {
        background: rgba(255, 255, 255, 0.18);
      }
      .btn-primary {
        background: #ffffff;
        color: #030303;
        font-weight: 600;
      }
      .btn-primary:hover,
      .btn-primary:focus-visible {
        background: #e5e5e5;
      }
      .toast {
        font-size: 11.5px;
        color: #ffffff;
        background: #2c2c2c;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 8px;
        padding: 5px 9px;
        display: none;
      }
      .toast.visible {
        display: block;
      }
      .save-row {
        display: none;
        gap: 6px;
      }
      .save-row.open {
        display: flex;
      }
      .save-input {
        flex: 1;
        min-width: 0;
        background: #181818;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 7px;
        color: #ffffff;
        padding: 4px 8px;
        font-size: 11.5px;
      }
    `;
    return style;
  }

  function shortPresetLabel(preset) {
    if (preset.id === "muffled_car") return "Muffled";
    return preset.name;
  }

  function renderPresetChips() {
    if (!ui || !ui.chips) return;
    while (ui.chips.firstChild) {
      ui.chips.removeChild(ui.chips.firstChild);
    }
    const all = [...Presets.BUILTIN_PRESETS, ...customPresets];
    for (const preset of all) {
      const chip = el("button", "chip", shortPresetLabel(preset));
      chip.type = "button";
      chip.title = preset.name;
      chip.classList.toggle("active", state.preset_id === preset.id);
      chip.addEventListener("click", () => applyPreset(preset));
      if (preset.custom) {
        const del = el("span", "chip-del", "×");
        del.setAttribute("role", "button");
        del.setAttribute("aria-label", `Delete ${preset.name}`);
        del.addEventListener("click", async (ev) => {
          ev.stopPropagation();
          const res = await sendBg({ type: "FB_SLOWED_DELETE_PRESET", id: preset.id });
          if (res.ok) {
            customPresets = res.customPresets || [];
            renderPresetChips();
          }
        });
        chip.appendChild(del);
      }
      ui.chips.appendChild(chip);
    }
    const saveToggle = el("button", "chip chip-save", "+ Save");
    saveToggle.type = "button";
    saveToggle.addEventListener("click", () => {
      if (!ui || !ui.saveRow || !ui.saveInput) return;
      ui.saveRow.classList.toggle("open");
      if (ui.saveRow.classList.contains("open")) ui.saveInput.focus();
    });
    ui.chips.appendChild(saveToggle);
  }

  function selectTab(tabId) {
    if (!ui || !ui.tabs) return;
    activeTab = tabId;
    for (const entry of ui.tabs) {
      const isCurrent = entry.id === tabId;
      entry.btn.classList.toggle("active", isCurrent);
      entry.btn.setAttribute("aria-selected", String(isCurrent));
      entry.btn.tabIndex = isCurrent ? 0 : -1;
      entry.panel.classList.toggle("active", isCurrent);
    }
  }

  function syncUiValues() {
    if (!ui) return;
    ui.powerBtn.textContent = state.enabled ? "Active" : "Bypass";
    ui.powerBtn.classList.toggle("on", Boolean(state.enabled));
    ui.modeTape.classList.toggle("active", Boolean(state.tape_linked));
    ui.modeIndep.classList.toggle("active", !state.tape_linked);

    ui.speed.input.value = String(state.speed);
    const effSt = Presets.effectivePitchSemitones({ ...state, enabled: true });
    const stSign = effSt > 0 ? "+" : "";
    ui.speed.val.textContent = `${state.speed.toFixed(2)}× (${stSign}${effSt.toFixed(1)} st)`;

    ui.pitch.input.disabled = Boolean(state.tape_linked);
    ui.pitch.input.value = String(state.tape_linked ? Math.round(Presets.rateToSemitones(state.speed) * 2) / 2 : state.semitones);
    const pitchShow = state.tape_linked ? Presets.rateToSemitones(state.speed) : state.semitones;
    ui.pitch.val.textContent = state.tape_linked
      ? `${pitchShow > 0 ? "+" : ""}${pitchShow.toFixed(1)} st (linked)`
      : `${pitchShow > 0 ? "+" : ""}${pitchShow.toFixed(1)} st`;

    ui.reverbSpace.value = state.reverb_space;
    ui.wet.input.value = String(state.reverb_wet);
    ui.wet.val.textContent = `${Math.round(state.reverb_wet * 100)}%`;
    ui.decay.input.value = String(state.reverb_decay);
    ui.decay.val.textContent = `${state.reverb_decay.toFixed(1)} s`;
    ui.preDelay.input.value = String(state.pre_delay);
    ui.preDelay.val.textContent = `${Math.round(state.pre_delay * 1000)} ms`;

    ui.lowpass.input.value = String(state.lowpass_hz);
    ui.lowpass.val.textContent = state.lowpass_hz >= 19500 ? "Open" : `${state.lowpass_hz >= 1000 ? (state.lowpass_hz / 1000).toFixed(1) + " kHz" : state.lowpass_hz + " Hz"}`;
    ui.bass.input.value = String(state.bass_db);
    ui.bass.val.textContent = `${state.bass_db > 0 ? "+" : ""}${state.bass_db.toFixed(1)} dB`;
    ui.mid.input.value = String(state.mid_db);
    ui.mid.val.textContent = `${state.mid_db > 0 ? "+" : ""}${state.mid_db.toFixed(1)} dB`;
    ui.treble.input.value = String(state.treble_db);
    ui.treble.val.textContent = `${state.treble_db > 0 ? "+" : ""}${state.treble_db.toFixed(1)} dB`;

    ui.warmthCheck.checked = Boolean(state.tape_warmth);
    ui.eightDCheck.checked = Boolean(state.stereo_8d);
    ui.rememberCheck.checked = Boolean(rememberPerSong);
    renderPresetChips();
  }

  function startVisualizer() {
    if (rafId || !ui || !ui.canvas) return;
    const ctx = ui.canvas.getContext("2d");
    if (!ctx) return;
    const bins = new Uint8Array(32);

    const draw = () => {
      if (!popoverOpen) {
        rafId = null;
        return;
      }
      const w = ui.canvas.width;
      const h = ui.canvas.height;
      ctx.clearRect(0, 0, w, h);

      const ok = engine.getFrequencyData(bins);
      const count = 24;
      const gap = 3;
      const barW = (w - gap * (count + 1)) / count;
      const activeGrad = state.enabled ? ctx.createLinearGradient(0, 4, 0, h - 4) : null;
      if (activeGrad) {
        activeGrad.addColorStop(0, "#ff3355");
        activeGrad.addColorStop(1, "#c80028");
      }
      ctx.fillStyle = activeGrad || "#4a4a4a";
      for (let i = 0; i < count; i++) {
        const raw = ok ? bins[i] / 255 : 0.1;
        const val = Math.pow(Math.min(1, raw * 1.12), 0.8);
        const barH = Math.max(3, Math.round(val * (h - 8)));
        const x = gap + i * (barW + gap);
        const y = h - 4 - barH;
        ctx.fillRect(x, y, barW, barH);
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
  }

  function ensurePopover() {
    if (hostEl && shadow && ui) return;

    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    hostEl.style.position = "fixed";
    hostEl.style.right = "16px";
    hostEl.style.bottom = "82px";
    hostEl.style.zIndex = "99999";
    shadow = hostEl.attachShadow({ mode: "open" });
    shadow.appendChild(buildStyles());

    const panel = el("div", "panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Music tweaks");

    const header = el("div", "header");
    const brand = el("div", "brand");
    const iconWrap = el("span", "brand-icon");
    iconWrap.appendChild(makeIcon("vinyl", 16));
    brand.append(iconWrap, el("span", "title", "Music tweaks"));

    const headActions = el("div", "head-actions");
    const powerBtn = el("button", "toggle-btn", "Bypass");
    powerBtn.type = "button";
    powerBtn.addEventListener("click", () => commitParams({ enabled: !state.enabled }, true));

    const closeBtn = el("button", "icon-btn");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close studio popover");
    closeBtn.appendChild(makeIcon("close", 15));
    closeBtn.addEventListener("click", () => setPopoverOpen(false));

    headActions.append(powerBtn, closeBtn);
    header.append(brand, headActions);

    const canvas = document.createElement("canvas");
    canvas.className = "viz";
    canvas.width = 292;
    canvas.height = 48;

    const tabBar = el("div", "tabs");
    tabBar.setAttribute("role", "tablist");
    tabBar.setAttribute("aria-label", "Music tweaks sections");

    const tabDefs = [
      { id: "speed", label: "Speed" },
      { id: "space", label: "Space" },
      { id: "tone", label: "Tone" }
    ];
    const tabPanels = {};
    const tabs = tabDefs.map((def) => {
      const btn = el("button", "tab-btn", def.label);
      btn.type = "button";
      btn.id = `fb-tab-${def.id}`;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-controls", `fb-tabpanel-${def.id}`);
      btn.setAttribute("aria-selected", String(def.id === activeTab));
      btn.tabIndex = def.id === activeTab ? 0 : -1;
      btn.addEventListener("click", () => selectTab(def.id));
      btn.addEventListener("keydown", (ev) => {
        if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
        ev.preventDefault();
        const idx = tabDefs.findIndex((t) => t.id === def.id);
        const next = tabDefs[(idx + (ev.key === "ArrowRight" ? 1 : -1) + tabDefs.length) % tabDefs.length];
        selectTab(next.id);
        const nextBtn = tabs.find((t) => t.id === next.id);
        if (nextBtn) nextBtn.btn.focus();
      });
      tabBar.appendChild(btn);

      const tp = el("div", "tab-panel");
      tp.id = `fb-tabpanel-${def.id}`;
      tp.setAttribute("role", "tabpanel");
      tp.setAttribute("aria-labelledby", btn.id);
      tabPanels[def.id] = tp;
      return { id: def.id, btn, panel: tp };
    });

    // Tab 1: Speed
    const segmented = el("div", "segmented");
    const modeTape = el("button", "seg-btn", "Tape-Linked");
    modeTape.type = "button";
    modeTape.addEventListener("click", () => commitParams({ tape_linked: true, enabled: true, preset_id: "custom" }, true));
    const modeIndep = el("button", "seg-btn", "Independent");
    modeIndep.type = "button";
    modeIndep.addEventListener("click", () => commitParams({ tape_linked: false, enabled: true, preset_id: "custom" }, true));
    segmented.append(modeTape, modeIndep);

    const saveRow = el("div", "save-row");
    const saveInput = document.createElement("input");
    saveInput.type = "text";
    saveInput.className = "save-input";
    saveInput.placeholder = "Preset name";
    saveInput.maxLength = 32;
    const saveConfirm = el("button", "btn-secondary", "Save");
    saveConfirm.type = "button";
    saveRow.append(saveInput, saveConfirm);

    saveConfirm.addEventListener("click", async () => {
      const name = saveInput.value.trim();
      if (!name) return;
      const res = await sendBg({ type: "FB_SLOWED_SAVE_PRESET", name, params: state });
      if (res.ok) {
        customPresets = res.customPresets || [];
        state.preset_id = res.preset ? res.preset.id : state.preset_id;
        saveInput.value = "";
        saveRow.classList.remove("open");
        renderPresetChips();
        showToast(`Saved "${name}"`);
      }
    });

    const chips = el("div", "chips");
    const speed = createSliderRow("Speed", {
      key: "speed", min: Presets.SPEED_MIN, max: Presets.SPEED_MAX, step: 0.01, defaultValue: 1.0,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", speed: v }, true)
    });
    const pitch = createSliderRow("Pitch", {
      key: "pitch", min: Presets.SEMITONES_MIN, max: Presets.SEMITONES_MAX, step: 0.5, defaultValue: 0,
      onInput: (v) => commitParams({ enabled: true, tape_linked: false, preset_id: "custom", semitones: v }, true)
    });
    tabPanels.speed.append(segmented, chips, saveRow, speed.row, pitch.row);

    // Tab 2: Space
    const revHead = el("div", "section-head");
    revHead.appendChild(el("span", "section-title", "Reverb Space"));
    const reverbSpace = document.createElement("select");
    reverbSpace.className = "select";
    reverbSpace.setAttribute("aria-label", "Reverb space");
    for (const s of Presets.REVERB_SPACES) {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.label;
      reverbSpace.appendChild(opt);
    }
    reverbSpace.addEventListener("change", () => {
      const space = Presets.REVERB_SPACES.find((s) => s.id === reverbSpace.value);
      commitParams({
        enabled: true,
        preset_id: "custom",
        reverb_space: reverbSpace.value,
        reverb_decay: space ? space.defaultDecay : state.reverb_decay
      }, true);
    });
    revHead.appendChild(reverbSpace);

    const wet = createSliderRow("Wet Mix", {
      key: "wet", min: 0, max: 1, step: 0.01, defaultValue: 0,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", reverb_wet: v }, true)
    });
    const revGrid = el("div", "grid-2");
    const decay = createSliderRow("Decay", {
      key: "decay", min: 0.4, max: 8.0, step: 0.1, defaultValue: 2.6,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", reverb_decay: v }, true)
    });
    const preDelay = createSliderRow("Pre-Delay", {
      key: "predelay", min: 0, max: 0.2, step: 0.005, defaultValue: 0.025,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", pre_delay: v }, true)
    });
    revGrid.append(decay.row, preDelay.row);

    const eightDRow = el("div", "switch-row");
    const eightDLabel = el("label", "pill-check");
    const eightDCheck = document.createElement("input");
    eightDCheck.type = "checkbox";
    eightDCheck.className = "switch";
    eightDCheck.addEventListener("change", () => commitParams({ enabled: true, preset_id: "custom", stereo_8d: eightDCheck.checked }, true));
    eightDLabel.append(el("span", "", "8D Auto-Pan"), eightDCheck);
    eightDRow.appendChild(eightDLabel);
    tabPanels.space.append(revHead, wet.row, revGrid, eightDRow);

    // Tab 3: Tone
    const lowpass = createSliderRow("Muffled Low-Pass", {
      key: "lowpass", min: 300, max: 20000, step: 100, defaultValue: 20000,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", lowpass_hz: v }, true)
    });
    const eqGrid = el("div", "grid-3");
    const bass = createSliderRow("Bass", {
      key: "bass", min: -12, max: 12, step: 0.5, defaultValue: 0,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", bass_db: v }, true)
    });
    const mid = createSliderRow("Mid", {
      key: "mid", min: -12, max: 12, step: 0.5, defaultValue: 0,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", mid_db: v }, true)
    });
    const treble = createSliderRow("Treble", {
      key: "treble", min: -12, max: 12, step: 0.5, defaultValue: 0,
      onInput: (v) => commitParams({ enabled: true, preset_id: "custom", treble_db: v }, true)
    });
    eqGrid.append(bass.row, mid.row, treble.row);

    const warmthRow = el("div", "switch-row");
    const warmthLabel = el("label", "pill-check");
    const warmthCheck = document.createElement("input");
    warmthCheck.type = "checkbox";
    warmthCheck.className = "switch";
    warmthCheck.addEventListener("change", () => commitParams({ enabled: true, preset_id: "custom", tape_warmth: warmthCheck.checked }, true));
    warmthLabel.append(el("span", "", "Tape Warmth"), warmthCheck);
    warmthRow.appendChild(warmthLabel);
    tabPanels.tone.append(lowpass.row, eqGrid, warmthRow);

    const footer = el("div", "footer");
    const rememberLabel = el("label", "pill-check");
    rememberLabel.title = "Remember settings for this track";
    const rememberCheck = document.createElement("input");
    rememberCheck.type = "checkbox";
    rememberCheck.className = "switch";
    rememberCheck.addEventListener("change", async () => {
      rememberPerSong = rememberCheck.checked;
      await sendBg({ type: "FB_SLOWED_SET_REMEMBER", enabled: rememberPerSong });
      showToast(rememberPerSong ? "Per-song memory enabled" : "Per-song memory off");
    });
    rememberLabel.append(rememberCheck, el("span", "", "Per-song"));

    const actionGroup = el("div", "action-group");
    const copyBtn = el("button", "btn-secondary");
    copyBtn.type = "button";
    copyBtn.title = "Copy FFmpeg command";
    copyBtn.append(makeIcon("copy", 12), el("span", "", "FFmpeg"));
    copyBtn.addEventListener("click", async () => {
      const cmd = Presets.buildFfmpegCommand("input.opus", state, "output_slowed.flac");
      try {
        await navigator.clipboard.writeText(cmd);
        showToast("Copied FFmpeg command");
      } catch {
        showToast(cmd, 5000);
      }
    });

    const dlBtn = el("button", "btn-primary");
    dlBtn.type = "button";
    dlBtn.append(makeIcon("download", 12), el("span", "", "Download"));
    dlBtn.addEventListener("click", async () => {
      if (dlBtn.disabled) return;
      const meta = getTrackMeta();
      if (!meta.url || (!meta.url.includes("watch?v=") && !meta.title)) {
        showToast("Play a track first");
        return;
      }
      dlBtn.disabled = true;
      try {
        const res = await sendBg({
          type: "FB_SLOWED_EXPORT_DOWNLOAD",
          url: meta.url,
          meta_hint: {
            title: meta.title,
            artist: meta.artist,
            album: meta.album,
            thumbnail_url: meta.thumbnail_url
          },
          params: state
        });
        if (res.ok) {
          showToast("Downloading in Fireblood Downloads");
          setTimeout(() => setPopoverOpen(false), 750);
        } else if (res.fallbackCommand) {
          try {
            await navigator.clipboard.writeText(res.fallbackCommand);
            showToast("Downloader missing — copied FFmpeg command");
          } catch {
            showToast(res.error || "Downloader extension not installed");
          }
        } else {
          showToast(res.error || "Download failed to start");
        }
      } finally {
        dlBtn.disabled = false;
      }
    });

    actionGroup.append(copyBtn, dlBtn);
    footer.append(rememberLabel, actionGroup);

    const toast = el("div", "toast");
    toast.setAttribute("role", "status");

    panel.append(header, canvas, tabBar, tabPanels.speed, tabPanels.space, tabPanels.tone, footer, toast);
    shadow.appendChild(panel);
    document.body.appendChild(hostEl);

    ui = {
      panel,
      powerBtn,
      canvas,
      tabs,
      modeTape,
      modeIndep,
      chips,
      saveRow,
      saveInput,
      speed,
      pitch,
      reverbSpace,
      wet,
      decay,
      preDelay,
      lowpass,
      bass,
      mid,
      treble,
      warmthCheck,
      eightDCheck,
      rememberCheck,
      toast
    };

    selectTab(activeTab);
    syncUiValues();
  }

  function setPopoverOpen(open) {
    ensurePopover();
    popoverOpen = Boolean(open);
    ui.panel.classList.toggle("open", popoverOpen);
    updatePlayerButton();
    if (popoverOpen) {
      document.dispatchEvent(new Event("fireblood:popover-open:music-tweaks"));
      if (state.enabled) {
        engine.ensureAttached();
      }
      syncUiValues();
      startVisualizer();
    }
  }

  function injectPlayerButton() {
    if (document.getElementById(BTN_ID)) {
      updatePlayerButton();
      return;
    }

    const container =
      document.querySelector("ytmusic-player-bar .right-controls-buttons") ||
      document.querySelector("ytmusic-player-bar .middle-controls-buttons");
    if (!container) return;

    if (!document.getElementById("fb-slowed-bar-style")) {
      const barStyle = document.createElement("style");
      barStyle.id = "fb-slowed-bar-style";
      barStyle.textContent = `
        #${BTN_ID} {
          appearance: none;
          border: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          width: 40px;
          height: 40px;
          padding: 8px;
          border-radius: 50%;
          background: transparent;
          color: #909090;
          font-family: "Roboto", "Arial", sans-serif;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          flex-shrink: 0;
          transition: color 120ms ease, background 120ms ease;
        }
        #${BTN_ID}:hover,
        #${BTN_ID}:focus-visible {
          background: rgba(255, 255, 255, 0.1);
          color: #ffffff;
        }
        #${BTN_ID}.is-active {
          width: auto;
          min-width: 40px;
          height: 32px;
          margin: 0 4px;
          padding: 0 10px;
          border-radius: 16px;
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
        }
        #${BTN_ID}.is-active svg {
          color: #ff0033;
        }
        #${BTN_ID}:focus-visible {
          outline: 2px solid #ffffff;
          outline-offset: 2px;
        }
        #${BTN_ID} .fb-slowed-rate {
          font-variant-numeric: tabular-nums;
        }
      `;
      document.head.appendChild(barStyle);
    }

    const btn = document.createElement("button");
    btn.id = BTN_ID;
    btn.type = "button";
    btn.title = "Music tweaks (Alt+Shift+S toggle, Alt+Shift+, / . speed, Alt+Shift+R reset)";
    btn.setAttribute("aria-label", "Music tweaks");
    btn.appendChild(makeIcon("vinyl", 24));

    const rate = el("span", "fb-slowed-rate", "");
    rate.style.display = "none";
    btn.appendChild(rate);

    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      setPopoverOpen(!popoverOpen);
    });

    const expandBtn = container.querySelector(".toggle-player-page-button, tp-yt-paper-icon-button.toggle-player-page-button");
    if (expandBtn && expandBtn.parentElement === container) {
      container.insertBefore(btn, expandBtn);
    } else {
      container.appendChild(btn);
    }
    updatePlayerButton();
  }

  async function handleTrackChange() {
    const key = Presets.normalizeTrackKey(location.href);
    if (key && key !== activeTrackKey) {
      activeTrackKey = key;
      const res = await sendBg({ type: "FB_SLOWED_LOOKUP_TRACK", trackKey: key });
      if (res.ok && res.recalled && res.params) {
        state = Presets.sanitizeParams(res.params);
      }
    }
    engine.applyParams(state, false);
    updatePlayerButton();
    syncUiValues();
  }

  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (msg.type === "FB_SLOWED_SYNC" && msg.params) {
      state = Presets.sanitizeParams(msg.params);
      engine.applyParams(state, false);
      updatePlayerButton();
      syncUiValues();
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === "FB_SLOWED_COMMAND") {
      if (msg.command === "toggle-enabled") {
        commitParams({ enabled: !state.enabled }, true);
      } else if (msg.command === "speed-down") {
        stepSpeed(-0.02);
      } else if (msg.command === "speed-up") {
        stepSpeed(0.02);
      } else if (msg.command === "reset-normal") {
        applyPreset(Presets.BUILTIN_PRESETS[0]);
      }
      sendResponse({ ok: true, params: state });
      return true;
    }
    if (msg.type === "FB_SLOWED_GET_TRACK_INFO") {
      sendResponse({ ok: true, meta: getTrackMeta(), status: engine.getStatus() });
      return true;
    }
    return false;
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && popoverOpen) {
      setPopoverOpen(false);
    }
  });

  document.addEventListener("pointerdown", (ev) => {
    if (!popoverOpen) return;
    const btn = document.getElementById(BTN_ID);
    if (hostEl && hostEl.contains(ev.target)) return;
    if (btn && btn.contains(ev.target)) return;
    if (ui && ui.panel && ev.composedPath && ev.composedPath().includes(ui.panel)) return;
    setPopoverOpen(false);
  }, true);

  document.addEventListener("fireblood:popover-open:downloader", () => {
    if (popoverOpen) {
      setPopoverOpen(false);
    }
  });

  document.addEventListener("yt-navigate-finish", () => {
    injectPlayerButton();
    handleTrackChange();
  });

  async function init() {
    const res = await sendBg({ type: "FB_SLOWED_GET_STATE" });
    if (res.ok) {
      state = Presets.sanitizeParams(res.settings);
      customPresets = Array.isArray(res.customPresets) ? res.customPresets : [];
      rememberPerSong = Boolean(res.rememberPerSong);
    }
    activeTrackKey = Presets.normalizeTrackKey(location.href);
    injectPlayerButton();
    engine.applyParams(state, true);

    let btnCheckTimer = null;
    const observer = new MutationObserver(() => {
      if (btnCheckTimer !== null) return;
      btnCheckTimer = setTimeout(() => {
        btnCheckTimer = null;
        if (!document.getElementById(BTN_ID)) {
          injectPlayerButton();
        }
      }, 250);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  init();
})();
