// src/sound.js
// Every sound made in code with WebAudio, and silent until "Enable sound". Short sounds tied to
// events (the monitor's thunk, a card, the flight, keys, drums, the game); nothing plays at rest.
export function createSound() {
  let ctx = null, master = null, on = false, noiseBuf = null;
  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.7;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const env = (g, t, a, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); };
  function noise(t, dur, { type = 'bandpass', f = 1000, q = 1, peak = 0.3, a = 0.002, out = master, f2 = null } = {}) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain(); env(g, t, a, peak, dur);
    s.connect(fl).connect(g).connect(out); s.start(t); s.stop(t + a + dur + 0.05);
  }
  function tone(t, f, dur, { type = 'sine', peak = 0.2, a = 0.004, f2 = null, out = master, detune = 0 } = {}) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain(); env(g, t, a, peak, dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + a + dur + 0.05);
  }
  const SOUNDS = {
    whoosh: (t) => noise(t, 0.7, { f: 300, f2: 2400, q: 0.8, peak: 0.12, a: 0.25 }),
    card: (t) => { noise(t, 0.08, { f: 3000, q: 0.7, peak: 0.08 }); tone(t, 880, 0.12, { peak: 0.04, type: 'triangle' }); },
    monitor: (t) => { tone(t, 55, 0.25, { peak: 0.25, f2: 40 }); noise(t, 0.25, { f: 4000, q: 0.5, peak: 0.06 }); tone(t + 0.05, 15600, 1.4, { peak: 0.012, a: 0.05 }); },
    key: (t) => noise(t, 0.03, { f: 2500 + Math.random() * 1500, q: 2, peak: 0.07 }),
    click: (t) => { noise(t, 0.025, { f: 1800, q: 3, peak: 0.08 }); },
    boot: (t) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(t + i * 0.07, f, 0.9 - i * 0.1, { type: 'triangle', peak: 0.06 })); },
    open: (t) => tone(t, 620, 0.08, { type: 'sine', peak: 0.05, f2: 900 }),
    close: (t) => tone(t, 700, 0.08, { type: 'sine', peak: 0.05, f2: 420 }),
    // the drum pad
    kick: (t) => { tone(t, 150, 0.35, { f2: 42, peak: 0.9, a: 0.002 }); noise(t, 0.02, { f: 3000, peak: 0.1 }); },
    snare: (t) => { tone(t, 210, 0.12, { f2: 160, peak: 0.35, type: 'triangle' }); noise(t, 0.2, { f: 2400, q: 0.6, peak: 0.45 }); },
    hat: (t) => noise(t, 0.05, { type: 'highpass', f: 8000, peak: 0.25 }),
    open_hat: (t) => noise(t, 0.35, { type: 'highpass', f: 7000, peak: 0.2 }),
    clap: (t) => { for (let k = 0; k < 3; k++) noise(t + k * 0.012, 0.03, { f: 1500, q: 1.5, peak: 0.35 }); noise(t + 0.036, 0.18, { f: 1300, q: 1.2, peak: 0.25 }); },
    tom_low: (t) => tone(t, 120, 0.4, { f2: 80, peak: 0.6 }),
    tom_high: (t) => tone(t, 190, 0.3, { f2: 130, peak: 0.5 }),
    rim: (t) => { tone(t, 1700, 0.03, { peak: 0.2, type: 'square' }); noise(t, 0.02, { f: 3500, q: 4, peak: 0.2 }); },
    cowbell: (t) => { tone(t, 540, 0.3, { type: 'square', peak: 0.08 }); tone(t, 800, 0.3, { type: 'square', peak: 0.08 }); },
    // game
    blip: (t) => tone(t, 880, 0.06, { type: 'square', peak: 0.05 }),
    eat: (t) => { tone(t, 660, 0.06, { type: 'square', peak: 0.05 }); tone(t + 0.06, 990, 0.08, { type: 'square', peak: 0.05 }); },
    lose: (t) => tone(t, 300, 0.5, { type: 'sawtooth', peak: 0.06, f2: 80 }),
  };
  return {
    get on() { return on; },
    toggle() { init(); on = !on; if (on) ctx.resume(); return on; },
    set(v) { init(); on = v; if (on) ctx.resume(); },
    play(name, when = 0) { if (!on || !ctx || !SOUNDS[name]) return; SOUNDS[name](ctx.currentTime + 0.005 + when); },
    // a plucked synth note for the pad's bass and chord keys
    note(freq, { dur = 0.5, type = 'sawtooth', peak = 0.12, cut = 1800 } = {}) {
      if (!on || !ctx) return;
      const t = ctx.currentTime + 0.005;
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 6;
      fl.frequency.setValueAtTime(cut * 2.5, t); fl.frequency.exponentialRampToValueAtTime(cut * 0.3, t + dur);
      fl.connect(master);
      for (const d of [-7, 7]) tone(t, freq, dur, { type, peak: peak / 2, out: fl, detune: d });
    },
  };
}
