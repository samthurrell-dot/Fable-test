// src/main.js
// The hand-cranked automaton. Drag the crank at any speed (either way); with no input an unseen
// hand turns it with an uneven rhythm. W fades the walls, E takes it apart, a click names a part.
//   ?t=<seconds>   freeze the hand's timeline at that moment
//   ?view=front|side|works|apart|top|cams
//   ?theta=<rad>   set the crank angle directly (with ?t)
import { buildModel, mechanism, resetMechanism, CAMS, SHAFT_Y, STAGE, CRANK, LANTERN, M } from './model.js';
import { createRenderer } from './render.js';
import { bakeAO } from '../engine/aobake.js';
import { createSound } from './sound.js';

const q = new URLSearchParams(location.search);
const FIXED_T = q.has('t') ? parseFloat(q.get('t')) : null;
const PHONE = Math.min(screen.width, screen.height) < 600 && matchMedia('(pointer: coarse)').matches;

// ---- light from the window on the left
const SUN = (() => { const d = [-0.62, 0.6, 0.5], l = Math.hypot(...d); return d.map((x) => x / l); })();
const LIGHT = { sunDir: SUN, sunCol: [2.35, 2.25, 2.1], skyCol: [0.34, 0.37, 0.42], bounceCol: [0.36, 0.27, 0.19] };

// ---- the hand: a turn every four seconds or so, faster on the down stroke, with small pauses
const HAND = { speed: 1.55, wobble: 0.35 };
function handAngle(t) { return HAND.speed * t + 0.38 * Math.sin(1.1 * t) + 0.12 * Math.sin(2.9 * t + 1.0) - 0.25 * Math.sin(0.23 * t); }

// ---- cameras
const VIEWS = {
  front: { az: 0.34, el: 0.2, d: 64, fov: 31, at: [1.0, 11.5, 0], walls: 0, apart: 0 },
  side: { az: 1.05, el: 0.16, d: 62, fov: 31, at: [3.0, 11.0, 0], walls: 0, apart: 0 },
  works: { az: 0.18, el: 0.12, d: 52, fov: 31, at: [0.0, 9.0, 0], walls: 1, apart: 0 },
  apart: { az: 0.42, el: 0.26, d: 100, fov: 31, at: [2.0, 19.0, 3], walls: 0, apart: 1 },
  top: { az: 0.2, el: 0.62, d: 56, fov: 31, at: [0.0, 16.0, 0], walls: 0, apart: 0 },
  scene: { az: 0.25, el: 0.14, d: 36, fov: 30, at: [-2.0, 20.0, 0], walls: 0, apart: 0 },
  cams: { az: 0.78, el: 0.1, d: 36, fov: 30, at: [-2.0, 8.0, 0], walls: 1, apart: 0 },
};
const v0 = VIEWS[q.get('view')] ? q.get('view') : 'front';
const cam = { ...VIEWS[v0], at: [...VIEWS[v0].at] };
let userD = cam.d; const baseY = cam.at[1];
const state = { theta: q.has('theta') ? parseFloat(q.get('theta')) : 0, walls: cam.walls, apart: cam.apart, wallsT: cam.walls, apartT: cam.apart, selected: -1, lastInput: -1e9, omega: 0 };

const canvas = document.getElementById('c');
const { parts, GULLS, LY } = buildModel();
let R;
try { R = await createRenderer(canvas, parts); } catch (e) { document.getElementById('hint').textContent = e.message; throw e; }
document.getElementById('load').hidden = true;
const sound = createSound();
for (const p of parts) {
  let cx = 0, cy = 0, cz = 0; const n = p.mesh.pos.length / 3;
  for (let i = 0; i < n; i++) { cx += p.mesh.pos[i * 3]; cy += p.mesh.pos[i * 3 + 1]; cz += p.mesh.pos[i * 3 + 2]; }
  p.center = [cx / n, cy / n, cz / n];
  p.group = p.id;
  if (['Sail', 'Wing', 'Spout', 'Lantern glass'].includes(p.name)) p.twoSided = true;
}

// ---- the baked light: occlusion and window light per vertex. Shipped as bake/ao.bin (one byte
// per value, every part in order); if that is missing or stale, baked here on the CPU.
const AO_FILE = 'bake/ao.bin';
(async () => {
  const total = parts.reduce((s, p) => s + p.mesh.pos.length / 3, 0);
  const t0 = performance.now();
  let bytes = null;
  if (!q.has('bakeao')) {
    try { const r = await fetch(AO_FILE); if (r.ok) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length === total * 2) bytes = b; } } catch (e) { /* bake below */ }
  }
  if (bytes) {
    let o = 0;
    for (const p of parts) { const n = p.mesh.pos.length / 3, a = new Float32Array(n * 2); for (let i = 0; i < n * 2; i++) a[i] = bytes[o + i] / 255; o += n * 2; R.uploadAO(p, a); }
  } else {
    const groups = parts.map((p) => ({ pos: new Float32Array(p.mesh.pos), nrm: new Float32Array(p.mesh.nrm), idx: new Uint32Array(p.mesh.idx), against: [] }));
    const statics = parts.filter((p) => !p.moving && !p.glass && p.name !== 'Wall').map((p) => p.id);   // the room's walls must not shut out the window
    // moving parts are baked at rest in their own space: their light must not depend on where they are
    parts.forEach((p, i) => { groups[i].against = p.moving ? [i] : statics; });
    const rays = q.has('bakeao') ? 96 : PHONE ? 12 : 20;
    const ao = await bakeAO(groups, { rays, reach: 3.5, sky: SUN, skyAngle: 0.55 });
    parts.forEach((p, i) => R.uploadAO(p, ao[i]));
    const out = new Uint8Array(total * 2); let o = 0;
    for (const a of ao) { for (let i = 0; i < a.length; i++) out[o + i] = Math.round(Math.max(0, Math.min(1, a[i])) * 255); o += a.length; }
    window.__k.aoBytes = out;
  }
  window.__k.bakeMs = performance.now() - t0;
  window.__k.baked = true;
})();

// ---- input
const hint = document.getElementById('hint');
const label = document.getElementById('label');
let drag = null;
// narrow screens: widen the lens a little and stand back, so the box and the crank still fit across
function fit() {
  const asp = innerWidth / innerHeight, wide = Math.tan((cam.fov * Math.PI) / 360) * 1.6;   // what 16:10 shows across
  if (asp >= 1.6) return { fov: cam.fov, dMul: 1, drop: 0 };
  const fov = Math.min(54, cam.fov + (1.6 - asp) * 24);
  // in portrait the box would sit low with empty wall above: aim lower, so it rides up the screen
  return { fov, dMul: Math.max(1, wide / (Math.tan((fov * Math.PI) / 360) * asp)) * (asp < 1 ? 0.9 : 1), drop: asp < 1 ? 7 : 0 };
}
const aim = () => { const d = fit().drop; return [cam.at[0], cam.at[1] - d, cam.at[2]]; };
function eyeOf(c) {
  const ce = Math.cos(c.el), d = c.d * fit().dMul, a = aim();
  return [a[0] + Math.sin(c.az) * ce * d, a[1] + Math.sin(c.el) * d, a[2] + Math.cos(c.az) * ce * d];
}
function viewProj(w, h) {
  const eye = eyeOf(cam);
  const proj = R.perspective((fit().fov * Math.PI) / 180, w / h, 2, 600);
  return { eye, vp: R.multiply(proj, R.lookAt(eye, aim(), [0, 1, 0])), proj };
}
function project(p) {
  const { vp } = viewProj(innerWidth, innerHeight);
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  return [(x / w * 0.5 + 0.5) * innerWidth, (1 - (y / w * 0.5 + 0.5)) * innerHeight];
}
function rayAt(px, py) {
  // a ray from the camera through a pixel
  const eye = eyeOf(cam), f = norm(sub(aim(), eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  const th = Math.tan((fit().fov * Math.PI) / 360), asp = innerWidth / innerHeight;
  const nx = (px / innerWidth) * 2 - 1, ny = 1 - (py / innerHeight) * 2;
  return { o: eye, d: norm([f[0] + r[0] * nx * th * asp + u[0] * ny * th, f[1] + r[1] * nx * th * asp + u[1] * ny * th, f[2] + r[2] * nx * th * asp + u[2] * ny * th]) };
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const HANDLE_X = CRANK.x + 1.6;
function handlePos() { return [HANDLE_X + explodeOffset([6, 0, 0])[0], SHAFT_Y - CRANK.arm * Math.sin(state.theta), CRANK.arm * Math.cos(state.theta)]; }
function crankAngleAt(px, py) {
  const { o, d } = rayAt(px, py);
  if (Math.abs(d[0]) < 1e-4) return null;
  const t = (HANDLE_X + explodeOffset([6, 0, 0])[0] - o[0]) / d[0];
  if (t <= 0) return null;
  const y = o[1] + d[1] * t - SHAFT_Y, z = o[2] + d[2] * t;
  return Math.atan2(-y, z);
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  state.lastInput = performance.now() / 1000;
  const hp = project(handlePos()), sp = project([HANDLE_X, SHAFT_Y, 0]);
  const near = Math.hypot(e.clientX - hp[0], e.clientY - hp[1]) < (e.pointerType === 'mouse' ? 60 : 90)
            || Math.hypot(e.clientX - sp[0], e.clientY - sp[1]) < Math.hypot(hp[0] - sp[0], hp[1] - sp[1]) * 1.25;
  const a = near ? crankAngleAt(e.clientX, e.clientY) : null;
  drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, crank: a !== null, a, moved: 0, id: e.pointerId };
  if (drag.crank) { canvas.style.cursor = 'grabbing'; hideLabel(); }
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) {
    const hp = project(handlePos());
    canvas.style.cursor = Math.hypot(e.clientX - hp[0], e.clientY - hp[1]) < 60 ? 'grab' : 'default';
    return;
  }
  if (e.pointerId !== drag.id) return;
  drag.moved += Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
  state.lastInput = performance.now() / 1000;
  if (drag.crank) {
    const a = crankAngleAt(e.clientX, e.clientY);
    if (a !== null && drag.a !== null) {
      let d = a - drag.a; d = Math.atan2(Math.sin(d), Math.cos(d));
      state.theta += d; drag.a = a;
    }
  } else {
    cam.az = Math.max(-0.5, Math.min(1.3, cam.az - (e.clientX - drag.x) * 0.004));
    cam.el = Math.max(0.03, Math.min(0.75, cam.el + (e.clientY - drag.y) * 0.003));
  }
  drag.x = e.clientX; drag.y = e.clientY;
});
canvas.addEventListener('pointerup', (e) => {
  if (!drag) return;
  if (!drag.crank && drag.moved < 6) clickAt(e.clientX, e.clientY);
  drag = null; canvas.style.cursor = 'default';
});
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); userD = Math.max(26, Math.min(110, userD * Math.exp(e.deltaY * 0.001))); if (state.apartT < 0.5) cam.d = userD; state.lastInput = performance.now() / 1000; }, { passive: false });
addEventListener('keydown', (e) => {
  if (e.key === 'w' || e.key === 'W') toggleWalls();
  if (e.key === 'e' || e.key === 'E') toggleApart();
  if (e.key === 'Escape') hideLabel();
});
document.getElementById('walls').addEventListener('click', toggleWalls);
document.getElementById('apart').addEventListener('click', toggleApart);
document.getElementById('sound').addEventListener('click', (e) => { const on = sound.toggle(); e.currentTarget.textContent = on ? 'Sound on' : 'Enable sound'; e.currentTarget.setAttribute('aria-pressed', on); });
function toggleWalls() { state.wallsT = state.wallsT > 0.5 ? 0 : 1; document.getElementById('walls').setAttribute('aria-pressed', state.wallsT > 0.5); state.lastInput = performance.now() / 1000; }
function toggleApart() { state.apartT = state.apartT > 0.5 ? 0 : 1; document.getElementById('apart').setAttribute('aria-pressed', state.apartT > 0.5); hideLabel(); }
function clickAt(x, y) {
  const s = sizes();
  const id = R.pick(lastFrame, x * s.k, y * s.k);
  if (id < 0 || ['Bench', 'Wall'].includes(parts[id].name)) { hideLabel(); return; }
  const p = parts[id];
  state.selected = p.group;
  label.querySelector('b').textContent = p.name;
  label.querySelector('span').textContent = p.info || '';
  label.hidden = false;
  const lw = Math.min(300, innerWidth - 24);
  label.style.left = Math.max(12, Math.min(innerWidth - lw - 12, x + 14)) + 'px';
  label.style.top = Math.max(12, Math.min(innerHeight - 120, y + 14)) + 'px';
  sound.tap();
}
function hideLabel() { label.hidden = true; state.selected = -1; }
function explodeOffset(v) { const e = ease(state.apart); return [v[0] * e, v[1] * e, v[2] * e]; }
const ease = (t) => t * t * (3 - 2 * t);

// ---- sizes: internal resolution with a cap, lowered if frames are slow
const SCALE_MAX = PHONE ? 0.75 : 1;
let SCALE = SCALE_MAX;
function sizes() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const k = Math.min(dpr * SCALE, 1920 / innerWidth * SCALE);
  return { w: Math.max(64, Math.round(innerWidth * k)), h: Math.max(64, Math.round(innerHeight * k)), k };
}

// ---- the frame
let lastFrame = null, lastNow = performance.now() / 1000, t0 = lastNow, handBase = 0, handT = 0, lastLifts = null, lastTurn = 0;
const perf = { ema: 16, n: 0, gap: 1 / 60, since: 0 };
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now() / 1000, rawDt = now - lastNow, dt = Math.min(0.05, rawDt); lastNow = now;
  // adaptive resolution: frames slower than ~45 fps lower the internal size, quick ones raise it
  if (FIXED_T === null && rawDt < 0.5) {
    perf.gap = perf.gap * 0.9 + rawDt * 0.1; perf.since++;
    // very slow frames jump most of the way at once (pixels cost goes with the square of the scale)
    if (perf.since > 12 && perf.gap > 1 / 45 && SCALE > 0.45) { SCALE = Math.max(0.45, SCALE * Math.max(0.6, Math.min(0.9, Math.sqrt((1 / 55) / perf.gap)))); perf.since = 0; perf.gap = 1 / 50; }
    else if (perf.since > 90 && perf.gap < 1 / 58 && SCALE < SCALE_MAX) { SCALE = Math.min(SCALE_MAX, SCALE * 1.1); perf.since = 0; }
    window.__k.scale = SCALE; window.__k.fps = 1 / perf.gap;
  }
  // the crank: the hand, or the viewer
  const prevTheta = state.theta;
  if (FIXED_T !== null) {
    if (!q.has('theta')) state.theta = handAngle(FIXED_T);
  } else if (!(drag && drag.crank) && now - state.lastInput > 3.5) {
    // the unseen hand takes over again, from wherever the crank was left
    if (handT === 0) handBase = state.theta - handAngle(0);
    handT += dt;
    state.theta = handBase + handAngle(handT);
  } else if (!(drag && drag.crank)) {
    handT = 0;
  } else handT = 0;
  state.omega = state.omega * 0.8 + ((state.theta - prevTheta) / Math.max(dt, 1e-3)) * 0.2;
  // walls and exploded view ease towards their targets
  state.walls += (state.wallsT - state.walls) * (1 - Math.exp(-dt * 5));
  state.apart += (state.apartT - state.apart) * (1 - Math.exp(-dt * 3));
  // taken apart, the camera stands back so every part stays in view
  const want = state.apartT > 0.5 ? { d: Math.max(userD, VIEWS.apart.d), y: VIEWS.apart.at[1] } : { d: userD, y: baseY };
  if (FIXED_T === null) { cam.d += (want.d - cam.d) * (1 - Math.exp(-dt * 3)); cam.at[1] += (want.y - cam.at[1]) * (1 - Math.exp(-dt * 3)); }
  if (FIXED_T !== null) { state.walls = state.wallsT; state.apart = state.apartT; }
  // the mechanism
  const s = FIXED_T !== null ? mechanismAt(state.theta) : mechanism(state.theta, dt);
  if (s.clicked) sound.ratchet();
  if (s.dropped) sound.drop();
  if (Math.floor(state.theta / (Math.PI * 2)) !== lastTurn) { lastTurn = Math.floor(state.theta / (Math.PI * 2)); sound.creak(); }
  lastLifts = s.lifts;
  // part matrices
  const e = ease(state.apart);
  for (const p of parts) {
    const pose = p.pose ? p.pose(s) : M.id();
    p.matrix = e > 0.0005 ? M.mul(M.t(p.explode[0] * e, p.explode[1] * e, p.explode[2] * e), pose) : pose;
  }
  // strings: from each wing, over the pulley on its gull's wire, down to the heart follower's cross bar
  const gf = parts.find((p) => p.followerOf === 'gulls');
  const bar = gf.matrix, bx = bar[12], by = bar[13] + CAMS.gulls.rod - 0.2, bz = bar[14];
  const lines = [], wings = parts.filter((p) => p.name === 'Wing');
  const at = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]];
  GULLS.forEach((g, i) => {
    const P = g.pulley.map((v, k) => v + explodeOffset([0, 13, 0])[k]);
    [1, -1].forEach((side, j) => {
      const w = at(wings[i * 2 + j].matrix, [1.1, 0, 0]);
      const top = [P[0], P[1] + 0.26, P[2] + side * 0.08], bot = [P[0] + 0.26, P[1], P[2] + side * 0.08];
      const end = [bx, by, bz + Math.max(-2.4, Math.min(2.4, g.z)) + side * 0.12];
      lines.push(...w, ...top, ...top, ...bot, ...bot, ...end);
    });
  });
  // draw
  const sz = sizes();
  const { eye, vp } = viewProj(sz.w, sz.h);
  for (const p of parts) { const c = p.center; const m = p.matrix; const wx = m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12], wy = m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13], wz = m[2] * c[0] + m[6] * c[1] + m[10] * c[2] + m[14]; p.dist = Math.hypot(wx - eye[0], wy - eye[1], wz - eye[2]); }
  const focus = Math.hypot(...sub(aim(), eye));
  const lampFacing = Math.max(0, Math.cos(s.lamp - Math.atan2(-(eye[2] - LANTERN.z), eye[0] - LANTERN.x)));
  lastFrame = { w: sz.w, h: sz.h, vp, eye, ...LIGHT, time: FIXED_T ?? now - t0, wallFade: state.walls, selected: state.selected,
    focus, aperture: 1.2, near: 2, far: 600, exposure: 0.9, lines, lampGlow: 0.6 + 2.2 * Math.pow(lampFacing, 6) };
  const tA = performance.now();
  R.draw(lastFrame);
  perf.ema = perf.ema * 0.95 + (performance.now() - tA) * 0.05; perf.n++;
  window.__k.drawMs = perf.ema; window.__k.state = s;
}
// in a fixed still, step the mechanism up to theta so the ratchet and the whale's tilt are right
function mechanismAt(theta) {
  resetMechanism(0);
  let s = null; const n = Math.max(1, Math.ceil(Math.abs(theta) / 0.05));
  for (let i = 1; i <= n; i++) s = mechanism((theta * i) / n, 1 / 60);
  return s;
}
window.__k = { cam, state, parts, mechanism, VIEWS, project, handlePos, shaftScreen: () => project([HANDLE_X, SHAFT_Y, 0]) };
resetMechanism(state.theta);
document.body.classList.add('ready');
requestAnimationFrame(frame);
void STAGE; void LY;
