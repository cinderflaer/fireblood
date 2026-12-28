(function () {
  "use strict";

  const P = globalThis.FirebloodDL;
  const tabIds = ["queue", "defaults", "host"];
  let currentState = null;

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = String(v);
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) node.setAttribute(k, "");
        else node.setAttribute(k, String(v));
      }
    }
    if (Array.isArray(children)) {
      for (const c of children) if (c) node.appendChild(c);
    }
    return node;
  }

  function sendBg(msg) {
    return browser.runtime.sendMessage(msg).catch((err) => ({
      ok: false,
      error: err && err.message ? err.message : "Messaging failed"
    }));
  }

  function switchTab(activeId) {
    for (const id of tabIds) {
      const btn = document.getElementById(`tab-${id}`);
      const panel = document.getElementById(`panel-${id}`);
      const active = id === activeId;
      btn.setAttribute("aria-selected", active ? "true" : "false");
      panel.hidden = !active;
    }
  }

  function renderQueue(state) {
    const list = document.getElementById("jobs-list");
    const summary = document.getElementById("queue-summary");
    while (list.firstChild) list.removeChild(list.firstChild);

    const active = state.jobs || [];
    const activeIds = new Set(active.map((j) => j.id));
    const combined = [...active, ...(state.history || []).filter((h) => !activeIds.has(h.id))];
    const runningCount = active.filter((j) =>
      j.status === "queued" || j.status === "downloading" || j.status === "postprocessing"
    ).length;

    summary.textContent = `${runningCount} active · ${combined.length} total`;

    if (combined.length === 0) {
      list.appendChild(el("div", { class: "empty", text: "No downloads yet. Use the Download button on YouTube, YT Music, Spotify, or X." }));
      return;
    }

    for (const job of combined.slice(0, 40)) {
      const pct = Math.round(job.percent || 0);
      const isActive = job.status === "queued" || job.status === "downloading" || job.status === "postprocessing";
      const metaParts = [job.site, job.container ? job.container.toUpperCase() : "", job.status];
      if (isActive && pct > 0) metaParts.push(`${pct}%`);
      if (isActive && job.speed) metaParts.push(job.speed);
      if (isActive && job.eta) metaParts.push(`ETA ${job.eta}`);

      const card = el("div", { class: "job-card" }, [
        el("div", { class: "job-top" }, [
          el("div", { class: "job-title", text: job.title || job.url, title: job.title || job.url })
        ]),
        isActive ? el("div", { class: "bar" }, [el("div", { class: "bar-fill", style: `transform:scaleX(${pct / 100})` })]) : null,
        job.error ? el("div", { class: "job-err", text: job.error }) : null,
        el("div", { class: "job-actions" }, [
          el("span", { class: "job-meta", text: metaParts.filter(Boolean).join(" · ") }),
          isActive
            ? el("button", {
                type: "button",
                class: "mini-btn",
                text: "Cancel",
                onclick: () => sendBg({ type: "FB_DL_CANCEL", jobId: job.id })
              })
            : job.output_path
              ? el("button", {
                  type: "button",
                  class: "mini-btn",
                  text: "Open",
                  onclick: () => sendBg({ type: "FB_DL_OPEN_FOLDER", path: job.output_path })
                })
              : null
        ])
      ]);
      list.appendChild(card);
    }
  }

  function populateDefaults(defaults) {
    const form = document.getElementById("defaults-form");
    const d = P.normalizeDownloadOptions(defaults || P.DEFAULT_OPTIONS);
    form.elements.mode.value = d.mode;
    form.elements.container.value = d.container;
    form.elements.quality.value = d.quality;
    form.elements.audio_bitrate.value = d.audio_bitrate;
    form.elements.metadata_mode.value = d.metadata_mode;
    form.elements.filename_template.value = d.filename_template;
    form.elements.subfolder.value = d.subfolder;
    form.elements.embed_thumbnail.checked = d.embed_thumbnail;
    form.elements.embed_chapters.checked = d.embed_chapters;
    form.elements.sponsorblock_remove.checked = d.sponsorblock_remove;
  }

  function renderHost(state) {
    const card = document.getElementById("host-status");
    const toolsList = document.getElementById("tools-list");
    while (card.firstChild) card.removeChild(card.firstChild);
    while (toolsList.firstChild) toolsList.removeChild(toolsList.firstChild);

    const host = state.host || {};
    card.appendChild(el("div", {
      class: `host-line ${host.connected ? "ok" : "off"}`,
      text: host.connected ? `Connected · v${host.version || "unknown"}` : "Native host offline"
    }));
    card.appendChild(el("div", {
      class: "host-sub",
      text: host.connected
        ? (host.downloads_dir || "Downloads folder ready")
        : (host.last_error || "Fallback mode active (copy yt-dlp command or save direct images)")
    }));

    const tools = host.tools || {};
    const entries = [
      ["yt-dlp", tools.yt_dlp],
      ["ffmpeg", tools.ffmpeg],
      ["ffprobe", tools.ffprobe],
      ["spotdl", tools.spotdl],
      ["gallery-dl", tools.gallery_dl],
      ["nix fallback", tools.nix_fallback]
    ];
    for (const [label, avail] of entries) {
      toolsList.appendChild(el("div", { class: "tool-row" }, [
        el("span", { text: label }),
        el("span", { class: avail ? "tool-ok" : "tool-off", text: avail ? "Ready" : "Missing" })
      ]));
    }
  }

  function renderAll(state) {
    currentState = state;
    renderQueue(state);
    renderHost(state);
  }

  for (const id of tabIds) {
    document.getElementById(`tab-${id}`).addEventListener("click", () => switchTab(id));
  }

  document.getElementById("ping-btn").addEventListener("click", async () => {
    const btn = document.getElementById("ping-btn");
    btn.disabled = true;
    await sendBg({ type: "FB_DL_PING" });
    const res = await sendBg({ type: "FB_DL_GET_STATE" });
    if (res && res.ok) renderAll(res.state);
    btn.disabled = false;
  });

  document.getElementById("clear-btn").addEventListener("click", async () => {
    await sendBg({ type: "FB_DL_CLEAR_HISTORY" });
    const res = await sendBg({ type: "FB_DL_GET_STATE" });
    if (res && res.ok) renderAll(res.state);
  });

  document.getElementById("defaults-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const payload = P.normalizeDownloadOptions({
      mode: f.mode.value,
      container: f.container.value,
      quality: f.quality.value,
      audio_bitrate: f.audio_bitrate.value,
      metadata_mode: f.metadata_mode.value,
      filename_template: f.filename_template.value,
      subfolder: f.subfolder.value,
      embed_thumbnail: f.embed_thumbnail.checked,
      embed_chapters: f.embed_chapters.checked,
      sponsorblock_remove: f.sponsorblock_remove.checked
    });
    const res = await sendBg({ type: "FB_DL_SAVE_DEFAULTS", defaults: payload });
    const status = document.getElementById("save-status");
    status.textContent = res && res.ok ? "Saved" : "Save failed";
    setTimeout(() => { status.textContent = ""; }, 2000);
  });

  browser.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === "FB_DL_STATE_UPDATE" && msg.state) {
      renderAll(msg.state);
    } else if (msg.type === "FB_DL_JOB_UPDATE" && msg.job && currentState) {
      const idx = currentState.jobs.findIndex((j) => j.id === msg.job.id);
      if (idx >= 0) currentState.jobs[idx] = msg.job;
      else currentState.jobs.unshift(msg.job);
      renderQueue(currentState);
    }
  });

  sendBg({ type: "FB_DL_GET_STATE" }).then((res) => {
    if (res && res.ok) {
      populateDefaults(res.state.defaults);
      renderAll(res.state);
    } else {
      populateDefaults(P.DEFAULT_OPTIONS);
      renderAll({ host: { connected: false, tools: {} }, jobs: [], history: [] });
    }
  });
})();
