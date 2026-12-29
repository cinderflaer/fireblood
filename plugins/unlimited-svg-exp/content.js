(function () {
  "use strict";

  const MIN_DIM = 16;
  const MAX_DIM = 1400;
  const PROCESSED_ATTR = "data-usvg-exp";

  function isRasterCandidate(img) {
    if (!img || img.hasAttribute(PROCESSED_ATTR)) return false;
    const src = img.getAttribute("src") || "";
    if (!src || src.startsWith("data:image/svg+xml") || /\.svg(\?|$)/i.test(src)) {
      return false;
    }
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (w < MIN_DIM || h < MIN_DIM || w > MAX_DIM || h > MAX_DIM) {
      return false;
    }
    return true;
  }

  function readAsDataUri(img) {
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
    if (!isRasterCandidate(img)) return;
    img.setAttribute(PROCESSED_ATTR, "pending");
    const dataUri = await readAsDataUri(img);
    if (!dataUri) {
      img.setAttribute(PROCESSED_ATTR, "skip-fetch");
      return;
    }
    const res = await browser.runtime.sendMessage({
      type: "usvg:vectorize",
      src: img.currentSrc || img.getAttribute("src") || "",
      data_uri: dataUri,
      width: img.naturalWidth || 0,
      height: img.naturalHeight || 0,
      alt: img.alt || "",
      id: img.id || "",
    });
    if (res && res.ok && res.class === "Graphic" && res.data_uri && res.data_uri.startsWith("data:image/svg+xml;base64,")) {
      img.setAttribute("data-usvg-orig-src", img.getAttribute("src") || "");
      img.setAttribute(PROCESSED_ATTR, "replaced:" + (res.sha256 || "").slice(0, 12));
      img.src = res.data_uri;
    } else if (res && res.class === "Photo") {
      img.setAttribute(PROCESSED_ATTR, "kept-photo");
    } else {
      img.setAttribute(PROCESSED_ATTR, "miss");
    }
  }

  function scan() {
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

  scan();
  const obs = new MutationObserver(() => scan());
  obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
})();
