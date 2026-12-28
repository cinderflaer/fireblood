(function (root) {
  "use strict";

  const BUFFER_SIZE = 8192;
  const BUFFER_MASK = BUFFER_SIZE - 1;
  const DEFAULT_WINDOW_SIZE = 2048;

  class DualGrainPitchShifter {
    constructor(windowSize) {
      this.windowSize = windowSize || DEFAULT_WINDOW_SIZE;
      this.buffers = [];
      this.writePos = 0;
      this.grainPhase = 0;
      this.currentSemitones = 0;
      this.smoothing = 0.002;
    }

    ensureChannels(channelCount) {
      while (this.buffers.length < channelCount) {
        this.buffers.push(new Float32Array(BUFFER_SIZE));
      }
    }

    readLinear(buffer, delaySamples) {
      let readPos = this.writePos - delaySamples;
      while (readPos < 0) readPos += BUFFER_SIZE;
      const idx0 = Math.floor(readPos) & BUFFER_MASK;
      const idx1 = (idx0 + 1) & BUFFER_MASK;
      const frac = readPos - Math.floor(readPos);
      const s0 = buffer[idx0];
      const s1 = buffer[idx1];
      return s0 + (s1 - s0) * frac;
    }

    process(inputs, outputs, targetSemitones, enabled) {
      const input = inputs && inputs[0];
      const output = outputs && outputs[0];
      if (!output || output.length === 0) return;

      if (!input || input.length === 0 || !input[0]) {
        for (let ch = 0; ch < output.length; ch++) {
          output[ch].fill(0);
        }
        return;
      }

      const channelCount = Math.min(input.length, output.length);
      const frameCount = output[0].length;
      this.ensureChannels(channelCount);

      const safeTarget = Number.isFinite(targetSemitones)
        ? Math.min(12, Math.max(-12, targetSemitones))
        : 0;

      // Clean bypass when disabled or effectively zero shift.
      if (!enabled || (Math.abs(safeTarget) < 0.005 && Math.abs(this.currentSemitones) < 0.005)) {
        this.currentSemitones = 0;
        for (let ch = 0; ch < channelCount; ch++) {
          const inCh = input[ch];
          const outCh = output[ch];
          for (let i = 0; i < frameCount; i++) {
            const sample = Number.isFinite(inCh[i]) ? inCh[i] : 0;
            this.buffers[ch][(this.writePos + i) & BUFFER_MASK] = sample;
            outCh[i] = sample;
          }
        }
        this.writePos = (this.writePos + frameCount) & BUFFER_MASK;
        return;
      }

      const win = this.windowSize;
      const baseDelay = 2;

      for (let i = 0; i < frameCount; i++) {
        this.currentSemitones += (safeTarget - this.currentSemitones) * this.smoothing;
        const pitchRatio = Math.pow(2, this.currentSemitones / 12);
        const phaseInc = (1 - pitchRatio) / win;

        const p1 = this.grainPhase;
        const p2 = p1 >= 0.5 ? p1 - 0.5 : p1 + 0.5;

        const w1 = 0.5 * (1 - Math.cos(2 * Math.PI * p1));
        const w2 = 0.5 * (1 - Math.cos(2 * Math.PI * p2));

        const d1 = baseDelay + p1 * win;
        const d2 = baseDelay + p2 * win;

        for (let ch = 0; ch < channelCount; ch++) {
          const sample = Number.isFinite(input[ch][i]) ? input[ch][i] : 0;
          const buf = this.buffers[ch];
          buf[this.writePos] = sample;

          const v1 = this.readLinear(buf, d1);
          const v2 = this.readLinear(buf, d2);
          const outSample = v1 * w1 + v2 * w2;
          output[ch][i] = Number.isFinite(outSample) ? Math.max(-1.5, Math.min(1.5, outSample)) : 0;
        }

        this.writePos = (this.writePos + 1) & BUFFER_MASK;
        this.grainPhase += phaseInc;
        while (this.grainPhase >= 1) this.grainPhase -= 1;
        while (this.grainPhase < 0) this.grainPhase += 1;
      }
    }
  }

  if (typeof AudioWorkletProcessor !== "undefined" && typeof registerProcessor === "function") {
    class FirebloodPitchProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [
          {
            name: "semitones",
            defaultValue: 0,
            minValue: -12,
            maxValue: 12,
            automationRate: "k-rate"
          },
          {
            name: "enabled",
            defaultValue: 0,
            minValue: 0,
            maxValue: 1,
            automationRate: "k-rate"
          }
        ];
      }

      constructor() {
        super();
        this.shifter = new DualGrainPitchShifter(DEFAULT_WINDOW_SIZE);
      }

      process(inputs, outputs, parameters) {
        const semitones = parameters.semitones ? parameters.semitones[0] : 0;
        const enabled = parameters.enabled ? parameters.enabled[0] > 0.5 : false;
        this.shifter.process(inputs, outputs, semitones, enabled);
        return true;
      }
    }

    registerProcessor("fireblood-pitch-processor", FirebloodPitchProcessor);
  }

  const api = {
    BUFFER_SIZE,
    DEFAULT_WINDOW_SIZE,
    DualGrainPitchShifter
  };

  root.FirebloodPitchWorklet = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
