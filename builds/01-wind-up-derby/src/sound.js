// src/sound.js
// Every sound is made here in code (WebAudio). Nothing plays until start() is called from a click.
// Short, bright sounds tied to events, and silence between them:
//   ratchet   a dry click per tooth while winding, higher and harder as the spring tightens
//   slip      the spring letting go: a fast falling whirr and a rattle
//   gears     each running toy chatters, quicker with speed; the toy nearest the lens is loudest
//   tin       a knock with a few inharmonic partials when tin hits something
//   sugar     a crunch while wheels are in the sugar
//   bell      the countdown on a kitchen timer bell; a shutter and three music-box notes at the line
//   garden    now and then a small bird outside the window

export function createSound() {
  let ctx = null, out = null, noise = null, verb = null;
  const api = { on: false };
  const gearAcc = [0, 0, 0, 0];
  let birdAt = 4;

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3;
    out = ctx.createGain(); out.gain.value = 0;
    out.connect(comp); comp.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 0.9), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.16;
    verb = ctx.createGain(); verb.connect(conv); conv.connect(wet); wet.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }
  function burst(freq, q, dur, gain, { type = 'bandpass', at = 0, send = 0.3 } = {}) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(out); if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(verb); }
    src.start(t, Math.random() * 0.8, dur + 0.05);
  }
  function tone(freq, dur, gain, { type = 'sine', at = 0, partials = [1], decay = null, send = 0.4, glide = 0 } = {}) {
    const t = ctx.currentTime + at;
    partials.forEach((p, i) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq * p, t);
      if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * p * glide), t + dur);
      const g = ctx.createGain();
      const gg = gain / (1 + i * 0.8);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gg, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (decay ? decay[i] || dur : dur));
      o.connect(g); g.connect(out); if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(verb); }
      o.start(t); o.stop(t + dur + 0.1);
    });
  }

  api.start = () => {
    if (!ctx) build();
    ctx.resume();
    out.gain.setTargetAtTime(0.75, ctx.currentTime, 0.05);
    api.on = true;
  };
  api.stop = () => { if (ctx) out.gain.setTargetAtTime(0, ctx.currentTime, 0.05); api.on = false; };

  // near: 0..1 how close the toy is to the lens (louder when near)
  api.event = (e, near = 1) => {
    if (!api.on) return;
    const v = 0.25 + 0.75 * near;
    switch (e.type) {
      case 'click': {
        const k = Math.min(e.tension, 1.15);
        burst(3200 + k * 2200, 6, 0.018, 0.2 * v * (0.6 + 0.5 * k), { send: 0.1 });
        tone(1900 + k * 900, 0.03, 0.05 * v, { type: 'square', send: 0.05 });
        break;
      }
      case 'slip':
        tone(900, 0.6, 0.09 * v, { type: 'sawtooth', glide: 0.12, send: 0.3 });
        for (let i = 0; i < 9; i++) burst(2500 + Math.random() * 3000, 8, 0.03, 0.12 * v, { at: i * 0.045 * (1 + i * 0.1), send: 0.1 });
        break;
      case 'bump': {
        const s = Math.min(e.strength, 1);
        const f = 640 + Math.random() * 300;
        tone(f, 0.25, 0.1 * s * v, { partials: [1, 2.32, 3.86, 5.1], decay: [0.22, 0.12, 0.08, 0.05], type: 'sine', send: 0.35 });
        burst(1800, 2, 0.04, 0.12 * s * v);
        break;
      }
      case 'hop': burst(2600, 4, 0.025, 0.05 * v, { send: 0.05 }); tone(1400, 0.05, 0.02 * v, { partials: [1, 2.7], send: 0.1 }); break;
      case 'hand': burst(500, 0.8, 0.12, 0.12 * v, { type: 'lowpass' }); tone(520, 0.2, 0.05 * v, { partials: [1, 2.4, 3.9] }); break;
      // the board lands on the table: a dull wooden clack
      case 'seesaw': {
        const s = e.strength;
        burst(900, 1.2, 0.05, 0.3 * s * v, { type: 'lowpass', send: 0.25 });
        tone(210 + Math.random() * 30, 0.12, 0.12 * s * v, { partials: [1, 2.6, 4.1], decay: [0.1, 0.05, 0.03], send: 0.25 });
        break;
      }
      // a fingertip flicks a stuck toy free
      case 'flick': burst(2200, 3, 0.02, 0.1 * v, { send: 0.05 }); break;
      // a perfect wind: the ratchet's pawl rings, two bright notes a fifth apart
      case 'perfect': tone(1760, 0.35, 0.05 * v, { partials: [1, 2.76], decay: [0.35, 0.12], send: 0.3 }); tone(2637, 0.45, 0.04 * v, { at: 0.07, partials: [1, 2.76], decay: [0.45, 0.15], send: 0.3 }); break;
      case 'rundown': tone(300, 0.15, 0.025 * v, { partials: [1, 3.1], send: 0.1 }); break;
      case 'count': tone(e.last ? 1568 : 1175, e.last ? 1.4 : 0.7, e.last ? 0.16 : 0.11, { partials: [1, 2.76, 5.4], decay: [e.last ? 1.4 : 0.7, 0.3, 0.12], send: 0.6 }); break;
      case 'lap': tone(1318, 0.6, 0.06 * v, { partials: [1, 2.76], decay: [0.6, 0.2] }); break;
      case 'shutter':
        burst(5000, 1, 0.035, 0.25, { type: 'highpass', send: 0.05 });
        burst(2200, 3, 0.05, 0.18, { at: 0.06, send: 0.05 });
        break;
      case 'fanfare': {
        const notes = [79, 83, 86, 91];
        notes.forEach((n, i) => tone(440 * Math.pow(2, (n - 69) / 12), 1.6, 0.11, { at: i * 0.17, partials: [1, 2, 3.01], decay: [1.6, 0.6, 0.3], send: 0.6 }));
        break;
      }
      case 'place': {
        const notes = e.place === 1 ? [86, 91] : [79, 74];
        notes.forEach((n, i) => tone(440 * Math.pow(2, (n - 69) / 12), 1.2, 0.09, { at: 0.5 + i * 0.22, partials: [1, 2, 3.01], decay: [1.2, 0.5, 0.25], send: 0.6 }));
        break;
      }
      default: break;
    }
  };

  // continuous: gear chatter per running toy, sugar crunch; called each frame
  api.update = (dt, racers, nearOf) => {
    if (!api.on) return;
    racers.forEach((r, i) => {
      if (!r.running) return;
      const near = nearOf(r);
      const rate = 14 + Math.abs(r.speed || 0) * 90;
      gearAcc[i] += dt * rate;
      if (gearAcc[i] >= 1) {
        gearAcc[i] = 0;
        const v = 0.04 + 0.9 * near * near;
        burst(4200 + i * 500, 9, 0.012, 0.07 * v, { send: 0.03 });
        if (r.onSugar && Math.random() < 0.8) burst(6000 + Math.random() * 3000, 1.5, 0.02, 0.1 * v, { type: 'highpass', send: 0.02 });
      }
    });
    // a small bird outside now and then
    birdAt -= dt;
    if (birdAt <= 0) {
      birdAt = 6 + Math.random() * 10;
      const base = 3200 + Math.random() * 1500, n = 2 + Math.floor(Math.random() * 4);
      for (let k = 0; k < n; k++) tone(base * (1 + (Math.random() - 0.5) * 0.15), 0.07, 0.012, { at: k * (0.09 + Math.random() * 0.05), glide: 1.25, send: 0.7 });
    }
  };
  return api;
}
