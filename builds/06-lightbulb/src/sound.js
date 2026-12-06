// src/sound.js
// Sound made in code, tied to events and silent at rest (the recipe Sam approved on the pop-up
// book): the switch's snap, a soft detent on the dimmer, and the tick of glass as the bulb cools.
// Nothing plays before "Enable sound".
export function createSound() {
  let ctx = null, out = null, on = false;
  function init() {
    ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4;
    out = ctx.createGain(); out.gain.value = 0.9;
    out.connect(comp).connect(ctx.destination);
  }
  // a short burst of filtered noise
  function burst(t, dur, freq, q, gain) {
    const n = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.18));
    const s = ctx.createBufferSource(); s.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    s.connect(f).connect(g).connect(out); s.start(t);
  }
  // a small ringing partial (glass, a spring)
  function ping(t, freq, decay, gain) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.002); g.gain.exponentialRampToValueAtTime(1e-4, t + decay);
    o.connect(g).connect(out); o.start(t); o.stop(t + decay + 0.05);
  }
  return {
    toggle() {
      if (!ctx) init();
      on = !on;
      if (on) ctx.resume(); else ctx.suspend();
      return on;
    },
    click(down) {
      if (!on) return;
      const t = ctx.currentTime + 0.005;
      // the toggle: a hard snap, the spring behind it, a dull knock from the plate
      burst(t, 0.03, down ? 3400 : 2900, 2.5, 0.22);
      burst(t + 0.004, 0.06, 900, 1.2, 0.12);
      ping(t + 0.003, down ? 2350 : 2100, 0.07, 0.03);
    },
    detent(v) {
      if (!on) return;
      const t = ctx.currentTime + 0.002;
      burst(t, 0.012, 2600 + v * 1200, 4, 0.05);
    },
    tick() {
      if (!on) return;
      // cooling glass: two or three tiny ticks spread over a second
      const t = ctx.currentTime;
      for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
        const at = t + 0.15 + Math.random() * 0.9;
        burst(at, 0.006, 5200 + Math.random() * 2000, 6, 0.06);
        ping(at, 4200 + Math.random() * 1800, 0.05, 0.008);
      }
    },
  };
}
