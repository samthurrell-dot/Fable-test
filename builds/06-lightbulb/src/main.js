// src/main.js
// The glass lightbulb: a progressive path tracer that gathers samples while the view rests and
// shows a quick preview while it moves. A switch warms the filament from dull red to white.
//   ?t=<seconds>   freeze time (the switch timeline: on at SWITCH_AT)
//   ?view=hero|low|side|top|detail
//   ?spp=<n>       stop gathering at n samples (for stills)
//   ?scale=<f>     internal resolution as a fraction of the window
import { createProgram } from '../engine/glkit.js';
import { createAccumulator, FULLSCREEN_VS } from '../engine/pathtrace.js';
import { createPost } from '../engine/post.js';
import { sceneShader, BULB, REF_K } from './scene.js';
import { filamentTint, whiteBalance } from './spectrum.js';
import { createSound } from './sound.js';

const q = new URLSearchParams(location.search);
const FIXED_T = q.has('t') ? parseFloat(q.get('t')) : null;
const SPP_CAP = q.has('spp') ? parseInt(q.get('spp'), 10) : 4096;
const MARKS = { script: Math.round(performance.now()) };
const DBG = q.has('dbg') ? (window.__dbg = []) : null;
// gl.finish() does not wait here; reading one pixel back does
const syncPx = new Uint8Array(4);
function syncGL() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, syncPx); }
const PHONE = Math.min(screen.width, screen.height) < 600 && matchMedia('(pointer: coarse)').matches;

const SWITCH_AT = 1.6;      // the attract loop turns the bulb on this long after load
const HEAT_TAU = 0.32;      // seconds for the filament to warm most of the way (it is thin: fast)
const COOL_TAU = 0.55;      // and to cool
const T_COLD = 700;         // kelvin at the first glow
const FIL_E = 380;           // filament radiance at REF_K, in the same units as the soft boxes
const IDLE_CYCLE = [16, 5]; // with nobody touching it: on for this long, off for this long

// ---- the studio: soft boxes aimed at the bulb
const AIM = [0, 7.6, 0];
function softBox(c, hu, hv, le, aim = AIM) {
  const n = norm(sub(aim, c));
  const u = norm(cross([0, 1, 0], n)), v = cross(n, u);
  return { c, u: u.map((x) => x * hu), v: v.map((x) => x * hv), le };
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const LIGHTS = [
  softBox([-34, 30, 22], 11, 14, [3.0, 3.0, 3.1]),          // key: a big box high on the left
  softBox([26, 15, -18], 3.2, 22, [5.0, 5.0, 5.1]),          // strip: the tall line on the glass
  softBox([6, 46, -6], 10, 10, [0.7, 0.7, 0.72], [0, 0, 0]), // a weak top light for the floor
];
const power = LIGHTS.map((l) => Math.hypot(...l.u) * Math.hypot(...l.v) * l.le[1]);
const LPICK = power.map((p) => p / power.reduce((a, b) => a + b, 0));

// ---- cameras (orbit round the bulb)
const VIEWS = {
  hero: { az: 0.45, el: 0.14, d: 42, fov: 27, at: [0, 7.1, 0], ap: 0.3 },
  low: { az: -0.25, el: 0.035, d: 40, fov: 27, at: [0, 6.6, 0], ap: 0.32 },
  side: { az: 1.45, el: 0.1, d: 44, fov: 26, at: [0, 7.0, 0], ap: 0.14 },
  top: { az: 0.6, el: 0.85, d: 46, fov: 27, at: [0, 5.5, 0], ap: 0.12 },
  detail: { az: 0.3, el: 0.06, d: 15, fov: 26, at: [0, 9.2, 0], ap: 0.06 },
};
const view0 = VIEWS[q.get('view')] ? q.get('view') : 'hero';
const cam = { ...VIEWS[view0], vaz: 0, vel: 0 };

// ---- GL
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
if (!gl) { document.getElementById('hint').textContent = 'This page needs WebGL2.'; throw new Error('no webgl2'); }
const acc = createAccumulator(gl, { layers: 2 });
const post = createPost(gl, { mixShader: {
  uniforms: 'uniform vec3 uTint;',
  body: 'o = vec4(texture(uL0, vUv).rgb + texture(uL1, vUv).rgb * uTint, 1.0);',
} });
let prog = null;
const WB = whiteBalance();

// ---- the switch
const state = { on: false, heat: 0, dim: 1, touched: false, lastToggle: -1 };
const sound = createSound();
const sw = document.getElementById('switch'), dimmer = document.getElementById('dim');
function setOn(on, byHand) {
  if (on === state.on) return;
  state.on = on; state.lastToggle = performance.now() / 1000;
  if (byHand) state.touched = true;
  sw.setAttribute('aria-pressed', on); sw.querySelector('span').textContent = on ? 'Switch off' : 'Switch on';
  sound.click(on);
}
sw.addEventListener('click', () => setOn(!state.on, true));
addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); setOn(!state.on, true); } });
dimmer.addEventListener('input', () => { state.dim = dimmer.value / 100; state.touched = true; sound.detent(state.dim); });
document.getElementById('sound').addEventListener('click', (e) => {
  const on = sound.toggle(); e.currentTarget.textContent = on ? 'Sound on' : 'Enable sound'; e.currentTarget.setAttribute('aria-pressed', on);
});

function maxKelvin() { return 1500 + 1300 * state.dim; }    // the dimmer: 1500 K (embers) to 2800 K (full)

// ---- input: drag to orbit, wheel or pinch to come closer
let drag = null, moving = 0, lastMoveAt = -1;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); state.touched = true; });
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  cam.az -= dx * 0.006; cam.el = Math.min(1.2, Math.max(0.01, cam.el + dy * 0.004));
  cam.vaz = -dx * 0.006; cam.vel = dy * 0.004;
  markMoved();
});
const endDrag = () => { drag = null; };
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.d = Math.min(80, Math.max(12, cam.d * Math.exp(e.deltaY * 0.001))); markMoved(); state.touched = true; }, { passive: false });
function markMoved() { lastMoveAt = performance.now() / 1000; moving = 1; }

// ---- sizes
let SCALE = q.has('scale') ? parseFloat(q.get('scale')) : PHONE ? 0.5 : 0.75;
const PREVIEW = 0.5;        // resolution while the view moves, as a fraction of SCALE
function sizes(movingNow) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const s = SCALE * (movingNow ? PREVIEW : 1) / dpr;
  return { cw, ch, w: Math.max(64, Math.round(cw * s)), h: Math.max(64, Math.round(ch * s)) };
}

// tall screens: widen the lens so the whole bulb fits across (the still behind the page follows)
function lensK() { return Math.max(1, 0.8 * innerHeight / innerWidth); }
const poster = document.getElementById('poster');
function fitPoster() { const k = lensK(); poster.style.setProperty('--k', k.toFixed(3)); poster.classList.toggle('tall', k > 1); }
addEventListener('resize', fitPoster); fitPoster();
if (view0 !== 'hero' || FIXED_T !== null || q.has('spp')) { document.body.classList.add('noposter'); poster.hidden = true; }

function cameraBasis() {
  const ce = Math.cos(cam.el), eye = [cam.at[0] + Math.sin(cam.az) * ce * cam.d, cam.at[1] + Math.sin(cam.el) * cam.d, cam.at[2] + Math.cos(cam.az) * ce * cam.d];
  const fwd = norm(sub(cam.at, eye)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
  return { eye, fwd, right, up };
}

// ---- the switch over time: heat follows on/off with a lag (or a pure function of ?t)
function heatAt(t) {
  if (t < SWITCH_AT) return 0;
  return 1 - Math.exp(-(t - SWITCH_AT) / HEAT_TAU);
}
function updateSwitch(now, dt) {
  if (FIXED_T !== null) {
    state.heat = heatAt(FIXED_T);
    if ((state.heat > 0.5) !== state.on) { state.on = state.heat > 0.5; sw.setAttribute('aria-pressed', state.on); sw.querySelector('span').textContent = state.on ? 'Switch off' : 'Switch on'; }
    return;
  }
  if (!state.touched) {
    // the attract loop: on after a moment, then a slow cycle so it never sits still for ever
    const c = IDLE_CYCLE[0] + IDLE_CYCLE[1], s = now - SWITCH_AT;
    setOn(s >= 0 && (s % c) < IDLE_CYCLE[0], false);
  }
  const target = state.on ? 1 : 0;
  const tau = target > state.heat ? HEAT_TAU : COOL_TAU;
  const prev = state.heat;
  state.heat += (target - state.heat) * (1 - Math.exp(-dt / tau));
  if (prev > 0.4 && state.heat <= 0.4 && !state.on) sound.tick();      // glass ticks as it cools
}

// ---- the frame
let frame = 0, t0 = performance.now() / 1000, lastNow = t0, lastShape = '';
const timing = { ema: 0, samples: 0 };
function loop() {
  requestAnimationFrame(loop);
  if (!prog) return;
  const now = performance.now() / 1000, dt = Math.min(0.1, now - lastNow); lastNow = now;
  const t = now - t0;
  updateSwitch(t, dt);
  // inertia after a drag
  // a little inertia after a drag, the same at any frame rate (about three times the last move)
  if (!drag && (Math.abs(cam.vaz) > 1e-4 || Math.abs(cam.vel) > 1e-4)) {
    const k = dt * 60;
    cam.az += cam.vaz * k; cam.el = Math.min(1.2, Math.max(0.01, cam.el + cam.vel * k));
    const d = Math.exp(-dt * 20); cam.vaz *= d; cam.vel *= d; markMoved();
  }
  const movingNow = FIXED_T === null && now - lastMoveAt < 0.12;
  const sz = sizes(movingNow);
  const shape = `${sz.w}x${sz.h}`;
  if (shape !== lastShape) { acc.resize(sz.w, sz.h); post.resize(sz.w, sz.h); lastShape = shape; }
  if (!movingNow && moving) { moving = 0; acc.reset(); }
  const b = cameraBasis();
  const tA0 = performance.now();
  if (acc.count < SPP_CAP || movingNow) {
    const tA = performance.now();
    acc.step(prog, {
      uZero: 0, uFrame: frame++, uEye: b.eye, uFwd: b.fwd, uRight: b.right, uUp: b.up,
      uTanHalf: Math.tan((cam.fov * Math.PI) / 360) * lensK(), uAperture: cam.ap, uFocus: Math.hypot(...sub(cam.at, b.eye)),
      uLc: LIGHTS.flatMap((l) => l.c), uLu: LIGHTS.flatMap((l) => l.u), uLv: LIGHTS.flatMap((l) => l.v), uLe: LIGHTS.flatMap((l) => l.le),
      uLpick: LPICK, uFilE: FIL_E, uWB: WB, uMaxBounce: movingNow ? 6 : 12,
    }, movingNow);
    if (frame === 1) { gl.finish(); window.__k.firstDrawMs = performance.now() - tA; MARKS.firstDraw = Math.round(performance.now()); }
    if (acc.count === 8 && !MARKS.spp8) MARKS.spp8 = Math.round(performance.now());
    // the live picture takes over from the still once it has a few samples
    if (acc.count >= 12 && !document.body.classList.contains('live')) document.body.classList.add('live');
    timing.ema = timing.ema * 0.9 + (performance.now() - tA) * 0.1;
  }
  // the filament's colour and brightness now
  const K = T_COLD + (maxKelvin() - T_COLD) * state.heat;
  const glow = state.heat < 0.002 ? 0 : Math.min(1, state.heat * 25);
  const tint = filamentTint(K, REF_K).map((x) => x * glow);
  if (DBG && frame < 12) { syncGL(); DBG.push(['step', frame, Math.round(performance.now() - tA0), shape, movingNow]); }
  const tP = performance.now();
  post.draw(acc.textures(), { uTint: tint, uExposure: 1.0, uBloomAmt: 0.1, uGrain: 0.025, uTime: FIXED_T ?? t }, sz.cw, sz.ch);
  if (DBG && frame < 12) { syncGL(); DBG.push(['post', Math.round(performance.now() - tP)]); }
  window.__k.spp = acc.count; window.__k.kelvin = K; window.__k.res = shape;
}
window.__k = { marks: MARKS, cam, state, acc, get scale() { return SCALE; }, set scale(v) { SCALE = v; } };

// compile without blocking the page (the shader is big for this kind of chip)
(async () => {
  const hint = document.getElementById('hint');
  const hintText = hint.textContent;
  hint.textContent = 'Preparing the glass…';
  document.body.classList.add('loading');
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  const src = sceneShader(q.get('strip') ? q.get('strip').split(',') : []);
  const vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, FULLSCREEN_VS); gl.compileShader(vs);
  const fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, src); gl.compileShader(fs);
  const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  const tc = performance.now(); MARKS.compileStart = Math.round(tc);
  if (ext) while (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 50));
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.error(gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(p));
    hint.textContent = 'This graphics chip could not build the renderer.';
    return;
  }
  window.__k.compileMs = performance.now() - tc; MARKS.compiled = Math.round(performance.now());
  // wrap it the way glkit's programs look
  const uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); uniforms[info.name.replace(/\[0\]$/, '')] = { loc: gl.getUniformLocation(p, info.name), type: info.type }; }
  prog = { program: p, uniforms, label: 'scene' };
  t0 = performance.now() / 1000;
  hint.textContent = hintText;
  document.body.classList.remove('loading');
  document.body.classList.add('ready');
})();
requestAnimationFrame(loop);
void createProgram; void BULB;
