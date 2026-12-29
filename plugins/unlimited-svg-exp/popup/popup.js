(function () {
  "use strict";

  const toggleBtn = document.getElementById("toggle");
  const sVec = document.getElementById("s-vec");
  const sSkip = document.getElementById("s-skip");
  const sAvg = document.getElementById("s-avg");
  const sMode = document.getElementById("s-mode");
  const foot = document.getElementById("foot");

  let activeTabId = -1;
  let currentEnabled = true;

  function renderState(st) {
    currentEnabled = Boolean(st.enabled);
    toggleBtn.textContent = currentEnabled ? "ON" : "OFF";
    toggleBtn.classList.toggle("on", currentEnabled);
    toggleBtn.setAttribute("aria-pressed", String(currentEnabled));

    sVec.textContent = String(st.vectorized || 0);
    sSkip.textContent = String(st.skipped || 0);
    sAvg.textContent = String(st.avgMs || "0.0") + " ms";
    sMode.textContent = String(st.mode || "Pure-Blood");

    foot.textContent = st.daemonOnline
      ? "Online · " + (st.cachedTotal || 0) + " cached"
      : "Offline · run fireblood-tool vectorize-serve";
  }

  async function refresh() {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tabs || !tabs.length) return;
    activeTabId = tabs[0].id;
    const st = await browser.runtime.sendMessage({
      type: "usvg:get-state",
      tabId: activeTabId,
    });
    if (st) renderState(st);
  }

  toggleBtn.addEventListener("click", async () => {
    if (activeTabId < 0) return;
    await browser.runtime.sendMessage({
      type: "usvg:set-enabled",
      tabId: activeTabId,
      enabled: !currentEnabled,
    });
    await refresh();
  });

  refresh();
})();
