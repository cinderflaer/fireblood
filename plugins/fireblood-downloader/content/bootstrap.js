(function () {
  "use strict";

  const P = globalThis.FirebloodDL;
  const adapters = globalThis.FirebloodDLAdapters || {};
  const site = P.detectSite(location.href);
  if (site && adapters[site] && typeof adapters[site].start === "function") {
    adapters[site].start();
  }
})();
