(function (root) {
  "use strict";

  const SPEED_MIN = 0.25;
  const SPEED_MAX = 2.5;
  const SEMITONES_MIN = -12;
  const SEMITONES_MAX = 12;
  const REVERB_WET_MIN = 0;
  const REVERB_WET_MAX = 1;
  const REVERB_DECAY_MIN = 0.4;
  const REVERB_DECAY_MAX = 8.0;
  const PRE_DELAY_MIN = 0;
  const PRE_DELAY_MAX = 0.2;
  const LOWPASS_MIN = 300;
  const LOWPASS_MAX = 20000;
  const EQ_MIN = -12;
  const EQ_MAX = 12;
  const MAX_SONG_MEMORY = 500;
  const MAX_CUSTOM_PRESETS = 24;

  const REVERB_SPACES = [
    { id: "dreamy_hall", label: "Dreamy Hall", defaultDecay: 2.8, dampingHz: 4600 },
    { id: "cathedral", label: "Cathedral", defaultDecay: 4.5, dampingHz: 3400 },
    { id: "warm_room", label: "Warm Room", defaultDecay: 1.6, dampingHz: 5200 },
    { id: "midnight_cave", label: "Midnight Cave", defaultDecay: 3.8, dampingHz: 2600 },
    { id: "subtle_plate", label: "Subtle Plate", defaultDecay: 1.4, dampingHz: 6800 }
  ];

  const VALID_SPACE_IDS = new Set(REVERB_SPACES.map((s) => s.id));

  const DEFAULT_STATE = Object.freeze({
    enabled: false,
    preset_id: "normal",
    speed: 1.0,
    semitones: 0,
    tape_linked: true,
    reverb_space: "dreamy_hall",
    reverb_wet: 0,
    reverb_decay: 2.6,
    pre_delay: 0.025,
    lowpass_hz: 20000,
    bass_db: 0,
    mid_db: 0,
    treble_db: 0,
    stereo_8d: false,
    tape_warmth: false
  });

  const BUILTIN_PRESETS = [
    {
      id: "normal",
      name: "Normal",
      params: { ...DEFAULT_STATE, enabled: false, preset_id: "normal" }
    },
    {
      id: "slowed_reverb",
      name: "Slowed + Reverb",
      params: {
        enabled: true,
        preset_id: "slowed_reverb",
        speed: 0.84,
        semitones: 0,
        tape_linked: true,
        reverb_space: "dreamy_hall",
        reverb_wet: 0.34,
        reverb_decay: 2.8,
        pre_delay: 0.025,
        lowpass_hz: 16500,
        bass_db: 2.5,
        mid_db: 0,
        treble_db: -0.5,
        stereo_8d: false,
        tape_warmth: false
      }
    },
    {
      id: "deep_slowed",
      name: "Deep Slowed",
      params: {
        enabled: true,
        preset_id: "deep_slowed",
        speed: 0.72,
        semitones: 0,
        tape_linked: true,
        reverb_space: "midnight_cave",
        reverb_wet: 0.44,
        reverb_decay: 3.6,
        pre_delay: 0.035,
        lowpass_hz: 9500,
        bass_db: 5.0,
        mid_db: -1.0,
        treble_db: -2.0,
        stereo_8d: false,
        tape_warmth: true
      }
    },
    {
      id: "dreamy_hall",
      name: "Dreamy Hall",
      params: {
        enabled: true,
        preset_id: "dreamy_hall",
        speed: 0.88,
        semitones: 0,
        tape_linked: true,
        reverb_space: "cathedral",
        reverb_wet: 0.48,
        reverb_decay: 4.2,
        pre_delay: 0.04,
        lowpass_hz: 14000,
        bass_db: 1.5,
        mid_db: 0,
        treble_db: -1.0,
        stereo_8d: false,
        tape_warmth: true
      }
    },
    {
      id: "nightcore",
      name: "Nightcore",
      params: {
        enabled: true,
        preset_id: "nightcore",
        speed: 1.24,
        semitones: 0,
        tape_linked: true,
        reverb_space: "subtle_plate",
        reverb_wet: 0.08,
        reverb_decay: 1.1,
        pre_delay: 0.01,
        lowpass_hz: 20000,
        bass_db: 1.0,
        mid_db: 0,
        treble_db: 2.0,
        stereo_8d: false,
        tape_warmth: false
      }
    },
    {
      id: "daycore",
      name: "Daycore",
      params: {
        enabled: true,
        preset_id: "daycore",
        speed: 0.80,
        semitones: 0,
        tape_linked: true,
        reverb_space: "warm_room",
        reverb_wet: 0.28,
        reverb_decay: 2.3,
        pre_delay: 0.02,
        lowpass_hz: 12000,
        bass_db: 3.5,
        mid_db: 0,
        treble_db: -1.5,
        stereo_8d: false,
        tape_warmth: true
      }
    },
    {
      id: "muffled_car",
      name: "Muffled / Car",
      params: {
        enabled: true,
        preset_id: "muffled_car",
        speed: 0.86,
        semitones: 0,
        tape_linked: true,
        reverb_space: "warm_room",
        reverb_wet: 0.18,
        reverb_decay: 1.2,
        pre_delay: 0.01,
        lowpass_hz: 1100,
        bass_db: 7.5,
        mid_db: -2.5,
        treble_db: -5.0,
        stereo_8d: false,
        tape_warmth: true
      }
    },
    {
      id: "pitch_minus_2",
      name: "Pitch -2 st",
      params: {
        enabled: true,
        preset_id: "pitch_minus_2",
        speed: 1.0,
        semitones: -2,
        tape_linked: false,
        reverb_space: "subtle_plate",
        reverb_wet: 0.12,
        reverb_decay: 1.4,
        pre_delay: 0.015,
        lowpass_hz: 19000,
        bass_db: 1.5,
        mid_db: 0,
        treble_db: 0,
        stereo_8d: false,
        tape_warmth: false
      }
    }
  ];

  function clamp(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function roundTo(value, decimals) {
    const factor = Math.pow(10, decimals);
    return Math.round(value * factor) / factor;
  }

  function semitonesToRate(semitones) {
    const st = clamp(semitones, SEMITONES_MIN, SEMITONES_MAX, 0);
    return Math.pow(2, st / 12);
  }

  function rateToSemitones(rate) {
    const r = clamp(rate, SPEED_MIN, SPEED_MAX, 1.0);
    return 12 * Math.log2(r);
  }

  function effectivePitchSemitones(params) {
    const safe = sanitizeParams(params);
    if (!safe.enabled) return 0;
    return safe.tape_linked ? rateToSemitones(safe.speed) : safe.semitones;
  }

  function sanitizeParams(input) {
    const src = input && typeof input === "object" ? input : {};
    const space = VALID_SPACE_IDS.has(src.reverb_space) ? src.reverb_space : DEFAULT_STATE.reverb_space;
    const presetId = typeof src.preset_id === "string" && src.preset_id.trim().length > 0
      ? src.preset_id.trim().slice(0, 64)
      : "custom";

    return {
      enabled: Boolean(src.enabled),
      preset_id: presetId,
      speed: roundTo(clamp(src.speed, SPEED_MIN, SPEED_MAX, DEFAULT_STATE.speed), 3),
      semitones: roundTo(clamp(src.semitones, SEMITONES_MIN, SEMITONES_MAX, DEFAULT_STATE.semitones), 2),
      tape_linked: src.tape_linked === undefined ? DEFAULT_STATE.tape_linked : Boolean(src.tape_linked),
      reverb_space: space,
      reverb_wet: roundTo(clamp(src.reverb_wet, REVERB_WET_MIN, REVERB_WET_MAX, DEFAULT_STATE.reverb_wet), 3),
      reverb_decay: roundTo(clamp(src.reverb_decay, REVERB_DECAY_MIN, REVERB_DECAY_MAX, DEFAULT_STATE.reverb_decay), 2),
      pre_delay: roundTo(clamp(src.pre_delay, PRE_DELAY_MIN, PRE_DELAY_MAX, DEFAULT_STATE.pre_delay), 3),
      lowpass_hz: Math.round(clamp(src.lowpass_hz, LOWPASS_MIN, LOWPASS_MAX, DEFAULT_STATE.lowpass_hz)),
      bass_db: roundTo(clamp(src.bass_db, EQ_MIN, EQ_MAX, DEFAULT_STATE.bass_db), 1),
      mid_db: roundTo(clamp(src.mid_db, EQ_MIN, EQ_MAX, DEFAULT_STATE.mid_db), 1),
      treble_db: roundTo(clamp(src.treble_db, EQ_MIN, EQ_MAX, DEFAULT_STATE.treble_db), 1),
      stereo_8d: Boolean(src.stereo_8d),
      tape_warmth: Boolean(src.tape_warmth)
    };
  }

  function formatSpeedBadge(params) {
    const safe = sanitizeParams(params);
    if (!safe.enabled) return "";
    if (!safe.tape_linked && Math.abs(safe.speed - 1.0) < 0.01 && Math.abs(safe.semitones) >= 0.1) {
      const sign = safe.semitones > 0 ? "+" : "";
      const st = roundTo(safe.semitones, 1);
      return `${sign}${st}st`.slice(0, 4);
    }
    return `${safe.speed.toFixed(2)}`.replace(/^0\./, ".") + "x";
  }

  function getPresetById(id, customPresets) {
    const builtin = BUILTIN_PRESETS.find((p) => p.id === id);
    if (builtin) return builtin;
    if (Array.isArray(customPresets)) {
      return customPresets.find((p) => p && p.id === id) || null;
    }
    return null;
  }

  function buildAtempoChain(ratio) {
    const filters = [];
    let rem = clamp(ratio, 0.125, 8.0, 1.0);
    while (rem < 0.5) {
      filters.push("atempo=0.5");
      rem /= 0.5;
    }
    while (rem > 2.0) {
      filters.push("atempo=2.0");
      rem /= 2.0;
    }
    if (Math.abs(rem - 1.0) > 0.001) {
      filters.push(`atempo=${roundTo(rem, 4)}`);
    }
    return filters;
  }

  function buildFfmpegFilter(params, sampleRate) {
    const safe = sanitizeParams(params);
    const sr = Math.round(clamp(sampleRate, 8000, 192000, 48000));
    if (!safe.enabled) return "anull";

    const chain = [];
    if (safe.tape_linked) {
      if (Math.abs(safe.speed - 1.0) > 0.001) {
        const targetRate = Math.round(sr * safe.speed);
        chain.push(`asetrate=${targetRate}`);
        chain.push(`aresample=${sr}`);
      }
    } else {
      const pitchRatio = semitonesToRate(safe.semitones);
      if (Math.abs(pitchRatio - 1.0) > 0.001) {
        const targetRate = Math.round(sr * pitchRatio);
        chain.push(`asetrate=${targetRate}`);
        chain.push(`aresample=${sr}`);
      }
      const tempoCompensation = safe.speed / pitchRatio;
      chain.push(...buildAtempoChain(tempoCompensation));
    }

    if (Math.abs(safe.bass_db) > 0.05) {
      chain.push(`bass=g=${safe.bass_db}:f=100:t=q:w=0.7`);
    }
    if (Math.abs(safe.mid_db) > 0.05) {
      chain.push(`equalizer=f=1000:t=q:w=1.0:g=${safe.mid_db}`);
    }
    if (Math.abs(safe.treble_db) > 0.05) {
      chain.push(`treble=g=${safe.treble_db}:f=8000:t=q:w=0.7`);
    }
    if (safe.lowpass_hz < LOWPASS_MAX - 50) {
      chain.push(`lowpass=f=${safe.lowpass_hz}`);
    }
    if (safe.reverb_wet > 0.01) {
      const preDelayMs = Math.max(15, Math.round(safe.pre_delay * 1000 + 25));
      const secondTapMs = Math.min(900, Math.round(preDelayMs + safe.reverb_decay * 45));
      const decay1 = roundTo(clamp(0.18 + safe.reverb_wet * 0.52, 0.1, 0.78, 0.35), 2);
      const decay2 = roundTo(clamp(0.12 + safe.reverb_wet * 0.36, 0.05, 0.62, 0.25), 2);
      chain.push(`aecho=0.8:0.88:${preDelayMs}|${secondTapMs}:${decay1}|${decay2}`);
    }

    return chain.length > 0 ? chain.join(",") : "anull";
  }

  function shellQuoteSingle(value) {
    return `'${String(value).replace(/'/g, `'\\''`)}'`;
  }

  function buildFfmpegCommand(inputPath, params, outputPath) {
    const safeIn = inputPath && String(inputPath).trim() ? String(inputPath).trim() : "input.opus";
    const safeOut = outputPath && String(outputPath).trim() ? String(outputPath).trim() : "output_slowed.flac";
    const filter = buildFfmpegFilter(params, 48000);
    return `ffmpeg -y -i ${shellQuoteSingle(safeIn)} -af ${shellQuoteSingle(filter)} ${shellQuoteSingle(safeOut)}`;
  }

  function normalizeTrackKey(urlOrId) {
    if (!urlOrId || typeof urlOrId !== "string") return "";
    const trimmed = urlOrId.trim();
    if (!trimmed) return "";
    if (/^[A-Za-z0-9_-]{8,16}$/.test(trimmed)) return trimmed;
    try {
      const parsed = new URL(trimmed);
      const v = parsed.searchParams.get("v");
      if (v && /^[A-Za-z0-9_-]{6,20}$/.test(v)) return v;
      return parsed.pathname.slice(0, 64);
    } catch {
      return trimmed.slice(0, 64);
    }
  }

  function lruSet(mapObj, rawKey, value, maxEntries) {
    const key = normalizeTrackKey(rawKey);
    const limit = typeof maxEntries === "number" && maxEntries > 0 ? Math.floor(maxEntries) : MAX_SONG_MEMORY;
    const next = mapObj && typeof mapObj === "object" ? { ...mapObj } : {};
    if (!key) return next;
    if (Object.prototype.hasOwnProperty.call(next, key)) {
      delete next[key];
    }
    next[key] = sanitizeParams(value);
    const keys = Object.keys(next);
    while (keys.length > limit) {
      const oldest = keys.shift();
      if (oldest !== undefined) delete next[oldest];
    }
    return next;
  }

  function lruGet(mapObj, rawKey) {
    if (!mapObj || typeof mapObj !== "object") return null;
    const key = normalizeTrackKey(rawKey);
    if (!key || !Object.prototype.hasOwnProperty.call(mapObj, key)) return null;
    return sanitizeParams(mapObj[key]);
  }

  function toExportFxPayload(params) {
    const safe = sanitizeParams(params);
    return {
      enabled: safe.enabled,
      speed: safe.speed,
      semitones: safe.semitones,
      tape_linked: safe.tape_linked,
      reverb_wet: safe.reverb_wet,
      lowpass_hz: safe.lowpass_hz,
      bass_db: safe.bass_db
    };
  }

  const api = {
    SPEED_MIN,
    SPEED_MAX,
    SEMITONES_MIN,
    SEMITONES_MAX,
    REVERB_WET_MIN,
    REVERB_WET_MAX,
    REVERB_DECAY_MIN,
    REVERB_DECAY_MAX,
    PRE_DELAY_MIN,
    PRE_DELAY_MAX,
    LOWPASS_MIN,
    LOWPASS_MAX,
    EQ_MIN,
    EQ_MAX,
    MAX_SONG_MEMORY,
    MAX_CUSTOM_PRESETS,
    REVERB_SPACES,
    DEFAULT_STATE,
    BUILTIN_PRESETS,
    clamp,
    semitonesToRate,
    rateToSemitones,
    effectivePitchSemitones,
    sanitizeParams,
    formatSpeedBadge,
    getPresetById,
    buildAtempoChain,
    buildFfmpegFilter,
    buildFfmpegCommand,
    normalizeTrackKey,
    lruSet,
    lruGet,
    toExportFxPayload
  };

  root.FirebloodSlowedPresets = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
