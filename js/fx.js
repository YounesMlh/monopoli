/* Monopoly — lightweight visual & audio effects (ambient city-lights canvas + WebAudio synth)
   No external assets, no network, safe when audio is unavailable. */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Ambient bokeh / warm table-lamp dust (kept as initStarfield API)    */
  /* ------------------------------------------------------------------ */

  function initStarfield(canvas) {
    if (!canvas || !canvas.getContext) return { destroy: function () {} };
    const ctx = canvas.getContext('2d');
    const reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, dpr = 1, motes = [], raf = 0, last = 0, running = true;

    function resize() {
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      W = root.innerWidth || 360;
      H = root.innerHeight || 640;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    }

    function seed() {
      const count = Math.max(26, Math.min(80, Math.round((W * H) / 17000)));
      motes = [];
      for (let i = 0; i < count; i++) {
        const warm = Math.random();
        motes.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: Math.random() * 2.6 + 0.9,
          a: Math.random() * 0.14 + 0.05,
          phase: Math.random() * Math.PI * 2,
          speed: Math.random() * 0.5 + 0.25,
          rise: Math.random() * 5 + 3,
          sway: Math.random() * 12 + 6,
          hue: warm < 0.6 ? '233,194,90' : (warm < 0.85 ? '255,236,196' : '150,214,178')
        });
      }
    }

    function draw(t) {
      ctx.clearRect(0, 0, W, H);
      const dt = Math.min(48, Math.max(0, t - (last || t)));
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        if (dt > 0) {
          m.y -= m.rise * dt * 0.001;
          if (m.y < -12) { m.y = H + 12; m.x = Math.random() * W; }
        }
        const pulse = 0.7 + 0.3 * Math.sin(m.phase + t * 0.0007 * m.speed);
        const x = m.x + Math.sin(m.phase + t * 0.00035 * m.speed) * m.sway;
        const g = ctx.createRadialGradient(x, m.y, 0, x, m.y, m.r * 3.2);
        g.addColorStop(0, 'rgba(' + m.hue + ',' + (m.a * pulse).toFixed(3) + ')');
        g.addColorStop(0.45, 'rgba(' + m.hue + ',' + (m.a * pulse * 0.35).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(' + m.hue + ',0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, m.y, m.r * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      last = t;
    }

    function loop(t) {
      if (!running) return;
      draw(t);
      raf = root.requestAnimationFrame(loop);
    }

    function onResize() {
      resize();
      draw(0);
    }
    function onVisibility() {
      if (document.hidden) {
        running = false;
        root.cancelAnimationFrame(raf);
      } else if (!reduce) {
        running = true;
        last = 0;
        raf = root.requestAnimationFrame(loop);
      }
    }

    resize();
    if (reduce) {
      draw(0);
    } else {
      raf = root.requestAnimationFrame(loop);
    }
    root.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return {
      destroy: function () {
        running = false;
        root.cancelAnimationFrame(raf);
        root.removeEventListener('resize', onResize);
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Synthesised sound effects                                           */
  /* ------------------------------------------------------------------ */

  const Sound = {
    ctx: null,
    master: null,
    enabled: true,
    volume: 0.5,

    init: function () {
      if (this.ctx) return true;
      try {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.enabled ? this.volume : 0;
        this.master.connect(this.ctx.destination);
      } catch (e) {
        this.ctx = null;
        return false;
      }
      return true;
    },

    unlock: function () {
      if (!this.init()) return;
      if (this.ctx.state === 'suspended') {
        try { this.ctx.resume(); } catch (e) { /* ignore */ }
      }
    },

    setEnabled: function (on) {
      this.enabled = !!on;
      if (this.master && this.ctx) {
        try {
          this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.02);
        } catch (e) { /* ignore */ }
      }
    },

    tone: function (freq, dur, opts) {
      if (!this.enabled || !this.ctx) return;
      opts = opts || {};
      try {
        const t0 = this.ctx.currentTime + (opts.delay || 0);
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = opts.type || 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), t0 + dur);
        const peak = opts.gain == null ? 0.12 : opts.gain;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + (opts.attack || 0.008));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      } catch (e) { /* ignore */ }
    },

    noise: function (dur, opts) {
      if (!this.enabled || !this.ctx) return;
      opts = opts || {};
      try {
        const t0 = this.ctx.currentTime + (opts.delay || 0);
        const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
        const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = opts.freq || 1600;
        filter.Q.value = opts.q || 0.9;
        const g = this.ctx.createGain();
        g.gain.value = opts.gain == null ? 0.12 : opts.gain;
        src.connect(filter);
        filter.connect(g);
        g.connect(this.master);
        src.start(t0);
      } catch (e) { /* ignore */ }
    },

    play: function (name) {
      if (!this.enabled) return;
      if (!this.ctx) this.init();
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { /* ignore */ } }
      switch (name) {
        case 'click':
          this.tone(560, 0.05, { type: 'triangle', gain: 0.06, to: 470 });
          break;
        case 'dice':
          for (let i = 0; i < 6; i++) {
            this.noise(0.045, { freq: 1300 + Math.random() * 1500, gain: 0.1, delay: i * 0.085 });
          }
          this.tone(190, 0.08, { type: 'triangle', gain: 0.07, delay: 0.56, to: 150 });
          break;
        case 'step':
          this.tone(300 + Math.random() * 70, 0.055, { type: 'triangle', gain: 0.055, to: 250 });
          break;
        case 'buy':
          this.tone(523.25, 0.12, { type: 'triangle', gain: 0.12 });
          this.tone(659.25, 0.12, { type: 'triangle', gain: 0.12, delay: 0.09 });
          this.tone(783.99, 0.2, { type: 'triangle', gain: 0.13, delay: 0.18 });
          break;
        case 'cash':
          this.tone(880, 0.09, { type: 'triangle', gain: 0.1 });
          this.tone(1174.66, 0.16, { type: 'triangle', gain: 0.1, delay: 0.07 });
          break;
        case 'pay':
          this.tone(392, 0.12, { type: 'triangle', gain: 0.1, to: 293.66 });
          this.tone(261.63, 0.2, { type: 'triangle', gain: 0.1, delay: 0.11, to: 196 });
          break;
        case 'card':
          this.tone(587.33, 0.1, { type: 'sine', gain: 0.11 });
          this.tone(880, 0.18, { type: 'sine', gain: 0.11, delay: 0.09 });
          break;
        case 'jail':
          this.tone(220, 0.22, { type: 'sawtooth', gain: 0.07, to: 130 });
          this.tone(164.81, 0.3, { type: 'sawtooth', gain: 0.07, delay: 0.18, to: 98 });
          break;
        case 'build':
          this.tone(329.63, 0.08, { type: 'square', gain: 0.05 });
          this.tone(440, 0.12, { type: 'square', gain: 0.055, delay: 0.07 });
          break;
        case 'trade':
          this.tone(493.88, 0.1, { type: 'triangle', gain: 0.1 });
          this.tone(622.25, 0.16, { type: 'triangle', gain: 0.1, delay: 0.09 });
          break;
        case 'turn':
          this.tone(392, 0.1, { type: 'sine', gain: 0.09 });
          this.tone(523.25, 0.16, { type: 'sine', gain: 0.1, delay: 0.09 });
          break;
        case 'error':
          this.tone(196, 0.14, { type: 'sawtooth', gain: 0.07, to: 155 });
          break;
        case 'win': {
          const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
          for (let i = 0; i < notes.length; i++) {
            this.tone(notes[i], i === notes.length - 1 ? 0.6 : 0.2, { type: 'triangle', gain: 0.12, delay: i * 0.12 });
            this.tone(notes[i] / 2, i === notes.length - 1 ? 0.6 : 0.2, { type: 'sine', gain: 0.07, delay: i * 0.12 });
          }
          break;
        }
        default:
          break;
      }
    }
  };

  root.MonopolyFX = { initStarfield: initStarfield, Sound: Sound };
})(typeof window !== 'undefined' ? window : globalThis);
