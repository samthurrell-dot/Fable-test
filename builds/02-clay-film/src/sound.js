// src/sound.js
// Clay noises made in code (WebAudio), one for each thing the hand does in the script, and
// silence between them. Nothing plays before the "Enable sound" button is pressed.
export function createSound() {
  let ctx = null, out = null, noise = null, verb = null;
  const api = { on: false };

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3;
    out = ctx.createGain(); out.gain.value = 0; out.connect(comp); comp.connect(ctx.destination);
    // a small room: the desk, a wall, a lamp
    const len = Math.floor(ctx.sampleRate * 0.5), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4); }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.12;
    verb = ctx.createGain(); verb.connect(conv); conv.connect(wet); wet.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    // brown-ish noise: softer than white, closer to the sound of something squashed
    let last = 0; for (let i = 0; i < nd.length; i++) { last = last * 0.96 + (Math.random() * 2 - 1) * 0.3; nd[i] = last; }
  }
  // a filtered noise with its filter swept: the body of every clay sound
  function sweep(f0, f1, q, dur, gain, { at = 0, type = 'bandpass', send = 0.2, attack = 0.01 } = {}) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t); flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(out);
    if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(verb); }
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }
  function thump(f, dur, gain, at = 0) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }

  api.start = () => { if (!ctx) build(); ctx.resume(); out.gain.setTargetAtTime(0.8, ctx.currentTime, 0.05); api.on = true; };
  api.stop = () => { if (ctx) out.gain.setTargetAtTime(0, ctx.currentTime, 0.05); api.on = false; };

  api.cue = (name) => {
    if (!api.on) return;
    switch (name) {
      case 'squash': sweep(900, 260, 1.4, 0.22, 0.5); thump(110, 0.12, 0.12); break;          // palm on a lump
      case 'roll': for (let i = 0; i < 3; i++) sweep(500, 380, 0.9, 0.16, 0.18, { at: i * 0.11 }); break;
      case 'pinch': sweep(1800, 3200, 6, 0.07, 0.12, { send: 0.1 }); sweep(700, 400, 2, 0.08, 0.15); break;
      case 'press': sweep(700, 300, 1.2, 0.12, 0.28); break;
      case 'pull': sweep(400, 1200, 3, 0.3, 0.22, { attack: 0.12 }); sweep(1500, 600, 2, 0.06, 0.25, { at: 0.3 }); break;   // stretch, then it parts
      case 'creak': sweep(300, 420, 8, 0.25, 0.1, { attack: 0.08 }); break;
      case 'pour': for (let i = 0; i < 7; i++) sweep(1200 + Math.random() * 900, 800, 5, 0.09, 0.07, { at: i * 0.07 + Math.random() * 0.03, send: 0.3 }); break;
      case 'dive': sweep(700, 140, 3, 0.35, 0.3, { send: 0.35 }); thump(90, 0.25, 0.1, 0.12); break;
      case 'rise': sweep(220, 500, 2, 0.4, 0.15, { attack: 0.2 }); break;
      case 'puff': sweep(2500, 500, 0.7, 0.6, 0.22, { type: 'lowpass', attack: 0.03, send: 0.3 }); break;   // a puff of cotton wool
      case 'land': thump(95, 0.2, 0.25); sweep(800, 220, 1.3, 0.25, 0.45, { at: 0.02 }); break;
      default: break;
    }
  };
  return api;
}
