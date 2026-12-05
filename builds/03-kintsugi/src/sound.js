// src/sound.js
// All sound made in code with WebAudio, and none before "Enable sound" is pressed.
// Stoneware rings with a few inharmonic partials that die fast; the crack is a dry crackle; the
// pieces clink on wood; time running back is a soft swell; the gold is a slow brush and one
// small bell at the end. Short, bright sounds with silence between them.
export const PARTIALS = [1, 2.32, 4.25, 6.63];      // ratios of a struck stoneware bowl (measured bowls ring near these)

export function createSound() {
  let ctx = null, out = null, noiseBuf = null, on = false;
  let lastBrush = 0, lastClink = 0;

  function init() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain(); out.gain.value = 0.7;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    // a small room: two short echoes from the studio walls
    const d1 = ctx.createDelay(), d2 = ctx.createDelay(), g1 = ctx.createGain(), g2 = ctx.createGain();
    d1.delayTime.value = 0.023; d2.delayTime.value = 0.041; g1.gain.value = 0.18; g2.gain.value = 0.1;
    out.connect(comp); out.connect(d1); out.connect(d2); d1.connect(g1); d2.connect(g2); g1.connect(comp); g2.connect(comp);
    comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function ring(f0, amp, decay, when = 0, partials = PARTIALS) {
    const t = ctx.currentTime + when;
    partials.forEach((r, k) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f0 * r * (1 + (Math.random() - 0.5) * 0.004);
      const a = amp / (1 + k * 0.9);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay / (1 + k * 0.7));
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + decay + 0.05);
    });
  }
  function noise(amp, dur, freq, q = 1, when = 0, type = 'bandpass', attack = 0.002) {
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
    return { f, t };
  }

  const play = {
    strike() {
      noise(0.5, 0.03, 4200, 0.8);                    // the tap itself
      ring(980, 0.22, 0.5);
    },
    crack(e) {
      // a dry crackle: many tiny ticks bunched at the start
      for (let k = 0; k < 26; k++) {
        const w = Math.pow(Math.random(), 1.8) * 0.4;
        noise(0.12 + Math.random() * 0.12, 0.012, 2500 + Math.random() * 4000, 3, w);
      }
    },
    burst() { noise(0.35, 0.18, 900, 0.7, 0, 'lowpass'); noise(0.2, 0.08, 5000, 1); },
    clink(e) {
      const now = ctx.currentTime;
      if (now - lastClink < 0.025) return;
      lastClink = now;
      const amp = Math.min(0.22, e.speed * 0.12);
      if (amp < 0.015) return;
      // small pieces ring higher
      const f = 1500 * Math.pow(0.02 / Math.max(0.003, e.mass), 0.33) * (0.9 + Math.random() * 0.2);
      ring(Math.min(5200, f), amp, 0.16, 0, [1, 2.71, 5.1]);
      noise(amp * 0.6, 0.02, 3500, 1);
    },
    gather() {
      // a soft swell that rises as the pieces come home
      const { f, t } = noise(0.07, 3.6, 600, 2, 0, 'bandpass', 3.0);
      f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(3200, t + 3.3);
    },
    home() { ring(1180, 0.07, 0.35); },
    // a piece lifted off the board, and set home against its neighbours with a small tick
    lift() { noise(0.05, 0.05, 1800, 1); },
    seat() { ring(1400 + Math.random() * 500, 0.09, 0.14, 0, [1, 2.71, 5.1]); noise(0.06, 0.015, 4200, 1.5); },
    // the brush laying lacquer: a short soft stroke, never more than a few a second
    brush() {
      const now = ctx.currentTime;
      if (now - lastBrush < 0.09) return;
      lastBrush = now;
      noise(0.03, 0.16, 2600, 0.9, 0, 'bandpass', 0.03);
    },
    gold() {
      const { f, t } = noise(0.035, 4.6, 1800, 0.6, 0, 'lowpass', 1.2);
      f.frequency.setValueAtTime(1200, t); f.frequency.linearRampToValueAtTime(2400, t + 4);
    },
    mended() { ring(1568, 0.06, 1.8, 0, [1, 2.0, 3.01, 4.2]); ring(2093, 0.035, 1.4, 0.12, [1, 2.0, 3.01]); },
    retire() { noise(0.05, 0.4, 700, 1, 0, 'lowpass'); },
  };

  return {
    get on() { return on; },
    toggle() {
      if (!ctx) init();
      on = !on;
      if (on) ctx.resume(); else ctx.suspend();
      return on;
    },
    event(e) { if (on && play[e.type]) play[e.type](e); },
  };
}
