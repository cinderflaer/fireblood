import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "..");

const Presets = require(path.join(PLUGIN_ROOT, "shared", "presets.js"));
const Impulse = require(path.join(PLUGIN_ROOT, "audio", "impulse.js"));
const PitchWorklet = require(path.join(PLUGIN_ROOT, "audio", "pitch-worklet.js"));

test("manifest.json follows frozen MV2 Gecko contract", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 2);
  assert.equal(manifest.name, "Music tweaks");
  assert.equal(manifest.browser_action.default_title, "Music tweaks");
  assert.equal(manifest.browser_specific_settings.gecko.id, "fireblood-ytm-slowed@fireblood.local");
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "115.0");
  assert.ok(manifest.web_accessible_resources.includes("audio/pitch-worklet.js"));
  assert.ok(manifest.web_accessible_resources.includes("icons/icon.svg"));
  assert.equal(manifest.commands["toggle-enabled"].suggested_key.default, "Alt+Shift+S");
  assert.equal(manifest.commands["speed-down"].suggested_key.default, "Alt+Shift+Comma");
  assert.equal(manifest.commands["speed-up"].suggested_key.default, "Alt+Shift+Period");
  assert.equal(manifest.commands["reset-normal"].suggested_key.default, "Alt+Shift+R");
});

test("presets schema includes 8 curated presets and valid clamping", () => {
  assert.equal(Presets.BUILTIN_PRESETS.length, 8);
  const ids = Presets.BUILTIN_PRESETS.map((p) => p.id);
  for (const required of [
    "normal",
    "slowed_reverb",
    "deep_slowed",
    "dreamy_hall",
    "nightcore",
    "daycore",
    "muffled_car",
    "pitch_minus_2"
  ]) {
    assert.ok(ids.includes(required), `missing preset ${required}`);
  }

  const clamped = Presets.sanitizeParams({
    enabled: true,
    speed: 99,
    semitones: -40,
    reverb_space: "invalid_space",
    reverb_wet: 2.5,
    reverb_decay: -1,
    pre_delay: 9,
    lowpass_hz: 10,
    bass_db: 50,
    mid_db: -50,
    treble_db: NaN
  });
  assert.equal(clamped.speed, Presets.SPEED_MAX);
  assert.equal(clamped.semitones, Presets.SEMITONES_MIN);
  assert.equal(clamped.reverb_space, "dreamy_hall");
  assert.equal(clamped.reverb_wet, 1);
  assert.equal(clamped.reverb_decay, Presets.REVERB_DECAY_MIN);
  assert.equal(clamped.pre_delay, Presets.PRE_DELAY_MAX);
  assert.equal(clamped.lowpass_hz, Presets.LOWPASS_MIN);
  assert.equal(clamped.bass_db, Presets.EQ_MAX);
  assert.equal(clamped.mid_db, Presets.EQ_MIN);
  assert.equal(clamped.treble_db, 0);
});

test("semitone and playbackRate conversions round-trip accurately", () => {
  for (const st of [-12, -5, -2, 0, 2, 7, 12]) {
    const rate = Presets.semitonesToRate(st);
    const back = Presets.rateToSemitones(rate);
    assert.ok(Math.abs(back - st) < 1e-6, `round-trip failed for ${st}: got ${back}`);
  }
  assert.ok(Math.abs(Presets.semitonesToRate(12) - 2.0) < 1e-9);
  assert.ok(Math.abs(Presets.semitonesToRate(-12) - 0.5) < 1e-9);
});

test("buildFfmpegFilter handles disabled, tape-linked, and independent pitch modes", () => {
  assert.equal(Presets.buildFfmpegFilter({ enabled: false, speed: 0.84 }), "anull");

  const slowed = Presets.buildFfmpegFilter(Presets.getPresetById("slowed_reverb").params, 48000);
  assert.match(slowed, /asetrate=40320/);
  assert.match(slowed, /aresample=48000/);
  assert.match(slowed, /aecho=/);
  assert.match(slowed, /lowpass=f=16500/);

  const indep = Presets.buildFfmpegFilter({
    enabled: true,
    speed: 1.0,
    semitones: -2,
    tape_linked: false,
    reverb_wet: 0,
    lowpass_hz: 20000
  }, 48000);
  assert.match(indep, /asetrate=/);
  assert.match(indep, /aresample=48000/);
  assert.match(indep, /atempo=/);

  const extreme = Presets.buildAtempoChain(0.25);
  assert.ok(extreme.length >= 2);
  assert.equal(extreme[0], "atempo=0.5");

  const cmd = Presets.buildFfmpegCommand("song's.opus", Presets.getPresetById("daycore").params, "out.flac");
  assert.match(cmd, /^ffmpeg -y -i /);
  assert.ok(cmd.includes("'song'\\''s.opus'"));
});

test("LRU song memory normalizes YouTube Music keys and bounds to 500 entries", () => {
  let mem = {};
  assert.equal(Presets.normalizeTrackKey("https://music.youtube.com/watch?v=abcDEF12345&list=RDAMVM"), "abcDEF12345");
  for (let i = 0; i < 505; i++) {
    mem = Presets.lruSet(mem, `track_id_${String(i).padStart(4, "0")}`, { enabled: true, speed: 0.84 }, 500);
  }
  assert.equal(Object.keys(mem).length, 500);
  assert.equal(Presets.lruGet(mem, "track_id_0000"), null);
  assert.ok(Presets.lruGet(mem, "track_id_0504"));
});

test("impulse generator is deterministic, stereo, bounded, and finite for all 5 spaces", () => {
  const spaces = Object.keys(Impulse.SPACE_CONFIGS);
  assert.equal(spaces.length, 5);
  for (const space of spaces) {
    const a = Impulse.generateImpulseData(space, 24000, 1.2);
    const b = Impulse.generateImpulseData(space, 24000, 1.2);
    assert.equal(a.left.length, a.right.length);
    assert.equal(a.left.length, Math.round(24000 * 1.2));
    assert.deepEqual(a.left, b.left);
    assert.deepEqual(a.right, b.right);

    let peak = 0;
    for (let i = 0; i < a.left.length; i++) {
      assert.ok(Number.isFinite(a.left[i]), `non-finite L sample in ${space}`);
      assert.ok(Number.isFinite(a.right[i]), `non-finite R sample in ${space}`);
      peak = Math.max(peak, Math.abs(a.left[i]), Math.abs(a.right[i]));
    }
    assert.ok(peak > 0.1 && peak <= 0.98, `unexpected peak ${peak} in ${space}`);
  }
});

test("pitch worklet DualGrainPitchShifter bypasses cleanly and shifts stably", () => {
  const shifter = new PitchWorklet.DualGrainPitchShifter(1024);
  const blockSize = 128;
  const inL = new Float32Array(blockSize);
  const inR = new Float32Array(blockSize);
  const outL = new Float32Array(blockSize);
  const outR = new Float32Array(blockSize);

  for (let i = 0; i < blockSize; i++) {
    inL[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.6;
    inR[i] = inL[i];
  }

  // Bypass mode must match input exactly.
  shifter.process([[inL, inR]], [[outL, outR]], 0, false);
  for (let i = 0; i < blockSize; i++) {
    assert.ok(Math.abs(outL[i] - inL[i]) < 1e-6);
  }

  // Pitch shift mode across multiple blocks must stay finite and non-silent.
  let energy = 0;
  for (let b = 0; b < 40; b++) {
    for (let i = 0; i < blockSize; i++) {
      const idx = b * blockSize + i;
      inL[i] = Math.sin((2 * Math.PI * 440 * idx) / 48000) * 0.6;
      inR[i] = inL[i];
    }
    shifter.process([[inL, inR]], [[outL, outR]], -3, true);
    for (let i = 0; i < blockSize; i++) {
      assert.ok(Number.isFinite(outL[i]) && Number.isFinite(outR[i]));
      assert.ok(Math.abs(outL[i]) <= 1.5);
      if (b > 20) energy += outL[i] * outL[i];
    }
  }
  assert.ok(energy > 1.0, `shifted output energy too low: ${energy}`);
});

test("static security hygiene: zero innerHTML, eval, new Function, or remote CDNs", () => {
  const dirs = ["shared", "audio", "background", "content", "popup"];
  for (const dir of dirs) {
    const fullDir = path.join(PLUGIN_ROOT, dir);
    for (const file of fs.readdirSync(fullDir)) {
      if (!file.endsWith(".js") && !file.endsWith(".html")) continue;
      const src = fs.readFileSync(path.join(fullDir, file), "utf8");
      assert.ok(!src.includes("innerHTML"), `innerHTML found in ${dir}/${file}`);
      assert.ok(!/\beval\s*\(/.test(src), `eval found in ${dir}/${file}`);
      assert.ok(!/\bnew\s+Function\b/.test(src), `new Function found in ${dir}/${file}`);
      assert.ok(!/outerHTML/.test(src), `outerHTML found in ${dir}/${file}`);
      assert.ok(!/document\.write/.test(src), `document.write found in ${dir}/${file}`);
      const remoteMatches = src.match(/https?:\/\/[^\s"'`)]+/g) || [];
      for (const url of remoteMatches) {
        assert.ok(
          url.startsWith("https://music.youtube.com") || url === "http://www.w3.org/2000/svg",
          `unexpected remote URL ${url} in ${dir}/${file}`
        );
      }
    }
  }
});

test("FirebloodSlowedEngine stays strictly lazy when enabled is false", () => {
  let audioCtxCreated = 0;
  let listenersAdded = 0;
  let rateWrites = 0;
  const fakeVideo = {
    _rate: 1.0,
    preservesPitch: true,
    get playbackRate() { return this._rate; },
    set playbackRate(v) { rateWrites += 1; this._rate = v; },
    addEventListener() { listenersAdded += 1; },
    removeEventListener() {},
  };
  class FakeAudioContext {
    constructor() { audioCtxCreated += 1; }
  }
  const origDoc = globalThis.document;
  const origAC = globalThis.AudioContext;
  try {
    globalThis.document = { querySelector: () => fakeVideo };
    globalThis.AudioContext = FakeAudioContext;
    delete require.cache[require.resolve(path.join(PLUGIN_ROOT, "audio", "engine.js"))];
    require(path.join(PLUGIN_ROOT, "audio", "engine.js"));
    const eng = new globalThis.FirebloodSlowedEngine();
    eng.applyParams({ enabled: false, speed: 0.85 }, true);
    assert.equal(audioCtxCreated, 0, "AudioContext must not be created when disabled");
    assert.equal(listenersAdded, 0, "media listeners must not be attached when disabled");
    assert.equal(rateWrites, 0, "playbackRate must not be touched when disabled and unattached");
    assert.equal(eng.getStatus().attached, false);
  } finally {
    globalThis.document = origDoc;
    if (origAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = origAC;
  }
});

test("ytm-ui uses compact 3-tab popover, custom dark toggle switches, and 24px player icon", () => {
  const uiSrc = fs.readFileSync(path.join(PLUGIN_ROOT, "content", "ytm-ui.js"), "utf8");
  const popupCss = fs.readFileSync(path.join(PLUGIN_ROOT, "popup", "popup.css"), "utf8");

  // Compact 3-tab structure
  assert.match(uiSrc, /width:\s*316px/);
  assert.match(uiSrc, /height:\s*48px/);
  assert.match(uiSrc, /role",\s*"tablist"/);
  assert.match(uiSrc, /role",\s*"tab"/);
  assert.match(uiSrc, /role",\s*"tabpanel"/);
  assert.match(uiSrc, /id:\s*"speed",\s*label:\s*"Speed"/);
  assert.match(uiSrc, /id:\s*"space",\s*label:\s*"Space"/);
  assert.match(uiSrc, /id:\s*"tone",\s*label:\s*"Tone"/);
  assert.match(uiSrc, /"Per-song"/);
  assert.match(uiSrc, /"Remember settings for this track"/);
  assert.match(uiSrc, /"8D Auto-Pan"/);
  assert.ok(!uiSrc.includes("Shortcuts: Alt+Shift+S toggle, , or . speed, R reset"), "cluttered bottom hint line should be removed");
  assert.match(uiSrc, /btn\.title\s*=\s*"Music tweaks \(Alt\+Shift\+S/);

  // Custom dark pill toggle switches (no native white checkboxes)
  assert.match(uiSrc, /\.switch\s*\{[\s\S]*?appearance:\s*none;[\s\S]*?width:\s*32px;[\s\S]*?height:\s*18px;/);
  assert.match(uiSrc, /\.switch:checked\s*\{[\s\S]*?background:\s*#ff0033;/);
  assert.match(uiSrc, /eightDCheck\.className\s*=\s*"switch"/);
  assert.match(uiSrc, /warmthCheck\.className\s*=\s*"switch"/);
  assert.match(uiSrc, /rememberCheck\.className\s*=\s*"switch"/);
  assert.match(popupCss, /input\[type="checkbox"\]\s*\{[\s\S]*?appearance:\s*none;[\s\S]*?width:\s*32px;[\s\S]*?height:\s*18px;/);

  // Exact YTM 24px player-bar icon size and button geometry
  assert.match(uiSrc, /btn\.appendChild\(makeIcon\("vinyl",\s*24\)\)/);
  assert.match(uiSrc, /r:\s*"8\.5"/);
  assert.match(uiSrc, /1\.85/);
  assert.match(uiSrc, /width:\s*40px;\s*\n\s*height:\s*40px;\s*\n\s*padding:\s*8px;\s*\n\s*border-radius:\s*50%;/);

  // Keep debounced MutationObserver intact
  assert.match(uiSrc, /setTimeout\(/);
  assert.match(uiSrc, /250\)/);

  // Mutual exclusion with Downloader popover + outside-click dismissal + watch?v= track URL extraction
  assert.ok(uiSrc.includes('new Event("fireblood:popover-open:music-tweaks")'));
  assert.ok(uiSrc.includes('"fireblood:popover-open:downloader"'));
  assert.ok(uiSrc.includes('document.addEventListener("pointerdown"'));
  assert.ok(uiSrc.includes("ytmusic-player-queue-item[selected] a[href*='watch?v=']"));
  assert.ok(!uiSrc.includes('"Download"'), "remixer popover must not render a redundant Download button");
  assert.ok(!uiSrc.includes("FB_SLOWED_EXPORT_DOWNLOAD"), "remixer popover must not trigger downloads directly");

  const bgSrc = fs.readFileSync(path.join(PLUGIN_ROOT, "background", "background.js"), "utf8");
  assert.ok(bgSrc.includes("if (response && response.ok)"));
});
