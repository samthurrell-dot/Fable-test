// src/sound.js
// All sound made in code, and none before "Enable sound". Short sounds tied to events, silence
// between: the ring's detent click for each degree, the LCD's piezo chirp when it wakes to
// SET, and a little piezo tune for each secret found.
export function createSound() {
  let ctx = null, master = null, on = false, noise = null;
  function init() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    const n = ctx.sampleRate * 0.25, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    noise = b;
  }
  // the detent: a tiny metal tick with a soft knock under it
  function click(strength = 1) {
    if (!on) return;
    const t = ctx.currentTime, s = Math.min(1, 0.35 + strength * 0.65);
    const src = ctx.createBufferSource(); src.buffer = noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200 + Math.random() * 500; bp.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * s, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
    src.connect(bp).connect(g).connect(master); src.start(t, Math.random() * 0.2); src.stop(t + 0.03);
    const os = ctx.createOscillator(); os.frequency.setValueAtTime(190, t); os.frequency.exponentialRampToValueAtTime(90, t + 0.03);
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.08 * s, t + 0.002); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    os.connect(g2).connect(master); os.start(t); os.stop(t + 0.05);
  }
  // a piezo note: a square wave through a small speaker (a band-pass round 3 kHz)
  function piezo(freq, at, dur, vol = 0.07) {
    const os = ctx.createOscillator(); os.type = 'square'; os.frequency.value = freq;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2800; bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.004);
    g.gain.setValueAtTime(vol, at + dur - 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    os.connect(bp).connect(g).connect(master); os.start(at); os.stop(at + dur + 0.02);
  }
  function chirp() { if (!on) return; piezo(2093, ctx.currentTime + 0.01, 0.045, 0.05); }
  function tune(kind = 'secret') {
    if (!on) return;
    const t = ctx.currentTime + 0.02;
    const notes = kind === 'all' ? [1568, 2093, 2637, 3136, 2637, 3136] : kind === 'snap' ? [3136, 2637, 2093, 1568, 1047] : [1568, 2093, 2637];
    notes.forEach((f, i) => piezo(f, t + i * 0.085, 0.07));
  }
  return {
    get on() { return on; },
    toggle() {
      if (!ctx) init();
      on = !on;
      if (on) { ctx.resume(); piezo(2637, ctx.currentTime + 0.02, 0.05, 0.05); }
      return on;
    },
    click, chirp, tune,
  };
}
