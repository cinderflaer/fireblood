import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dec = new TextDecoder("utf-8");
const enc = new TextEncoder();

function loadWasmWithMockHost(wasmPath, opts = {}) {
  const bytes = fs.readFileSync(wasmPath);
  assert.equal(bytes[0], 0x00);
  assert.equal(bytes[1], 0x61); // 'a'
  assert.equal(bytes[2], 0x73); // 's'
  assert.equal(bytes[3], 0x6d); // 'm'

  const state = {
    logs: [],
    styles: new Map(),
    nodes: new Map(),
    clickHandlers: new Map(),
    audioRates: [],
    storage: new Map(),
    clipboard: [],
    nextNode: 1,
    body: { tag: "body", attrs: {}, classes: [], text: "", children: [] },
  };
  let memory = null;

  function memU8() {
    return new Uint8Array(memory.buffer);
  }
  function readStr(ptr, len) {
    if (!ptr || len <= 0) return "";
    return dec.decode(memU8().subarray(ptr >>> 0, (ptr >>> 0) + (len >>> 0)));
  }
  function writeStr(outPtr, outCap, text) {
    const raw = enc.encode(text);
    const n = Math.min(raw.length, outCap >>> 0);
    memU8().set(raw.subarray(0, n), outPtr >>> 0);
    return n;
  }

  const api = {
    fb_host_log(level, ptr, len) {
      state.logs.push({ level, msg: readStr(ptr, len) });
    },
    fb_host_inject_css(idPtr, idLen, cssPtr, cssLen) {
      state.styles.set(readStr(idPtr, idLen), readStr(cssPtr, cssLen));
      return 1;
    },
    fb_host_query_selector(selPtr, selLen) {
      const sel = readStr(selPtr, selLen);
      if (sel === "body") {
        const id = state.nextNode++;
        state.nodes.set(id, state.body);
        return id;
      }
      return 0;
    },
    fb_host_create_el(tagPtr, tagLen) {
      const id = state.nextNode++;
      state.nodes.set(id, {
        tag: readStr(tagPtr, tagLen),
        attrs: {},
        classes: [],
        text: "",
        children: [],
      });
      return id;
    },
    fb_host_set_text(nodeId, ptr, len) {
      const el = state.nodes.get(nodeId | 0);
      if (!el) return 0;
      el.text = readStr(ptr, len);
      return 1;
    },
    fb_host_set_attr(nodeId, kPtr, kLen, vPtr, vLen) {
      const el = state.nodes.get(nodeId | 0);
      if (!el) return 0;
      el.attrs[readStr(kPtr, kLen)] = readStr(vPtr, vLen);
      return 1;
    },
    fb_host_add_class(nodeId, ptr, len) {
      const el = state.nodes.get(nodeId | 0);
      if (!el) return 0;
      el.classes.push(readStr(ptr, len));
      return 1;
    },
    fb_host_append_child(parentId, childId) {
      const p = state.nodes.get(parentId | 0);
      const c = state.nodes.get(childId | 0);
      if (!p || !c) return 0;
      p.children.push(c);
      return 1;
    },
    fb_host_remove(nodeId) {
      return state.nodes.delete(nodeId | 0) ? 1 : 0;
    },
    fb_host_on_click(nodeId, handlerId) {
      state.clickHandlers.set(handlerId >>> 0, nodeId | 0);
      return 1;
    },
    fb_host_get_url(outPtr, outCap) {
      return writeStr(outPtr, outCap, opts.url || "https://example.com/test");
    },
    fb_host_get_host(outPtr, outCap) {
      return writeStr(outPtr, outCap, opts.host || "example.com");
    },
    fb_host_storage_get(kPtr, kLen, outPtr, outCap) {
      const val = state.storage.get(readStr(kPtr, kLen));
      if (val === undefined) return -1;
      return writeStr(outPtr, outCap, val);
    },
    fb_host_storage_set(kPtr, kLen, vPtr, vLen) {
      state.storage.set(readStr(kPtr, kLen), readStr(vPtr, vLen));
      return 1;
    },
    fb_host_clipboard_write(ptr, len) {
      state.clipboard.push(readStr(ptr, len));
      return 1;
    },
    fb_host_audio_set_rate(rateMilli, preservePitch) {
      state.audioRates.push({ rateMilli: rateMilli >>> 0, preservePitch: preservePitch >>> 0 });
      return 1;
    },
  };

  const mod = new WebAssembly.Module(bytes);
  const inst = new WebAssembly.Instance(mod, { env: api, fb_host: api });
  const exports = inst.exports;
  memory = exports.memory;
  if (typeof exports.__wasm_call_ctors === "function") {
    exports.__wasm_call_ctors();
  }
  return { exports, state, memU8, readStr };
}

test("blood-link-guard.wasm strips trackers, blocks ad hosts, allows clean URLs", () => {
  const wasmPath = path.resolve("inject/examples/blood-link-guard/.fb-build/plugin.wasm");
  const { exports, state, memU8, readStr } = loadWasmWithMockHost(wasmPath);

  assert.equal(exports.fb_plugin_init(), 0);
  assert.ok(state.logs.some((l) => l.msg.includes("blood-link-guard")));

  const CAP = 4096;
  const urlPtr = exports.blood_alloc(CAP, 16) >>> 0;
  const outPtr = exports.blood_alloc(CAP, 16) >>> 0;

  function evalReq(url) {
    const raw = enc.encode(url);
    memU8().set(raw, urlPtr);
    const rc = exports.fb_on_request(urlPtr, raw.length, outPtr, CAP) | 0;
    if (rc > 0) return { rc, redirect: readStr(outPtr, rc) };
    return { rc, redirect: null };
  }

  const stripped = evalReq("https://youtu.be/abc123?si=xyz&utm_source=x&t=42#top");
  assert.ok(stripped.rc > 0);
  assert.equal(stripped.redirect, "https://youtu.be/abc123?t=42#top");

  const blocked = evalReq("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js");
  assert.equal(blocked.rc, -1);

  const blocked2 = evalReq("https://doubleclick.net/pixel");
  assert.equal(blocked2.rc, -1);

  const clean = evalReq("https://example.com/article?id=7");
  assert.equal(clean.rc, 0);
});

test("blood-page-tweak.wasm injects CSS + DOM badge and responds to click handlers", () => {
  const wasmPath = path.resolve("inject/examples/blood-page-tweak/.fb-build/plugin.wasm");
  const { exports, state } = loadWasmWithMockHost(wasmPath, {
    host: "music.youtube.com",
    url: "https://music.youtube.com/",
  });

  assert.equal(exports.fb_plugin_init(), 0);
  assert.equal(exports.fb_on_dom_ready(), 0);

  assert.ok(state.styles.has("fb-page-tweak-css"));
  assert.ok(state.styles.get("fb-page-tweak-css").includes(".fb-blood-badge"));

  assert.equal(state.body.children.length, 1);
  const badge = state.body.children[0];
  assert.equal(badge.tag, "div");
  assert.ok(badge.classes.includes("fb-blood-badge"));
  assert.equal(badge.attrs["data-fb-host"], "music.youtube.com");
  assert.equal(badge.children.length, 3);
  assert.equal(badge.children[0].text, "Blood WASM");
  assert.equal(badge.children[1].text, "0.85x");
  assert.equal(badge.children[2].text, "1.0x");

  assert.ok(state.clickHandlers.has(1));
  assert.ok(state.clickHandlers.has(2));

  assert.equal(exports.fb_on_click(1), 0);
  assert.equal(exports.fb_on_click(2), 0);
  assert.equal(exports.fb_on_click(99), 1);

  assert.deepEqual(state.audioRates, [
    { rateMilli: 850, preservePitch: 1 },
    { rateMilli: 1000, preservePitch: 1 },
  ]);
});
