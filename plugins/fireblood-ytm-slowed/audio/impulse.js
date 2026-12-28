(function (root) {
  "use strict";

  const SPACE_CONFIGS = {
    dreamy_hall: {
      seed: 0x51a7e21d,
      defaultDecay: 2.8,
      dampingHz: 4600,
      decayCurve: 2.4,
      earlyTaps: [
        [0.011, 0.38, -0.35],
        [0.019, 0.31, 0.42],
        [0.029, 0.24, -0.2],
        [0.043, 0.20, 0.28],
        [0.061, 0.14, -0.5]
      ]
    },
    cathedral: {
      seed: 0x2c8b94f1,
      defaultDecay: 4.5,
      dampingHz: 3400,
      decayCurve: 2.1,
      earlyTaps: [
        [0.017, 0.34, 0.3],
        [0.031, 0.29, -0.45],
        [0.052, 0.24, 0.5],
        [0.079, 0.19, -0.25],
        [0.112, 0.16, 0.35],
        [0.149, 0.12, -0.4]
      ]
    },
    warm_room: {
      seed: 0x79b31c05,
      defaultDecay: 1.6,
      dampingHz: 5200,
      decayCurve: 3.1,
      earlyTaps: [
        [0.006, 0.46, -0.25],
        [0.011, 0.34, 0.3],
        [0.017, 0.26, -0.15],
        [0.024, 0.18, 0.22]
      ]
    },
    midnight_cave: {
      seed: 0x9e3779b9,
      defaultDecay: 3.8,
      dampingHz: 2600,
      decayCurve: 2.0,
      earlyTaps: [
        [0.023, 0.40, -0.4],
        [0.041, 0.32, 0.45],
        [0.067, 0.27, -0.55],
        [0.097, 0.21, 0.38],
        [0.138, 0.17, -0.3]
      ]
    },
    subtle_plate: {
      seed: 0x41f0c3a7,
      defaultDecay: 1.4,
      dampingHz: 6800,
      decayCurve: 2.9,
      earlyTaps: [
        [0.003, 0.36, -0.5],
        [0.007, 0.32, 0.5],
        [0.012, 0.22, -0.3],
        [0.018, 0.16, 0.3]
      ]
    }
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function generateImpulseData(spaceId, sampleRate, decaySeconds, dampingHz) {
    const cfg = SPACE_CONFIGS[spaceId] || SPACE_CONFIGS.dreamy_hall;
    const sr = Math.round(clampNumber(sampleRate, 8000, 192000, 48000));
    const decay = clampNumber(decaySeconds, 0.4, 8.0, cfg.defaultDecay);
    const cutoff = clampNumber(dampingHz, 600, 18000, cfg.dampingHz);
    const length = Math.max(256, Math.round(sr * decay));

    const left = new Float32Array(length);
    const right = new Float32Array(length);
    const randL = mulberry32(cfg.seed);
    const randR = mulberry32(cfg.seed ^ 0x85ebca6b);

    // One-pole low-pass damping coefficient for warm, non-metallic tail.
    const rc = 1 / (2 * Math.PI * cutoff);
    const dt = 1 / sr;
    const alpha = dt / (rc + dt);

    const fadeInSamples = Math.max(1, Math.round(sr * 0.008));
    const fadeOutSamples = Math.max(1, Math.round(sr * 0.05));

    let prevL = 0;
    let prevR = 0;

    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const env = Math.pow(1 - progress, cfg.decayCurve);
      const fadeIn = i < fadeInSamples ? i / fadeInSamples : 1;
      const fadeOut = i > length - fadeOutSamples ? (length - i) / fadeOutSamples : 1;
      const amp = env * fadeIn * fadeOut;

      const noiseL = (randL() * 2 - 1) * amp;
      const noiseR = (randR() * 2 - 1) * amp;

      // Progressive damping softens high frequencies further into the tail.
      const tailAlpha = alpha * (1 - 0.55 * progress);
      prevL = prevL + tailAlpha * (noiseL - prevL);
      prevR = prevR + tailAlpha * (noiseR - prevR);

      left[i] = prevL;
      right[i] = prevR;
    }

    // Add deterministic early reflections for spatial depth.
    for (let t = 0; t < cfg.earlyTaps.length; t++) {
      const [timeSec, gain, pan] = cfg.earlyTaps[t];
      const idx = Math.round(timeSec * sr);
      if (idx >= 0 && idx < length) {
        const lGain = gain * Math.sqrt(0.5 * (1 - pan));
        const rGain = gain * Math.sqrt(0.5 * (1 + pan));
        left[idx] += lGain;
        right[idx] += rGain;
        if (idx + 1 < length) {
          left[idx + 1] += lGain * 0.45;
          right[idx + 1] += rGain * 0.45;
        }
      }
    }

    // Normalize peak strictly below 0.98 and guard against non-finite values.
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const al = Number.isFinite(left[i]) ? Math.abs(left[i]) : 0;
      const ar = Number.isFinite(right[i]) ? Math.abs(right[i]) : 0;
      if (al > peak) peak = al;
      if (ar > peak) peak = ar;
    }

    if (peak > 0) {
      const scale = 0.85 / peak;
      for (let i = 0; i < length; i++) {
        left[i] = Number.isFinite(left[i]) ? left[i] * scale : 0;
        right[i] = Number.isFinite(right[i]) ? right[i] * scale : 0;
      }
    }

    return { left, right, sampleRate: sr, length, spaceId: SPACE_CONFIGS[spaceId] ? spaceId : "dreamy_hall" };
  }

  function createImpulseBuffer(audioCtx, spaceId, decaySeconds, dampingHz) {
    const data = generateImpulseData(spaceId, audioCtx.sampleRate, decaySeconds, dampingHz);
    const buffer = audioCtx.createBuffer(2, data.length, data.sampleRate);
    buffer.copyToChannel(data.left, 0);
    buffer.copyToChannel(data.right, 1);
    return buffer;
  }

  const api = {
    SPACE_CONFIGS,
    generateImpulseData,
    createImpulseBuffer
  };

  root.FirebloodImpulse = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
