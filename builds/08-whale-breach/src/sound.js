// src/sound.js
// Sound made in code and tied to the shot (nothing before "Enable sound", nothing while paused):
// a far blow, the rush of water as the whale comes out, the crash of the landing, the patter of
// spray falling back, and a quiet wash of small waves that swells and fades. No low drone.
export function createSound() {
  let ctx = null, out = null, on = false, noise = null, wash = null;
  function init() {
    ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    out = ctx.createGain(); out.gain.value = 0.85;
    out.connect(comp).connect(ctx.destination);
    // two seconds of white noise to cut every sound from
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // the wash: band-passed noise, high enough not to sound like traffic, swelling slowly
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.5;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    wash = ctx.createGain(); wash.gain.value = 0;
    src.connect(bp).connect(hp).connect(wash).connect(out); src.start();
  }
  // a burst of filtered noise with a shaped envelope
  function burst(t, { dur, f0, f1 = f0, q = 0.8, gain, type = 'bandpass', attack = 0.01 }) {
    const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  const play = {
    blow() { const t = ctx.currentTime; burst(t, { dur: 0.9, f0: 900, f1: 500, q: 0.6, gain: 0.05, attack: 0.08 }); },
    rise() { const t = ctx.currentTime; burst(t, { dur: 0.5, f0: 400, f1: 1200, q: 0.7, gain: 0.05, attack: 0.25 }); },
    breach() {
      const t = ctx.currentTime;
      // water tearing off the body: a rising rush, then pouring
      burst(t, { dur: 1.6, f0: 700, f1: 2600, q: 0.5, gain: 0.22, attack: 0.05 });
      burst(t + 0.3, { dur: 1.8, f0: 3000, f1: 1800, q: 0.4, gain: 0.08, attack: 0.3 });
    },
    splash() {
      const t = ctx.currentTime;
      // the crash: a short knock, a wide burst, and the wall of water hissing as it falls
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.22);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.3);
      burst(t, { dur: 1.2, f0: 1800, f1: 600, q: 0.35, gain: 0.5, attack: 0.008 });
      burst(t + 0.1, { dur: 2.8, f0: 4200, f1: 2400, q: 0.3, gain: 0.16, attack: 0.25, type: 'highpass' });
    },
    rain() {
      // spray falling back: many tiny ticks over two seconds, thinning out
      const t0 = ctx.currentTime;
      for (let i = 0; i < 70; i++) {
        const t = t0 + Math.pow(Math.random(), 1.6) * 2.4;
        burst(t, { dur: 0.03 + Math.random() * 0.04, f0: 2500 + Math.random() * 4000, q: 2, gain: 0.02 + Math.random() * 0.03, attack: 0.002 });
      }
    },
  };
  return {
    toggle() { if (!ctx) init(); on = !on; if (on) ctx.resume(); else ctx.suspend(); return on; },
    get on() { return on; },
    event(id) { if (on && play[id]) play[id](); },
    // the wash follows the swell under the camera; paused film, no sound
    wash(level, playing) { if (!on || !wash) return; wash.gain.setTargetAtTime(playing ? 0.012 + 0.02 * level : 0, ctx.currentTime, 0.3); },
  };
}
