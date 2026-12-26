(() => {
  let lastSwitch = 0;
  window.addEventListener(
    "wheel",
    (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
      if (delta === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const now = performance.now();
      if (now - lastSwitch < 45) return;
      lastSwitch = now;
      browser.runtime.sendMessage({ dir: delta > 0 ? 1 : -1 }).catch(() => {});
    },
    { capture: true, passive: false }
  );
})();
