(function (root) {
  "use strict";

  const Presets = root.FirebloodSlowedPresets;
  const Impulse = root.FirebloodImpulse;

  // WeakMap prevents duplicate MediaElementAudioSourceNode errors on SPA navigation.
  const SOURCE_NODE_MAP = new WeakMap();
  const CONTEXT_MAP = new WeakMap();

  function buildWarmthCurve(amount) {
    const samples = 512;
    const curve = new Float32Array(samples);
    const k = Math.max(0, amount) * 8;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = k <= 0.001 ? x : ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  class FirebloodSlowedEngine {
    constructor() {
      this.ctx = null;
      this.mediaEl = null;
      this.sourceNode = null;
      this.nodes = null;
      this.pitchNode = null;
      this.workletLoaded = false;
      this.workletLoading = false;
      this.params = Presets ? Presets.sanitizeParams(Presets.DEFAULT_STATE) : { enabled: false, speed: 1.0, semitones: 0, tape_linked: true };
      this.lastIrKey = "";
      this.applyingRate = false;
      this.boundRateGuard = () => this.onRateChange();
      this.boundResume = () => this.resumeContext();
    }

    getMediaElement() {
      const candidate = document.querySelector("video.html5-main-video") || document.querySelector("video") || document.querySelector("audio");
      return candidate || null;
    }

    ensureAttached() {
      const el = this.getMediaElement();
      if (!el) return false;

      if (this.mediaEl === el && this.ctx && this.nodes) {
        return true;
      }

      if (this.mediaEl && this.mediaEl !== el) {
        this.mediaEl.removeEventListener("ratechange", this.boundRateGuard);
        this.mediaEl.removeEventListener("play", this.boundResume);
      }

      this.mediaEl = el;
      this.mediaEl.addEventListener("ratechange", this.boundRateGuard);
      this.mediaEl.addEventListener("play", this.boundResume);

      if (!this.ctx) {
        const existingCtx = CONTEXT_MAP.get(el);
        if (existingCtx) {
          this.ctx = existingCtx;
        } else {
          const AudioCtx = root.AudioContext || root.webkitAudioContext;
          if (!AudioCtx) return false;
          this.ctx = new AudioCtx({ latencyHint: "playback" });
          CONTEXT_MAP.set(el, this.ctx);
        }
      }

      let source = SOURCE_NODE_MAP.get(el);
      if (!source) {
        try {
          source = this.ctx.createMediaElementSource(el);
          SOURCE_NODE_MAP.set(el, source);
        } catch {
          return false;
        }
      }
      this.sourceNode = source;

      if (!this.nodes) {
        this.buildGraph();
      } else {
        try {
          this.sourceNode.disconnect();
        } catch {
          // Ignore already disconnected state.
        }
        this.sourceNode.connect(this.nodes.inputGain);
      }

      this.loadWorklet();
      this.applyParams(this.params, true);
      return true;
    }

    buildGraph() {
      const ctx = this.ctx;
      const inputGain = ctx.createGain();
      const pitchPassthrough = ctx.createGain();
      const bassFilter = ctx.createBiquadFilter();
      bassFilter.type = "lowshelf";
      bassFilter.frequency.value = 100;

      const midFilter = ctx.createBiquadFilter();
      midFilter.type = "peaking";
      midFilter.frequency.value = 1000;
      midFilter.Q.value = 1.0;

      const trebleFilter = ctx.createBiquadFilter();
      trebleFilter.type = "highshelf";
      trebleFilter.frequency.value = 8000;

      const lowpassFilter = ctx.createBiquadFilter();
      lowpassFilter.type = "lowpass";
      lowpassFilter.frequency.value = 20000;
      lowpassFilter.Q.value = 0.707;

      const warmthShaper = ctx.createWaveShaper();
      warmthShaper.oversample = "2x";
      warmthShaper.curve = buildWarmthCurve(0);

      const panner8D = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 0.14;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0;
      lfo.connect(lfoDepth);
      if (panner8D) {
        lfoDepth.connect(panner8D.pan);
      }
      lfo.start();

      const dryGain = ctx.createGain();
      dryGain.gain.value = 1.0;

      const preDelay = ctx.createDelay(0.25);
      preDelay.delayTime.value = 0.025;

      const convolver = ctx.createConvolver();
      convolver.normalize = true;

      const reverbDamp = ctx.createBiquadFilter();
      reverbDamp.type = "lowpass";
      reverbDamp.frequency.value = 4600;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0;

      const sumGain = ctx.createGain();
      sumGain.gain.value = 1.0;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -1.5;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;

      this.sourceNode.connect(inputGain);
      inputGain.connect(pitchPassthrough);
      pitchPassthrough.connect(bassFilter);
      bassFilter.connect(midFilter);
      midFilter.connect(trebleFilter);
      trebleFilter.connect(lowpassFilter);
      lowpassFilter.connect(warmthShaper);

      const postWarmth = panner8D ? panner8D : warmthShaper;
      if (panner8D) {
        warmthShaper.connect(panner8D);
      }

      postWarmth.connect(dryGain);
      dryGain.connect(sumGain);

      postWarmth.connect(preDelay);
      preDelay.connect(convolver);
      convolver.connect(reverbDamp);
      reverbDamp.connect(wetGain);
      wetGain.connect(sumGain);

      sumGain.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      this.nodes = {
        inputGain,
        pitchPassthrough,
        bassFilter,
        midFilter,
        trebleFilter,
        lowpassFilter,
        warmthShaper,
        panner8D,
        lfo,
        lfoDepth,
        dryGain,
        preDelay,
        convolver,
        reverbDamp,
        wetGain,
        sumGain,
        compressor,
        analyser
      };
    }

    async loadWorklet() {
      if (this.workletLoaded || this.workletLoading || !this.ctx || !this.ctx.audioWorklet) return;
      if (typeof root.browser === "undefined" || !root.browser.runtime || !root.browser.runtime.getURL) return;

      this.workletLoading = true;
      try {
        const workletUrl = root.browser.runtime.getURL("audio/pitch-worklet.js");
        await this.ctx.audioWorklet.addModule(workletUrl);
        this.pitchNode = new AudioWorkletNode(this.ctx, "fireblood-pitch-processor", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2]
        });

        this.nodes.inputGain.disconnect();
        this.nodes.inputGain.connect(this.pitchNode);
        this.pitchNode.connect(this.nodes.bassFilter);
        this.workletLoaded = true;
        this.updatePitchNode();
      } catch {
        this.workletLoaded = false;
      } finally {
        this.workletLoading = false;
      }
    }

    updatePitchNode() {
      if (!this.pitchNode || !this.ctx) return;
      const now = this.ctx.currentTime;
      const useIndependent = this.params.enabled && !this.params.tape_linked;
      const enabledParam = this.pitchNode.parameters.get("enabled");
      const semiParam = this.pitchNode.parameters.get("semitones");
      if (enabledParam) enabledParam.setValueAtTime(useIndependent ? 1 : 0, now);
      if (semiParam) semiParam.setValueAtTime(useIndependent ? this.params.semitones : 0, now);
    }

    updateImpulseIfNeeded() {
      if (!this.ctx || !this.nodes || !Impulse) return;
      const spaceId = this.params.reverb_space || "dreamy_hall";
      const decay = this.params.reverb_decay || 2.6;
      const cfg = Impulse.SPACE_CONFIGS[spaceId] || Impulse.SPACE_CONFIGS.dreamy_hall;
      const irKey = `${spaceId}:${decay.toFixed(2)}:${this.ctx.sampleRate}`;
      if (irKey === this.lastIrKey) return;

      try {
        const buffer = Impulse.createImpulseBuffer(this.ctx, spaceId, decay, cfg.dampingHz);
        this.nodes.convolver.buffer = buffer;
        this.nodes.reverbDamp.frequency.setTargetAtTime(cfg.dampingHz, this.ctx.currentTime, 0.03);
        this.lastIrKey = irKey;
      } catch {
        // Keep previous IR if buffer allocation fails.
      }
    }

    applyMediaPlaybackRate() {
      const el = this.mediaEl || this.getMediaElement();
      if (!el) return;

      const targetRate = this.params.enabled ? this.params.speed : 1.0;
      const preservePitch = !this.params.enabled || !this.params.tape_linked;

      this.applyingRate = true;
      try {
        if ("preservesPitch" in el) el.preservesPitch = preservePitch;
        if ("mozPreservesPitch" in el) el.mozPreservesPitch = preservePitch;
        if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = preservePitch;
        if (Math.abs(el.playbackRate - targetRate) > 0.001) {
          el.playbackRate = targetRate;
        }
      } finally {
        this.applyingRate = false;
      }
    }

    onRateChange() {
      if (this.applyingRate || !this.params.enabled) return;
      const el = this.mediaEl;
      if (!el) return;
      if (Math.abs(el.playbackRate - this.params.speed) > 0.005) {
        this.applyMediaPlaybackRate();
      }
    }

    resumeContext() {
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    applyParams(nextParams, forceImmediate) {
      this.params = Presets ? Presets.sanitizeParams(nextParams) : { ...nextParams };

      // Strictly lazy-attach: when disabled and not yet attached, leave <video> & AudioContext untouched.
      if (!this.params.enabled && (!this.ctx || !this.nodes)) {
        return;
      }

      // Apply playbackRate & pitch preservation immediately even before AudioContext is unlocked.
      this.applyMediaPlaybackRate();

      if (this.params.enabled && !this.ensureAttached()) {
        return;
      }
      if (!this.ctx || !this.nodes) return;

      if (this.params.enabled && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }

      const now = this.ctx.currentTime;
      const tau = forceImmediate ? 0.005 : 0.025;
      const active = this.params.enabled;

      const wet = active ? this.params.reverb_wet : 0;
      const dry = active ? Math.max(0.22, 1.0 - wet * 0.45) : 1.0;

      if (active && wet > 0.005) {
        this.updateImpulseIfNeeded();
      }

      this.nodes.bassFilter.gain.setTargetAtTime(active ? this.params.bass_db : 0, now, tau);
      this.nodes.midFilter.gain.setTargetAtTime(active ? this.params.mid_db : 0, now, tau);
      this.nodes.trebleFilter.gain.setTargetAtTime(active ? this.params.treble_db : 0, now, tau);
      this.nodes.lowpassFilter.frequency.setTargetAtTime(active ? this.params.lowpass_hz : 20000, now, tau);
      this.nodes.preDelay.delayTime.setTargetAtTime(active ? this.params.pre_delay : 0, now, tau);
      this.nodes.wetGain.gain.setTargetAtTime(wet, now, tau);
      this.nodes.dryGain.gain.setTargetAtTime(dry, now, tau);
      this.nodes.lfoDepth.gain.setTargetAtTime(active && this.params.stereo_8d ? 0.72 : 0, now, 0.12);
      this.nodes.warmthShaper.curve = buildWarmthCurve(active && this.params.tape_warmth ? 0.55 : 0);

      this.updatePitchNode();
    }

    getFrequencyData(targetArray) {
      if (!this.nodes || !this.nodes.analyser || !targetArray) return false;
      this.nodes.analyser.getByteFrequencyData(targetArray);
      return true;
    }

    getStatus() {
      return {
        attached: Boolean(this.mediaEl && this.ctx),
        workletLoaded: this.workletLoaded,
        contextState: this.ctx ? this.ctx.state : "uninitialized",
        params: { ...this.params }
      };
    }

    destroy() {
      if (this.mediaEl) {
        this.mediaEl.removeEventListener("ratechange", this.boundRateGuard);
        this.mediaEl.removeEventListener("play", this.boundResume);
      }
      if (this.nodes && this.nodes.lfo) {
        try {
          this.nodes.lfo.stop();
        } catch {
          // Ignore already stopped oscillator.
        }
      }
      this.nodes = null;
      this.mediaEl = null;
    }
  }

  root.FirebloodSlowedEngine = FirebloodSlowedEngine;
})(typeof globalThis !== "undefined" ? globalThis : this);
