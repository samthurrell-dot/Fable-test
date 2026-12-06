// src/main.js
// The page: sizes the picture, runs the bowl's life, the camera and the input, and hands a
// list of things to draw to the renderer each frame.
import * as B from '../engine/bowl.js';
import * as M from '../engine/mat4.js';
import { quat } from '../engine/rigid.js';
import { createRenderer } from './render.js';
import { createCycle, TIMING, HANDS } from './cycle.js';
import { boardMesh, sweepMesh, benchMesh, BENCH, SHELF_X } from './scene.js';
import { createSound } from './sound.js';

const q = new URLSearchParams(location.search);
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
const FIXED_T = q.has('t') ? parseFloat(q.get('t')) : null;
const VIEW = q.get('view') || 'front';
const SEED = parseInt(q.get('seed') || '7', 10);
const DEBUG = parseInt(q.get('dbg') || '0', 10);
const DPR = Math.min(2, window.devicePixelRatio || 1);
const SCALE = { start: PHONE ? 0.6 : 0.8, min: 0.4, max: 1 };   // internal resolution, share of the screen's
const STILL_SCALE = PHONE ? 0.8 : 1;   // when nothing moves, one picture at this scale, then no more drawing
const IDLE_MACRO = 1.8;
const TURN_SPEED = 0.035;     // idle turntable (radians a second)
const TURN_RANGE = 0.45;      // ...swinging this far either side of the front
const TURN_WAIT = 4;          // ...starting this long after the last touch
let turnDir = 1;
const FOOT_R = 0.0238;        // middle of the foot ring where it meets the board (m)
const FIT_WIDTH = 0.25;       // metres across that must be in view at the bowl (portrait screens step back)      // seconds of rest after a mend before the macro move starts

// camera views: azimuth (0 = from the front), elevation, distance, target height, field of view
const VIEWS = {
  front: { az: 0.0, el: 0.19, dist: 0.43, ty: 0.034, fov: 26 },
  low: { az: -0.35, el: 0.07, dist: 0.40, ty: 0.04, fov: 26 },
  top: { az: 0.2, el: 1.05, dist: 0.36, ty: 0.02, fov: 30 },
  shelf: { az: 0.0, el: 0.16, dist: 0.95, ty: 0.06, fov: 24 },
  macro: { az: 0.4, el: 0.45, dist: 0.17, ty: 0.05, fov: 22 },
};

const canvas = document.getElementById('c');
const hud = { appraise: document.getElementById('appraise'), load: document.getElementById('load'), step: document.getElementById('step'), sound: document.getElementById('sound'), hint: document.getElementById('hint'), task: document.getElementById('task'), charge: document.getElementById('charge') };
const sound = createSound();

let R;
try {
  R = await createRenderer(canvas, { phone: PHONE });
} catch (e) {
  hud.load.textContent = e.message;
  throw e;
}
hud.load.textContent = 'Throwing the bowl…';

const still = (m) => R.upload(m.v, m.idx);
const statics = [
  { mesh: still(sweepMesh()), mat: 2, model: M.identity(), noShadow: true },
  { mesh: still(boardMesh()), mat: 1, model: M.identity() },
  { mesh: still(benchMesh()), mat: 3, model: M.identity(), noShadow: true },
];

// a short buzz on phones, for the blow and as each piece seats (only for what the viewer did)
const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* not allowed here */ } };
const cycle = createCycle({ seed: SEED, onEvent: (e) => {
  sound.event(e);
  if (e.type === 'mended') { lastMend = clock; if (e.report) showAppraisal(e.report); }
  if (e.type === 'strike' && e.hands) buzz(Math.round(18 + 50 * (e.force || 0)));
  if (e.type === 'seat' && st.hands) buzz(10);
} });
const st = cycle.st;
let clock = 0, lastMend = -99, lastInput = -99;

// ---- the bowls on the bench: three made at the start (each broken and mended a few times),
// then the bowls the viewer has finished with. Made a step at a time after the first picture.
function* shelfMaker() {
  for (let k = 0; k < 3; k++) {
    const bowl = B.createBowl({ seed: SEED * 31 + k * 5 + 100 });
    const n = 1 + k % 3;
    for (let g = 0; g < n; g++) {
      const r = B.rng(k * 97 + g * 13 + 5);
      const hit = B.nodeIndex(Math.floor(r() * B.NT), Math.floor(B.NV * (0.55 + 0.35 * r())));
      const fr = B.fracture(bowl, hit, k * 7 + g + 1); yield;
      B.smoothCracks(bowl, fr, 3);
      B.mend(bowl, fr, B.goldTimes(bowl, fr)); yield;
    }
    if (st.retired.length < 3) st.retired.unshift(bowl);
    yield;
  }
}
let shelfJob = shelfMaker();

// ---- meshes for whatever the cycle holds now (rebuilt when its version changes)
const cache = { version: -1, whole: null, shards: [], shelf: new Map() };
function wholeMesh(bowl) {
  const [m] = B.shardMeshes(bowl, null);
  return { mesh: R.upload(m.v, m.idx, m.ranges), centre: m.centre };
}
function syncMeshes() {
  if (cache.version !== st.version) {
    cache.version = st.version;
    for (const s of cache.shards) s.mesh.dispose();
    cache.shards = [];
    if (cache.whole) { cache.whole.mesh.dispose(); cache.whole = null; }
    if (st.meshes) cache.shards = st.meshes.map((m) => ({ mesh: R.upload(m.v, m.idx, m.ranges), centre: m.centre }));
    else cache.whole = wholeMesh(st.bowl);
  }
  // bowls on the bench
  const keep = st.leaving ? [...st.retired, st.leaving] : st.retired;
  for (const [bowl, e] of cache.shelf) if (!keep.includes(bowl)) { e.mesh.dispose(); cache.shelf.delete(bowl); }
  for (const bowl of keep) if (!cache.shelf.has(bowl)) cache.shelf.set(bowl, wholeMesh(bowl));
}

// ---- camera
const cam = { ...(VIEWS[VIEW] || VIEWS.front) };
const user = { az: cam.az, el: cam.el, dist: cam.dist };
let macro = VIEW === 'macro' ? 1 : 0, macroTarget = [0.05, 0.06, 0.03], macroPick = -1;

function goldSpot(bowl) {
  // a point on the newest gold seam that faces the front, for the macro camera to look at
  let best = null, bs = -1e9;
  for (let e = 0; e < bowl.nCell * 2; e++) {
    if (Number.isNaN(bowl.seamT[e]) || bowl.seamGen[e] !== bowl.gen) continue;
    const c = e >> 1, i = c % B.NT, j = (c / B.NT) | 0;
    if (j < B.NV * 0.45) continue;
    const p = B.outerPoint(bowl, B.nodeIndex(i + 1, j + 1));
    const s = p[2] * 2 + p[1] * 3 - Math.abs(p[0]) * 0.5;
    if (s > bs) { bs = s; best = p; }
  }
  return best;
}

const NEAR_BLUR = 2.5;       // blur (px at 1080) allowed on the nearest and farthest piece when stopped down
const LENS_MIN_AP = 5;       // never stop down so far that the bench at the back is sharp
const lens = { focus: 0.43, ap: 15 };
function cameraNow(dt) {
  // macro: after a mend, with nobody touching, the camera drifts in close over the gold
  const wantMacro = VIEW === 'macro' || (st.phase === 'rest' && st.bowl.gen > 0 && clock - lastMend > IDLE_MACRO && clock - lastInput > 4);
  macro += ((wantMacro ? 1 : 0) - macro) * Math.min(1, dt * (wantMacro ? 0.35 : 1.6));
  if (macroPick !== st.version) { macroPick = st.version; const g = goldSpot(st.bowl); if (g) macroTarget = [g[0], g[1] - 0.004, g[2]]; }
  const e = macro * macro * (3 - 2 * macro);
  const mAz = Math.atan2(macroTarget[0], macroTarget[2]) + 0.25 * Math.sin(clock * 0.11);
  // a tall screen (a phone held upright) sees less across: step back so the bowl still fits
  const aspect = canvas.width / Math.max(1, canvas.height);
  const fit = Math.max(1, (FIT_WIDTH / 2) / (Math.tan(cam.fov * Math.PI / 360) * aspect) / VIEWS.front.dist);
  const az = user.az + (mAz - user.az) * e;
  const el = Math.min(1.2, user.el + 0.1 * (fit - 1)) + (0.42 - user.el) * e;   // upright screens look down a little more
  const dist = user.dist * fit + (0.15 * Math.sqrt(fit) - user.dist * fit) * e;
  const tgt = [macroTarget[0] * e, cam.ty + (macroTarget[1] - cam.ty) * e, macroTarget[2] * e];
  const eye = [tgt[0] + dist * Math.sin(az) * Math.cos(el), tgt[1] + dist * Math.sin(el), tgt[2] + dist * Math.cos(az) * Math.cos(el)];
  const fov = (cam.fov + (20 - cam.fov) * e) * Math.PI / 180;
  // while the pieces lie about, the photographer stops down: focus between the nearest and the
  // farthest piece, with an aperture that keeps both nearly sharp
  let focus = dist, aperture = 15 + 8 * e;
  if (st.poses && st.meshes) {
    let near = 1e9, far = 0;
    for (let i = 0; i < st.meshes.length; i++) {
      if (st.lost.has(i)) continue;
      const d = Math.hypot(st.poses[i * 7] - eye[0], st.poses[i * 7 + 1] - eye[1], st.poses[i * 7 + 2] - eye[2]);
      near = Math.min(near, d - 0.02); far = Math.max(far, d + 0.02);
    }
    if (far > near) {
      const fz = 2 * near * far / (near + far);
      const ap = Math.max(LENS_MIN_AP, Math.min(aperture, NEAR_BLUR / Math.max(1e-3, fz / near - 1)));
      lens.focus += (fz - lens.focus) * Math.min(1, dt * 4); lens.ap += (ap - lens.ap) * Math.min(1, dt * 4);
    }
  } else { lens.focus += (focus - lens.focus) * Math.min(1, dt * 3); lens.ap += (aperture - lens.ap) * Math.min(1, dt * 3); }
  if (!dt) { lens.focus = lens.focus || focus; }
  return { eye, tgt, fov, az, focus: lens.focus, aperture: lens.ap };
}

// ---- picking: the bowl node under the pointer, from the grid nodes projected to the screen
function pick(x, y, any = false) {
  if ((!any && st.phase !== 'rest') || !lastCam) return null;
  const vp = M.multiply(lastCam.proj, lastCam.view);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const bowl = st.bowl, eye = lastCam.eye;
  let best = null, bz = 1e9;
  const tryArr = (arr, nrm, sign) => {
    for (let n = 0; n < bowl.nNode; n++) {
      const px = arr[n * 3], py = arr[n * 3 + 1] + cycle.LIFT, pz = arr[n * 3 + 2];
      // facing the camera?
      const f = (nrm[n * 3] * (eye[0] - px) + nrm[n * 3 + 1] * (eye[1] - py) + nrm[n * 3 + 2] * (eye[2] - pz));
      if (f * sign <= 0) continue;
      const cx = vp[0] * px + vp[4] * py + vp[8] * pz + vp[12], cy = vp[1] * px + vp[5] * py + vp[9] * pz + vp[13], cw = vp[3] * px + vp[7] * py + vp[11] * pz + vp[15];
      const sx = (cx / cw * 0.5 + 0.5) * W, sy = (0.5 - cy / cw * 0.5) * H;
      const d2 = (sx - x) ** 2 + (sy - y) ** 2;
      if (d2 > (any ? 400 : 64) || cw > bz) continue;
      bz = cw; best = { node: n, p: [px, py, pz] };
    }
  };
  tryArr(bowl.nodesO, bowl.nrmO, 1);
  tryArr(bowl.nodesI, bowl.nrmI, 1);
  return best;
}

// ---- input. Rest: press on the bowl and let go to strike (longer press, harder blow); drag turns.
// Pieces lying about: tap one to set it back. Gilding: drag over the cracks to brush the gold on.
const ptrs = new Map();
let drag = null, charge = null, painting = false;
const CHARGE_FULL = 1.1;    // seconds of pressing for the hardest blow
// the piece nearest the pointer on screen (only pieces still lying about)
function pickPiece(x, y) {
  if (!lastCam || !st.poses || !st.meshes) return -1;
  const vp = M.multiply(lastCam.proj, lastCam.view), W = canvas.clientWidth, H = canvas.clientHeight;
  let best = -1, bd = (PHONE ? 70 : 48) ** 2;
  for (let i = 0; i < st.meshes.length; i++) {
    if (st.lost.has(i) || (st.retOn && st.retOn[i])) continue;
    const px = st.poses[i * 7], py = st.poses[i * 7 + 1], pz = st.poses[i * 7 + 2];
    const cx = vp[0] * px + vp[4] * py + vp[8] * pz + vp[12], cy = vp[1] * px + vp[5] * py + vp[9] * pz + vp[13], cw = vp[3] * px + vp[7] * py + vp[11] * pz + vp[15];
    const sx = (cx / cw * 0.5 + 0.5) * W, sy = (0.5 - cy / cw * 0.5) * H;
    const d2 = (sx - x) ** 2 + (sy - y) ** 2;
    if (d2 < bd) { bd = d2; best = i; }
  }
  return best;
}
// the brush: its speed sets how fat a bead it lays; held still, the lacquer pools
const stroke = { x: 0, y: 0, t: 0, speed: null, still: 0, ax: 0, ay: 0 };
function brushAt(e, first = false) {
  const r = canvas.getBoundingClientRect(), now = performance.now();
  if (first) { stroke.speed = null; stroke.still = now; stroke.ax = e.clientX; stroke.ay = e.clientY; }
  else {
    const dt = Math.max(1, now - stroke.t), d = Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y);
    const v = d / dt * 1000;
    stroke.speed = stroke.speed == null ? v : stroke.speed * 0.6 + v * 0.4;
    // still: within a few pixels of where the brush stopped (a slow stroke is not still)
    if (Math.hypot(e.clientX - stroke.ax, e.clientY - stroke.ay) > 5) { stroke.still = now; stroke.ax = e.clientX; stroke.ay = e.clientY; }
  }
  stroke.x = e.clientX; stroke.y = e.clientY; stroke.t = now;
  const h = pick(e.clientX - r.left, e.clientY - r.top, true);
  if (h) cycle.brush([h.p[0], h.p[1] - cycle.LIFT, h.p[2]], first ? null : stroke.speed);
  return !!h;
}
// after a mend by hand: how it went, and how strong its seams are
let appraiseT = null;
function showAppraisal(rep) {
  const s = rep.strength;
  const word = s >= 0.8 ? 'A fine mend' : s >= 0.45 ? 'A sound mend' : 'A hasty mend';
  const holds = s >= 0.8 ? 'its seams will mostly hold' : s >= 0.45 ? 'some seams may open again' : 'its seams will open easily';
  const lost = rep.lost ? `${rep.lost} chip${rep.lost > 1 ? 's' : ''} lost, filled with gold` : 'no chips lost';
  hud.appraise.innerHTML = `<b>${word}</b>: ${holds}.<br>Set by hand ${rep.set} of ${rep.of} · brushed by hand ${Math.round(rep.brushed * 100)}% · ${lost}.` +
    `<span class="bar"><i style="width:${Math.round(s * 100)}%"></i></span>`;
  hud.appraise.classList.add('on');
  clearTimeout(appraiseT);
  appraiseT = setTimeout(() => hud.appraise.classList.remove('on'), 7000);
}
window.__lastReport = () => st.lastReport;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  drag = { x: e.clientX, y: e.clientY, az: user.az, el: user.el, moved: false, pinch: ptrs.size === 2 ? pinchDist() : 0, dist: user.dist };
  lastInput = clock;
  if (ptrs.size !== 1) { charge = null; painting = false; return; }
  const r = canvas.getBoundingClientRect();
  if (st.phase === 'rest' && !st.pending) {
    const h = pick(e.clientX - r.left, e.clientY - r.top);
    if (h) { charge = { h, t0: performance.now(), x: e.clientX, y: e.clientY }; hud.charge.style.left = e.clientX + 'px'; hud.charge.style.top = e.clientY + 'px'; }
  } else if (st.phase === 'paint') painting = brushAt(e, true);
  hud.appraise.classList.remove('on');
});
function pinchDist() { const [a, b] = [...ptrs.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }
canvas.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId) || !drag) return;
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  lastInput = clock;
  if (ptrs.size === 2 && drag.pinch) { user.dist = clamp(drag.dist * drag.pinch / pinchDist(), 0.16, 1.0); drag.moved = true; return; }
  // gilding: a drag that starts on the bowl is the brush
  if (painting) { brushAt(e); return; }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > (charge ? 14 : 6)) { drag.moved = true; charge = null; }
  if (drag.moved) {
    // leave macro by taking the camera where it is now
    if (macro > 0.02) { Object.assign(user, { az: lastCam.az, el: user.el, dist: user.dist }); drag.az = user.az - dx * 0.008; macro = 0; }
    user.az = drag.az - dx * 0.008;
    user.el = clamp(drag.el + dy * 0.006, 0.03, 1.2);
  }
});
const endPtr = (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (drag && !drag.moved && ptrs.size === 0) {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (charge) {
      const h = charge.h, force = clamp((performance.now() - charge.t0) / 1000 / CHARGE_FULL, 0, 1);
      const d = [h.p[0] - lastCam.eye[0], h.p[1] - lastCam.eye[1], h.p[2] - lastCam.eye[2]], l = Math.hypot(...d);
      cycle.strike(h.node, d.map((v) => v / l), force);
    } else if (st.phase === 'fall' || st.phase === 'broken') {
      const i = pickPiece(x, y);
      if (i >= 0) cycle.returnShard(i);
    } else if (st.phase === 'paint') { /* a tap is a dab, laid on pointerdown */ }
    else if (st.phase !== 'rest') cycle.step(lastCam.az);
  }
  charge = null; painting = false; st.pooling = false;
  if (ptrs.size === 0) drag = null;
  lastInput = clock;
};
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); user.dist = clamp(user.dist * Math.exp(e.deltaY * 0.001), 0.16, 1.0); lastInput = clock; macro = 0; }, { passive: false });
addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyS') { e.preventDefault(); cycle.step(lastCam ? lastCam.az : 0); lastInput = clock; }
});
hud.step.addEventListener('click', () => { cycle.step(lastCam ? lastCam.az : 0); lastInput = clock; });
hud.sound.addEventListener('click', () => {
  const on = sound.toggle();
  hud.sound.textContent = on ? 'Sound on' : 'Enable sound';
  hud.sound.setAttribute('aria-pressed', on);
});
const STEP_LABEL = { retire: 'Next', rest: 'Break', crack: 'Gather', fall: 'Gather', broken: 'Gather', gather: 'Mend', hold: 'Mend', mend: 'Finish' };
function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

// ---- size and resolution
let scale = SCALE.start;
function sizeCanvas() {
  const w = Math.round(canvas.clientWidth * DPR), h = Math.round(canvas.clientHeight * DPR);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

// ---- the frame
let lastTask = null, lastSig = '', lastKind = 'live', updMs = 0, lastCam = null, last = performance.now(), acc = 0, shadowVersion = -1, frameMs = 16, frames = 0;
function buildFrame(dt) {
  syncMeshes();
  const c = cameraNow(dt);
  const W = canvas.width, H = canvas.height;
  const w = Math.max(64, Math.round(W * scale)), h = Math.max(64, Math.round(H * scale));
  const proj = M.perspective(c.fov, W / H, 0.02, 4.0), view = M.lookAt(c.eye, c.tgt, [0, 1, 0]);
  lastCam = { ...c, proj, view };
  const objects = statics.slice();
  // bench bowls. While a bowl retires: it is lifted over to the bench in an arc, the bench bowls
  // slide along one place and the oldest leaves at the end; then the new bowl is set down.
  const ru = st.phase === 'retire' ? Math.min(1, st.t / TIMING.retire) : -1;
  const full = st.retired.length >= 3;
  const slide = ru < 0 || !full ? 0 : ease(clamp((ru - 0.1) / 0.5, 0, 1));
  const place = (bowl, x, y, z, turn, far) => {
    const e = cache.shelf.get(bowl);
    if (!e) return;
    // centre is in the bowl's own frame: model = place * turn * (shift by centre)
    const m = M.multiply(quat.toMat(quat.axisAngle([0, 1, 0], turn), [x, y, z]), translate(e.centre));
    objects.push({ mesh: e.mesh, model: m, centre: e.centre, mat: 0, far, seed: bowl.seed, glaze: glazeOf(bowl.seed), noShadow: far });
  };
  const benchY = BENCH.top + cycle.LIFT;
  st.retired.forEach((bowl, k) => {
    const slot = k + (3 - st.retired.length);
    const x = slot === 0 ? lerp(SHELF_X[0], -0.68, slide) : lerp(SHELF_X[slot], SHELF_X[slot - 1], slide);
    place(bowl, x, benchY, BENCH.z, turnOf(bowl.seed), true);
  });
  if (st.leaving) {
    const target = full ? 2 : st.retired.length;
    const u = ease(clamp(ru / 0.62, 0, 1));
    place(st.leaving, lerp(0, SHELF_X[target], u), lerp(cycle.LIFT, benchY, u) + Math.sin(Math.PI * u) * 0.045, lerp(0, BENCH.z, u), turnOf(st.leaving.seed) * u, u > 0.6);
  }
  if (cache.whole) {
    // a new bowl is set down on the board from a little above
    const drop = ru < 0 ? 0 : 0.028 * Math.pow(1 - clamp((ru - 0.6) / 0.4, 0, 1), 2.2);
    const hiddenNew = ru >= 0 && ru < 0.6;
    if (!hiddenNew) objects.push({ mesh: cache.whole.mesh, model: translate([cache.whole.centre[0], cache.whole.centre[1] + cycle.LIFT + drop, cache.whole.centre[2]]), centre: cache.whole.centre, mat: 0, seed: st.bowl.seed, glaze: glazeOf(st.bowl.seed), flow: 2 });
  } else {
    const dabs = cycle.dabs();
    for (const p of cycle.pieces()) {
      const e = cache.shards[p.i];
      if (!e) continue;
      objects.push({ mesh: e.mesh, model: p.model, centre: e.centre, mat: 0, seed: st.bowl.seed, glaze: glazeOf(st.bowl.seed), hidden: p.hidden, forceGold: p.gold ? 1 : 0, fillShow: st.fillShow, flow: st.flow, crack: st.crack, dabs: dabs ? dabs.buf : null, dabN: dabs ? dabs.n : 0 });
    }
  }
  const sv = st.version * 1000 + st.retired.length;
  const dirty = st.moving || shadowVersion !== sv || st.phase === 'mend';
  shadowVersion = sv;
  hud.step.textContent = (st.hands && (st.phase === 'broken' || st.phase === 'fall') ? 'Gather the rest' : st.phase === 'paint' ? 'Fill the rest' : STEP_LABEL[st.phase]) || 'Break';
  // the blow gathering under a press
  if (charge) {
    const k = clamp((performance.now() - charge.t0) / 1000 / CHARGE_FULL, 0, 1);
    hud.charge.classList.add('on'); hud.charge.classList.toggle('hard', k >= 1);
    hud.charge.style.transform = `scale(${(1 - 0.7 * k).toFixed(3)})`;
  } else hud.charge.classList.remove('on');
  canvas.classList.toggle('brush', st.phase === 'paint');
  canvas.classList.toggle('pieces', st.hands && (st.phase === 'broken' || st.phase === 'fall'));
  // the one hint line says what to do now
  let task = '';
  if (st.hands && (st.phase === 'fall' || st.phase === 'broken')) { const [n, of] = cycle.homeCount(); task = `Tap the pieces to set them back: ${n} of ${of}`; }
  else if (st.phase === 'paint') {
    const left = 1 - st.dabs.length / HANDS.maxDabs;
    task = `Brush the cracks with gold: ${Math.round(st.cover * 100)}%` + (left > 0 ? ` · lacquer left ${Math.round(left * 100)}%` : ' · no lacquer left');
  }
  else if (st.hands && (st.phase === 'hold' || st.phase === 'gather')) task = 'All the pieces are home';
  else if (st.hands && st.phase === 'mend') task = 'The lacquer runs into the rest of the cracks';
  if (task !== lastTask) { lastTask = task; hud.task.textContent = task; hud.task.hidden = !task; hud.hint.hidden = !!task; }
  return { w, h, cam: { view, proj, eye: c.eye, near: 0.02, far: 4.0, focus: c.focus, aperture: c.aperture }, objects, shadowsDirty: dirty, time: clock, debug: DEBUG, foot: cache.whole && ru < 0 ? [0, 0, FOOT_R, 1] : [0, 0, 0, 0] };
}
function signature() {
  const r = (a) => a.map((x) => x.toFixed(5)).join(',');
  const live = ['crack', 'fall', 'gather', 'mend', 'paint'].includes(st.phase) || st.moving || st.pending || !!charge;
  return [r(lastCam.eye), r(lastCam.tgt), lastCam.fov.toFixed(5), lastCam.focus.toFixed(4), lastCam.aperture.toFixed(2), st.version, st.phase, live ? clock : 0, st.retired.length, cache.shelf.size, canvas.width, canvas.height, macro > 0.001 && macro < 0.999 ? clock : 0].join('|');
}
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const turnOf = (seed) => 0.7 + seed * 2.1;
// each bowl has its own glaze, chosen by its seed: thin and thick colours
const GLAZES = [
  [[0.53, 0.62, 0.52], [0.17, 0.36, 0.29]],     // celadon
  [[0.55, 0.63, 0.64], [0.19, 0.35, 0.40]],     // blue celadon
  [[0.58, 0.58, 0.47], [0.30, 0.33, 0.20]],     // wood-ash, olive where it pools
  [[0.70, 0.67, 0.58], [0.47, 0.45, 0.36]],     // ivory
];
function glazeOf(seed) { const g = GLAZES[((seed * 2654435761) >>> 0) % 4]; return g; }
function translate(p) { const m = M.identity(); m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; return m; }

const STEP = 1 / 60;
function tick(now) {
  requestAnimationFrame(tick);
  sizeCanvas();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  // frame time, only between two ordinary frames (a still or a skipped frame says nothing)
  if (lastKind === 'live') frameMs = frameMs * 0.9 + dt * 1000 * 0.1;
  if (FIXED_T === null) {
    acc += dt;
    let n = 0;
    // idle: the camera turns slowly to and fro, like a turntable in a catalogue film
    if (clock - lastInput > TURN_WAIT && !drag && VIEW === 'front') {
      user.az += TURN_SPEED * turnDir * dt;
      if (Math.abs(user.az) > TURN_RANGE) turnDir = -Math.sign(user.az);
    }
    const u0 = performance.now();
    // the brush held still on the bowl: the lacquer pools
    st.pooling = painting && st.phase === 'paint' && performance.now() - stroke.still > 220;
    while (acc >= STEP && n++ < 4) { clock += STEP; cycle.update(STEP, { idle: clock - lastInput > 3.5 && !drag, viewAz: lastCam ? lastCam.az : 0 }); acc -= STEP; }
    updMs = updMs * 0.9 + (performance.now() - u0) * 0.1;
    if (acc > STEP) acc = 0;
    // background work: one step of making the bench bowls per frame
    if (shelfJob && clock > 0.6 && !st.moving) { if (shelfJob.next().done) shelfJob = null; }
    // adaptive resolution: keep the frame under about 20 ms
    if (++frames > 30) {
      if (frameMs > 22 && scale > SCALE.min) { scale = Math.max(SCALE.min, scale * 0.9); frames = 0; }
      else if (frameMs < 14 && scale < SCALE.max) { scale = Math.min(SCALE.max, scale * 1.06); frames = 0; }
    }
  }
  // what does not move is not drawn again: when the picture would be the same as the last one,
  // draw it once more at full size (a sharp still) and then nothing until something changes
  const f = buildFrame(dt);
  const sg = signature();
  if (sg !== lastSig) { R.draw(f); lastSig = sg; lastKind = 'live'; }
  else if (lastKind === 'live') { const keep = scale; scale = STILL_SCALE; R.draw(buildFrame(0)); scale = keep; lastKind = 'still'; }
  else lastKind = 'skip';
  if (hud.load) { hud.load.remove(); hud.load = null; document.body.classList.add('ready'); }
}

// ?t=<seconds>: run the bowl's life to that moment, then hold it
if (FIXED_T !== null) {
  while (shelfJob && !shelfJob.next().done);
  shelfJob = null;
  const n = Math.round(FIXED_T / STEP);
  for (let k = 0; k < n; k++) { clock += STEP; cycle.update(STEP, { idle: true, viewAz: 0 }); }
  scale = 1;
}
requestAnimationFrame(tick);

// test handles
// draw the current frame n times at a given scale and time it (GPU included)
window.__bench = async (s, n = 8) => {
  const keep = scale; scale = s;
  const f = buildFrame(0); f.shadowsDirty = true;
  R.draw(f); R.finish();
  const t0 = performance.now();
  for (let i = 0; i < n; i++) { R.draw(f); R.finish(); await new Promise((r) => setTimeout(r, 0)); }
  scale = keep;
  return +((performance.now() - t0) / n).toFixed(1);
};
window.__k = { build: () => buildFrame(0), get updMs() { return updMs; }, cycle, st, B, user, get scale() { return scale; }, set scale(v) { scale = v; }, get frameMs() { return frameMs; }, get cam() { return lastCam; }, pick, R, VIEWS };
