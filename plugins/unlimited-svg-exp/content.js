(function () {
  "use strict";

  const MIN_DIM = 16;
  const MAX_DIM = 1400;
  const PROCESSED_ATTR = "data-usvg-exp";
  const ORIG_ATTR = "data-usvg-orig-src";
  let enabled = true;

  function isRasterCandidate(img) {
    if (!img || img.hasAttribute(PROCESSED_ATTR)) return false;
    const src = img.getAttribute("src") || "";
    if (!src || src.startsWith("data:image/svg+xml") || /\.svg(\?|$)/i.test(src)) {
      return false;
    }
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    return w >= MIN_DIM && h >= MIN_DIM && w <= MAX_DIM && h <= MAX_DIM;
  }

  function readAsDataUrl(img) {
    const src = img.getAttribute("src") || "";
    if (src.startsWith("data:image/")) {
      return Promise.resolve(src);
    }
    return fetch(img.currentSrc || src, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (!blob) return "";
        return new Promise((resolve) => {
          const fr = new FileReader();
          fr.onload = () => resolve(typeof fr.result === "string" ? fr.result : "");
          fr.onerror = () => resolve("");
          fr.readAsDataURL(blob);
        });
      })
      .catch(() => "");
  }

  async function processImg(img) {
    if (!enabled || !isRasterCandidate(img)) return;
    img.setAttribute(PROCESSED_ATTR, "pending");
    const dataUrl = await readAsDataUrl(img);
    if (!dataUrl || !enabled) {
      img.removeAttribute(PROCESSED_ATTR);
      return;
    }
    const res = await browser.runtime.sendMessage({
      type: "usvg:vectorize",
      id: img.id || img.alt || "",
      data_url: dataUrl,
    });
    if (!enabled) {
      img.removeAttribute(PROCESSED_ATTR);
      return;
    }
    if (res && res.ok && res.class === "Graphic" && res.data_uri && res.data_uri.startsWith("data:image/svg+xml;base64,")) {
      img.setAttribute(ORIG_ATTR, img.getAttribute("src") || "");
      img.setAttribute(PROCESSED_ATTR, "svg:" + (res.sha256 || "").slice(0, 12));
      img.src = res.data_uri;
    } else if (res && res.class === "Photo") {
      img.setAttribute(PROCESSED_ATTR, "photo");
    } else {
      img.setAttribute(PROCESSED_ATTR, "skip");
    }
  }

  function restoreOriginals() {
    const imgs = document.querySelectorAll("img[" + PROCESSED_ATTR + "]");
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      const orig = img.getAttribute(ORIG_ATTR);
      if (orig) {
        img.setAttribute("src", orig);
        img.removeAttribute(ORIG_ATTR);
      }
      img.removeAttribute(PROCESSED_ATTR);
    }
  }

  function scan() {
    if (!enabled) return;
    const imgs = document.querySelectorAll("img");
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      if (img.complete) {
        processImg(img);
      } else {
        img.addEventListener("load", () => processImg(img), { once: true });
      }
    }
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "usvg:toggle") {
      enabled = Boolean(msg.enabled);
      if (enabled) {
        scan();
      } else {
        restoreOriginals();
      }
    }
  });

  scan();
  const obs = new MutationObserver(() => scan());
  obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
})();
