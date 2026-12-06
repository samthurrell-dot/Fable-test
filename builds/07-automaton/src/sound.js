// src/sound.js
// Small wooden sounds tied to what the mechanism does, silent at rest:
//   ratchet  – the pawl dropping into a tooth (a dry brass tick)
//   drop     – the whale's follower falling off the snail's step (a soft wooden knock)
//   creak    – once a turn, a faint creak of the crankshaft in its bushes
//   tap      – a part named by a click
// Nothing plays until "Enable sound" is pressed.
export function createSound() {
  let ac = null, on = false, out = null, lastTick = 0;
  function start() {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createGain(); out.gain.value = 0.7; out.connect(ac.destination);
  }
  // a short burst of filtered noise
  function burst({ freq = 2000, q = 4, dur = 0.03, gain = 0.3, type = 'bandpass', delay = 0 }) {
    if (!on) return;
    const t = ac.currentTime + delay, n = Math.ceil(ac.sampleRate * dur);
    const b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    const s = ac.createBufferSource(); s.buffer = b;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(out); s.start(t);
  }
  // a damped resonance: wood or brass ringing briefly
  function ring(freq, dur, gain, delay = 0) {
    if (!on) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(); o.frequency.value = freq; o.type = 'sine';
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
  }
  return {
    toggle() { if (!ac) start(); on = !on; if (on && ac.state === 'suspended') ac.resume(); return on; },
    ratchet() {
      if (!on) return; const now = ac.currentTime; if (now - lastTick < 0.03) return; lastTick = now;
      burst({ freq: 4200 + Math.random() * 600, q: 6, dur: 0.018, gain: 0.25 }); ring(3100 + Math.random() * 200, 0.05, 0.03);
    },
    drop() { burst({ freq: 420, q: 2, dur: 0.06, gain: 0.5, type: 'lowpass' }); ring(190, 0.12, 0.06); burst({ freq: 900, q: 3, dur: 0.03, gain: 0.15, delay: 0.07 }); },
    creak() { if (!on) return; const t = ac.currentTime, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(70 + Math.random() * 20, t); o.frequency.linearRampToValueAtTime(95, t + 0.18);
      f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 8; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.05); g.gain.linearRampToValueAtTime(0, t + 0.2);
      o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 0.22); },
    tap() { burst({ freq: 1500, q: 3, dur: 0.02, gain: 0.15 }); },
  };
}
