// src/main.js
// The studio page: load the baked light (or bake it here if the images are missing), drift the
// camera, turn the monitor on a moment after load, open a card for each piece of work on the
// shelves, and fly into the monitor to use the little computer.
//   ?t=<seconds>   freeze time (stills)
//   ?view=room|desk|shelf|window|os   a camera or a state
//   ?bake=<passes> bake the light here and keep the result in window.__bake (for tools)
import { buildRoom, MONITOR, WORKS, LAMP, ROOM } from './room.js';
import { buildGeometry, pickRay } from './geometry.js';
import { createRenderer } from './render.js';
import { bakeLight, bakeLightCPU, imageToDataURL, LIGHT } from './bake.js';
import { perspective, lookAt, multiply, invert } from '../engine/mat4.js';
import { createOS } from './os/os.js';
import { createSound } from './sound.js';

const q = new URLSearchParams(location.search);
const FIXED_T = q.has('t') ? parseFloat(q.get('t')) : null;
const VIEW = q.get('view') || 'room';
const BAKE = q.has('bake') ? parseInt(q.get('bake'), 10) || 64 : 0;
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600;

const canvas = document.getElementById('c');
const loadEl = document.getElementById('load');
const room = buildRoom();
const geo = buildGeometry(room, 2048);
const R = createRenderer(canvas, geo);
canvas.addEventListener('webglcontextlost', () => { console.error('context lost at', performance.now().toFixed(0)); });
const sound = createSound();
const os = createOS({ sound, onLeave: () => flyOut() });
window.__geo = { charts: geo.charts, used: geo.atlasUsedRows, vrows: geo.vertexRows, prims: geo.prims.length, tris: geo.idx.length / 3 };

// ---- light: baked images, or bake now
async function loadImage(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('missing ' + url);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
let ready = false;
async function prepareLight() {
  if (q.has('flat')) { const g = new ImageData(1, 1); g.data.set([90, 90, 90, 255]); R.upload('base', g); R.upload('mon', g); return; }
  if (BAKE) {
    loadEl.textContent = 'Baking the light…';
    const res = await (q.has('gpu') ? bakeLight : bakeLightCPU)(R.gl, geo, R.vao, { passes: BAKE, samples: BAKE, onProgress: (f) => { loadEl.textContent = `Baking the light… ${Math.round(f * 100)} %`; } });
    R.upload('base', res.base); R.upload('mon', res.mon);
    window.__bake = { ms: res.ms, passes: res.passes, base: () => imageToDataURL(res.base), mon: () => imageToDataURL(res.mon) };
    return;
  }
  try {
    const [b, m] = await Promise.all([loadImage('bake/base.png'), loadImage('bake/mon.png')]);
    R.upload('base', b); R.upload('mon', m);
  } catch (e) {
    // no baked images: bake a quick version here so the page still works
    loadEl.textContent = 'Lighting the room…';
    const res = await bakeLightCPU(R.gl, geo, R.vao, { samples: PHONE ? 4 : 8, bounces: 2 });
    R.upload('base', res.base); R.upload('mon', res.mon);
  }
}
// a print of one build on the wall
(async () => {
  try { R.upload('print', await createImageBitmap(await (await fetch('../13-tree-seasons/share/og.jpg')).blob()), true); } catch (e) { /* the frame stays dark */ }
})();

// ---- the monitor's and the laptop's pictures
const monCanvas = document.createElement('canvas');
monCanvas.width = 1024; monCanvas.height = Math.round(1024 * MONITOR.h / MONITOR.w * 1.06);
const lapCanvas = document.createElement('canvas');
lapCanvas.width = 512; lapCanvas.height = 320;
function drawLaptop(t) {
  // a session in a sound editor: tracks with waveforms, a play head creeping along
  const g = lapCanvas.getContext('2d'), W = lapCanvas.width, H = lapCanvas.height;
  g.fillStyle = '#16181d'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#20232a'; g.fillRect(0, 0, W, 26);
  for (let k = 0; k < 3; k++) { g.fillStyle = ['#e0645a', '#e9b44c', '#5fbf77'][k]; g.beginPath(); g.arc(14 + k * 16, 13, 5, 0, 7); g.fill(); }
  const cols = ['#5aa6e0', '#e9b44c', '#9b7be0', '#5fbf77', '#e0645a'];
  for (let k = 0; k < 5; k++) {
    const y = 40 + k * 54;
    g.fillStyle = '#1d2027'; g.fillRect(70, y, W - 80, 46);
    g.fillStyle = '#2a2e37'; g.fillRect(8, y, 56, 46);
    g.strokeStyle = cols[k]; g.lineWidth = 1.2; g.beginPath();
    for (let x = 0; x < W - 84; x += 2) {
      const a = Math.abs(Math.sin(x * 0.05 + k * 2) * Math.sin(x * 0.013 + k)) * (0.4 + 0.6 * Math.abs(Math.sin(x * 0.002 + k * 7)));
      g.moveTo(72 + x, y + 23 - a * 20); g.lineTo(72 + x, y + 23 + a * 20);
    }
    g.stroke();
  }
  const ph = 72 + ((t * 18) % (W - 84));
  g.fillStyle = '#ffffff'; g.fillRect(ph, 32, 1.5, H - 40);
}

// ---- the camera
const VIEWS = {
  room: { eye: [0.55, 1.42, 1.95], at: [-0.32, 1.05, -1.6], fov: 52 },
  desk: { eye: [0.42, 1.38, -0.42], at: [-0.4, 1.0, -1.85], fov: 48 },
  shelf: { eye: [-1.2, 1.45, -0.35], at: [-1.85, 1.35, -2.1], fov: 46 },
  window: { eye: [0.4, 1.4, 0.6], at: [1.5, 1.45, -2.3], fov: 52 },
};
const cam = { view: VIEWS[VIEW] ? VIEW : 'room', px: 0, py: 0, ppx: 0, ppy: 0, fly: 0, flyTarget: 0, eye: [0, 0, 0], at: [0, 0, 0], fov: 50 };
const mix = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const ease = (t) => t * t * (3 - 2 * t);
function insidePose(aspect) {
  // straight in front of the screen, close enough that the picture covers the window
  const fov = 40, th = Math.tan((fov * Math.PI) / 360);
  const dist = Math.min((MONITOR.h * 0.94 * 0.5) / th, (MONITOR.w * 0.5) / (th * aspect)) * 0.97;
  return { eye: [MONITOR.c[0], MONITOR.c[1], MONITOR.c[2] + dist], at: [MONITOR.c[0], MONITOR.c[1], MONITOR.c[2] - 1], fov };
}
function cameraAt(time, aspect, dt) {
  const v = VIEWS[cam.view];
  // a slow drift, as if the camera were held, and a little parallax from the pointer
  const e = 1 - Math.exp(-dt * 2.2);
  cam.ppx += (cam.px - cam.ppx) * e; cam.ppy += (cam.py - cam.ppy) * e;
  const dx = Math.sin(time * 0.11) * 0.06 + cam.ppx * 0.14, dy = Math.sin(time * 0.083 + 1) * 0.025 - cam.ppy * 0.06;
  let eye = [v.eye[0] + dx, v.eye[1] + dy, v.eye[2] + Math.sin(time * 0.07) * 0.04];
  let at = [v.at[0] + dx * 0.25 + cam.ppx * 0.12, v.at[1] + dy * 0.3 - cam.ppy * 0.08, v.at[2]];
  let fov = v.fov;
  if (aspect < 1) {
    // portrait: step back and widen so the desk and the shelves still fit
    fov = Math.min(80, fov * 1.45);
    eye = mix3(at, eye, 1.12);
  }
  if (cam.fly > 0) {
    const p = insidePose(aspect), f = ease(cam.fly);
    eye = mix3(eye, p.eye, f); at = mix3(at, p.at, f); fov = mix(fov, p.fov, f);
  }
  cam.eye = eye; cam.at = at; cam.fov = fov;
  return { eye, at, fov };
}

// ---- input
let flyT0 = 0;
function flyIn() {
  if (cam.flyTarget === 1) return;
  cam.flyTarget = 1; flyT0 = performance.now() / 1000;
  sound.play('whoosh');
}
function flyOut() {
  cam.flyTarget = 0;
  os.hide();
  canvas.style.visibility = 'visible';
  sound.play('whoosh');
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && cam.flyTarget === 1 && !os.busy()) flyOut(); });
function rayFrom(x, y) {
  const aspect = innerWidth / innerHeight;
  const proj = perspective((cam.fov * Math.PI) / 180, aspect, 0.05, 40), view = lookAt(cam.eye, cam.at, [0, 1, 0]);
  const inv = invert(multiply(proj, view));
  const nx = (x / innerWidth) * 2 - 1, ny = 1 - (y / innerHeight) * 2;
  const un = (v4) => [v4[0] / v4[3], v4[1] / v4[3], v4[2] / v4[3]];
  const mul = (m, p) => [0, 1, 2, 3].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r] * p[3]);
  const a = un(mul(inv, [nx, ny, -1, 1])), b = un(mul(inv, [nx, ny, 1, 1]));
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
  return { ro: a, rd: d.map((v) => v / l) };
}
function hitMonitor(ro, rd) {
  const t = (MONITOR.c[2] + 0.02 - ro[2]) / rd[2];
  if (t <= 0) return false;
  const x = ro[0] + rd[0] * t, y = ro[1] + rd[1] * t;
  return Math.abs(x - MONITOR.c[0]) < MONITOR.w / 2 && Math.abs(y - MONITOR.c[1]) < MONITOR.h / 2 ? t : false;
}
const tip = document.getElementById('tip');
function whatIsAt(x, y) {
  const { ro, rd } = rayFrom(x, y);
  const pk = pickRay(geo.prims, ro, rd), tm = hitMonitor(ro, rd);
  if (tm && (!pk || tm < pk.t)) return { kind: 'monitor' };
  if (pk) return { kind: 'work', work: WORKS.find((w) => w.id === pk.prim.pick) };
  return null;
}
canvas.addEventListener('pointermove', (e) => {
  cam.px = (e.clientX / innerWidth - 0.5) * 2; cam.py = (e.clientY / innerHeight - 0.5) * 2;
  if (e.pointerType !== 'mouse' || cam.flyTarget) return;
  const h = whatIsAt(e.clientX, e.clientY);
  canvas.style.cursor = h ? 'pointer' : 'default';
  if (h) { tip.textContent = h.kind === 'monitor' ? 'Use the computer' : h.work.title; tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 16}px)`; tip.hidden = false; }
  else tip.hidden = true;
});
canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
const card = document.getElementById('card');
function openCard(w) {
  card.querySelector('h2').textContent = w.title;
  card.querySelector('p').textContent = w.text;
  card.querySelector('a').href = w.href;
  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('show'));
  sound.play('card');
}
function closeCard() { card.classList.remove('show'); setTimeout(() => { card.hidden = true; }, 250); }
card.querySelector('.close').addEventListener('click', closeCard);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden) closeCard(); });
canvas.addEventListener('click', (e) => {
  if (cam.flyTarget) return;
  const h = whatIsAt(e.clientX, e.clientY);
  tip.hidden = true;
  if (!h) { closeCard(); return; }
  if (h.kind === 'monitor') { closeCard(); flyIn(); }
  else openCard(h.work);
});
document.getElementById('sound').addEventListener('click', (e) => {
  const on = sound.toggle(); e.currentTarget.textContent = on ? 'Sound on' : 'Enable sound'; e.currentTarget.setAttribute('aria-pressed', on);
  os.setSound(on);
});
os.onSound((on) => { const b = document.getElementById('sound'); b.textContent = on ? 'Sound on' : 'Enable sound'; b.setAttribute('aria-pressed', on); });

// ---- the frame
let SCALE = PHONE ? 0.7 : 1, ema = 1 / 60, goodFor = 0, lastNow = 0;
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
}
addEventListener('resize', resize);
resize();
const T0 = performance.now() / 1000;
const MON_AT = 1.1;          // the monitor comes on this long after the room appears
let shownAt = null, monFlickerSeed = 0;
function monitorState(t) {
  // like an old tube: a click, a bright line opening out, two flickers, then steady
  const s = t - MON_AT;
  if (s < 0) return { on: 0, open: 0, light: 0 };
  const open = Math.min(1, s / 0.22);
  let on = 1;
  if (s < 0.9) {
    const k = Math.floor(s * 30);
    const h = Math.sin(k * 12.9898 + monFlickerSeed) * 43758.5453; const r = h - Math.floor(h);
    on = s < 0.08 ? 0.3 : r < 0.25 ? 0.35 : 1.15;
  }
  return { on, open, light: on * open };
}
let lastLap = -1;
function frame(ms) {
  const real = ms / 1000;
  const now = FIXED_T !== null ? FIXED_T : real - T0;
  const dt = FIXED_T !== null ? 1 / 60 : Math.min(0.1, real - lastNow || 1 / 60);
  lastNow = real;
  if (!ready) { requestAnimationFrame(frame); return; }
  if (shownAt === null) shownAt = now;
  const t = FIXED_T !== null ? FIXED_T : now - shownAt;
  // the flight in and out
  const target = cam.flyTarget;
  if (cam.fly !== target && FIXED_T === null) {
    cam.fly += Math.sign(target - cam.fly) * dt / 1.5;
    cam.fly = Math.max(0, Math.min(1, cam.fly));
    if (cam.fly >= 1 && target === 1) { os.show(); }
  }
  const inOS = cam.fly >= 1 && os.visible();
  if (inOS) { canvas.style.visibility = 'hidden'; requestAnimationFrame(frame); return; }
  const aspect = innerWidth / innerHeight;
  const c = cameraAt(t, aspect, dt);
  const proj = perspective((c.fov * Math.PI) / 180, aspect, 0.03, 40);
  const vp = multiply(proj, lookAt(c.eye, c.at, [0, 1, 0]));
  const ms_ = monitorState(t);
  if (ms_.on > 0 && !os.drawnOnce) { os.drawDesktop(monCanvas); R.upload('monitor', monCanvas, true); }
  if (os.dirty) { os.drawDesktop(monCanvas); R.upload('monitor', monCanvas, true); }
  if (Math.floor(t * 8) !== lastLap) { lastLap = Math.floor(t * 8); drawLaptop(t); R.upload('laptop', lapCanvas, true); }
  if (t >= MON_AT && t < MON_AT + 0.05 && !monFlickerSeed) { monFlickerSeed = 1.7; sound.play('monitor'); }
  const fade = Math.min(1, t / 0.6) * (1 - 0.0 * cam.fly);
  const t0 = performance.now();
  R.draw({
    vp, eye: c.eye, time: t, scale: FIXED_T !== null ? 1 : SCALE, exposure: 1.25, sky: 1.0,
    mon: ms_.light, monTint: [1, 1, 1], monOn: ms_.on, monOpen: ms_.open, monBright: 1.0,
    lamp: 1.0, fade, px: canvas.height * 0.012, dust: PHONE ? 500 : undefined,
  });
  window.__k.drawMs = performance.now() - t0;
  if (FIXED_T === null) {
    if (dt < 0.06) ema = ema * 0.94 + dt * 0.06;
    if (ema > 1 / 40 && SCALE > 0.5) { SCALE = Math.max(0.5, SCALE * 0.93); ema = 1 / 52; goodFor = 0; }
    else if (ema < 1 / 55) { goodFor += dt; if (goodFor > 1.5 && SCALE < 1) { SCALE = Math.min(1, SCALE * 1.05); goodFor = 0; } }
  }
  requestAnimationFrame(frame);
}
window.__k = { cam, geo, get scale() { return SCALE; }, set scale(v) { SCALE = v; }, os, flyIn, flyOut };
prepareLight().then(() => {
  ready = true; loadEl.remove();
  if (VIEW === 'os') { cam.fly = 1; cam.flyTarget = 1; os.show(true); }
}).catch((e) => { loadEl.textContent = 'Could not light the room: ' + e.message; console.error(e); });
requestAnimationFrame(frame);
void LAMP; void ROOM; void LIGHT;
