"use strict";

const BRIDGE_URL = "http://127.0.0.1:11439/vectorize";
const TIMEOUT_MS = 10000;

async function postVectorize(payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(BRIDGE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      return { ok: false, error: "http_" + resp.status };
    }
    return await resp.json();
  } catch (err) {
    return { ok: false, error: String(err && err.name ? err.name : err) };
  } finally {
    clearTimeout(timer);
  }
}

browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "usvg:vectorize") {
    return undefined;
  }
  return postVectorize({
    src: msg.src || "",
    data_uri: msg.data_uri || "",
    width: msg.width || 0,
    height: msg.height || 0,
    alt: msg.alt || "",
    id: msg.id || "",
  });
});
