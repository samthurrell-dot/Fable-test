// src/main.js
// The page: start-up and the bake, the attract race, input, the camera, the HUD and the finish.
//
// URL controls:
//   ?t=12        run the attract race to 12 seconds and hold it there
//   ?view=books  camera: start, books, sugar, colander, slalom, jump, finish, wide, chase (default)
//   ?toy=2       follow this toy (0 beetle, 1 bird, 2 rocket, 3 duck)
//   ?scale=0.7   fix the drawing resolution as a share of full; ?stats=1 shows frame times
//   ?seed=3      attract race seed

import * as m4 from '../engine/mat4.js';
import { quat, v3 } from '../engine/rigid.js';
import { buildToys } from './toys.js';
import { buildProps, sugarGrains } from './props.js';
import { createRenderer } from './render.js';
import { createRace, SPRING, legPose } from './race.js';
import { CAMERAS, ground, COURSE, linePoint, lineDir, FEATURES, CYLINDERS } from './course.js';
import { createSound } from './sound.js';

const Q = new URLSearchParams(location.search);
const FIX_T = Q.has('t') ? parseFloat(Q.get('t')) : null;
const VIEW = Q.get('view') || 'chase';
const FOLLOW = Q.has('toy') ? parseInt(Q.get('toy'), 10) : null;
const FIX_SCALE = Q.has('scale') ? parseFloat(Q.get('scale')) : null;
const SHOW_STATS = Q.get('stats') === '1';
const LINEUP = Q.has('lineup');
const LINEUP_YAW = parseFloat(Q.get('yaw') || '0'), LINEUP_ORBIT = parseFloat(Q.get('orbit') || '0'), LINEUP_H = parseFloat(Q.get('h') || '0.05'), LINEUP_D = parseFloat(Q.get('d') || '0.45');
const SEED = Q.has('seed') ? parseInt(Q.get('seed'), 10) : 4;

const FOV = 30 * Math.PI / 180;     // a short telephoto, as a macro photographer would use
const APERTURE = 16;                // pixels of blur (at 1080 lines) for something far behind the focus
const ATTRACT_SHOT = 4.6;           // seconds per shot in the attract mode
const TARGET_MS = 22, SMOOTH_MS = 16.5;

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const isPhone = Math.min(screen.width, screen.height) < 600 && matchMedia('(pointer: coarse)').matches;

let toys, renderer, race, sound = createSound();
let mode = 'attract', selected = 0, holdKey = false, holdPointer = false, solo = false;
// the time trial: your best run with each toy is kept in the browser and raced as a ghost
let ghost = null, rec = null, recAcc = 0, perfectGlow = 0;
const GHOST_KEY = (id) => `windup-derby-ghost-${id}`;
const GF = 10;   // numbers per ghost frame: progress, x, y, z, qx, qy, qz, qw, wheel turn, key turn
function loadGhost(id) { try { const g = JSON.parse(localStorage.getItem(GHOST_KEY(id)) || 'null'); return g && g.f && g.f.length >= GF * 10 ? g : null; } catch (e) { return null; } }
function saveGhost(id, g) { try { localStorage.setItem(GHOST_KEY(id), JSON.stringify(g)); } catch (e) {} }
const fmt = (t) => t.toFixed(2) + ' s';
let renderScale = FIX_SCALE || (isPhone ? 0.6 : 0.85);
let cam = { eye: [-0.6, 0.08, -0.7], at: [-0.3, 0.01, -0.4], focus: 0.3 };
let photoPending = false, resultsAt = Infinity;
// after the winner's photo: if you are still racing, the race goes on until you finish (or 25 s)
function afterWinner() {
  const p = race.racers.find((r) => r.isPlayer);
  if (!p || p.finished) { showResults(); return; }
  const w = race.racers[race.finishOrder[0]];
  toast(`${w.toy.name} wins! Finish the race`, 2.0);
  resultsAt = race.time + 25;
}
let shotTime = 0, shotIndex = 0, attractShots = ['chase', 'books', 'chase', 'colander', 'slalom', 'chase', 'jump', 'sugar'];
let toastTimer = 0, flash = 0, sepia = 0, slowmo = 1, finishFreeze = 0, shake = 0;
let lastCount = 4, resultsShown = false, idle = 0, photoTaken = false;

function toast(text, seconds = 1.3) { $('toast').textContent = text; $('toast').classList.add('show'); toastTimer = seconds; }

let bakeStart = 0;
async function start() {
  try {
    toys = buildToys();
    const props = buildProps();
    const dust = new Float32Array(500 * 4);
    for (let i = 0; i < 500; i++) dust.set([(Math.random() - 0.5) * 2.2, 0.005 + Math.random() * 0.32, -0.75 + Math.random() * 1.6, Math.random()], i * 4);
    renderer = createRenderer(canvas, { toys, props, sugar: sugarGrains(isPhone ? 1800 : 3600), dust });
    bakeStart = performance.now();
    const steps = renderer.bakeSteps();
    for (;;) {
      const r = steps.next();
      $('loading').textContent = r.done ? '' : `Laying out the table… ${Math.round((r.value || 0) * 100)}%`;
      if (r.done) break;
      await new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = () => res(); ch.port2.postMessage(0); });
    }
  } catch (e) {
    console.error(e);
    $('error').hidden = false;
    $('error').textContent = 'This needs a browser with WebGL 2 and float render targets. ' + e.message;
    return;
  }
  $('loading').hidden = true;
  window.__bakeMs = performance.now() - bakeStart;
  newAttract();
  updatePick();
  if (LINEUP) {
    race.racers.forEach((r, i) => { r.body.pos = [-0.22 + i * 0.11, -r.toy.ground + 0.0003, 0.02]; r.body.q = quat.axisAngle([0, 1, 0], LINEUP_YAW); r.wheelSpin = r.wheelSpin.map(() => 0); if (r.toy.legs) r.legs = legPose(r.toy, 0.8); });
    cam.eye = [-0.06 + Math.sin(LINEUP_ORBIT) * LINEUP_D, LINEUP_H, 0.02 - Math.cos(LINEUP_ORBIT) * LINEUP_D]; cam.focus = LINEUP_D; cam.at = [-0.06, 0.018, 0.02];
  }
  if (FIX_T != null) { race.step(FIX_T); for (let i = 0; i < 30; i++) cameraUpdate(0.1, FIX_T); }
  document.body.classList.add('ready');
  requestAnimationFrame(loop);
}

function newAttract() {
  mode = 'attract';
  race = createRace(toys, { seed: SEED + Math.floor(Math.random() * 1000) * (FIX_T == null ? 1 : 0) });
  document.body.classList.remove('racing', 'results');
  shotTime = 0; shotIndex = 0; attractName = null; lastCount = 4; resultsShown = false; photoTaken = false; slowmo = 1; sepia = 0;
}
function newRace(trial = solo) {
  mode = 'race'; solo = trial;
  race = createRace(toys, { seed: Math.floor(Math.random() * 1e6), player: selected, solo });
  ghost = solo ? loadGhost(toys[selected].id) : null;
  rec = solo ? [] : null; recAcc = 0;
  $('best').hidden = true;
  document.body.classList.add('racing');
  document.body.classList.remove('results');
  lastCount = 4; resultsShown = false; photoTaken = false; slowmo = 1; sepia = 0; finishFreeze = 0; resultsAt = Infinity;
  $('status').textContent = '';
}

function updatePick() {
  const t = toys[selected], g = loadGhost(t.id);
  $('pick').innerHTML = `${t.name} <small>${t.label}</small><span class="good">+ ${t.traits.good}</span><span class="bad">− ${t.traits.bad}</span>` +
    (g ? `<span class="best">Best time trial ${fmt(g.time)}</span>` : '');
}

// ---------------------------------------------------------------- input
function press(trial) {
  idle = 0;
  if (mode === 'attract') newRace(!!trial);
  else if (mode === 'results') newRace(trial ?? solo);
}
function holdChanged() {
  const on = holdKey || holdPointer;
  if (race && race.racers.some((r) => r.isPlayer)) race.setHold(race.racers.find((r) => r.isPlayer).index, on);
}
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault(); press(); holdKey = true; holdChanged();
  } else if (mode === 'attract' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    selected = (selected + (e.code === 'ArrowLeft' ? 3 : 1)) % 4; updatePick(); idle = 0;
  } else if (e.code === 'KeyT' && mode !== 'race') { press(true); }
  else if (e.code === 'KeyR' && mode !== 'attract') newRace();
});
addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowUp' || e.code === 'KeyW') { holdKey = false; holdChanged(); } });
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); press(); holdPointer = true; holdChanged(); });
const up = () => { holdPointer = false; holdChanged(); };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
$('results').addEventListener('pointerdown', (e) => { e.preventDefault(); press(); holdPointer = true; holdChanged(); });
$('results').addEventListener('pointerup', up);
$('prev').addEventListener('click', () => { selected = (selected + 3) % 4; updatePick(); idle = 0; });
$('next').addEventListener('click', () => { selected = (selected + 1) % 4; updatePick(); idle = 0; });
$('go').addEventListener('click', () => { press(false); });
$('trial').addEventListener('click', () => { press(true); });
$('sound').addEventListener('click', () => {
  if (sound.on) { sound.stop(); $('sound').textContent = 'Enable sound'; $('sound').setAttribute('aria-pressed', 'false'); }
  else { sound.start(); $('sound').textContent = 'Sound on'; $('sound').setAttribute('aria-pressed', 'true'); }
});
addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- camera
function smoothTo(cur, target, k) { for (let i = 0; i < 3; i++) cur[i] += (target[i] - cur[i]) * k; }
function followIndex() {
  if (FOLLOW != null) return FOLLOW;
  const p = race.racers.find((r) => r.isPlayer);
  if (p) return p.index;
  return race.leader().index;
}
function chaseShot(r, close) {
  const b = r.body;
  const f = quat.rot(b.q, [1, 0, 0]);
  const fl = Math.hypot(f[0], f[2]) || 1;
  const fx = f[0] / fl, fz = f[2] / fl;
  // behind and to the outside of the bend, low
  const side = 0.5;
  const ang = Math.atan2(fz, fx) + Math.PI + side;
  const dist = (close ? 0.14 : 0.2) * (innerWidth < innerHeight ? 1.45 : 1);
  const gy = ground(b.pos[0], b.pos[2]).h;
  const eye = [b.pos[0] + Math.cos(ang) * dist, gy + (close ? 0.04 : 0.052), b.pos[2] + Math.sin(ang) * dist];
  const g2 = ground(eye[0], eye[2]).h;
  eye[1] = Math.max(eye[1], g2 + 0.018);
  // keep the toy in sight: if a ramp, a book or a pot stands between lens and toy, rise over it
  const ty = b.pos[1] + 0.008;
  for (let k = 1; k <= 8; k++) {
    const t = k / 8, px = b.pos[0] + (eye[0] - b.pos[0]) * t, pz = b.pos[2] + (eye[2] - b.pos[2]) * t;
    let h = ground(px, pz).h + 0.008;
    for (const c of CYLINDERS) if (Math.hypot(px - c.x, pz - c.z) < c.r + 0.008) h = Math.max(h, c.h + 0.01);
    const lineY = ty + (eye[1] - ty) * t;
    if (lineY < h) eye[1] = Math.max(eye[1], ty + (h - ty) / t);
  }
  const at = [b.pos[0] + fx * 0.05, b.pos[1] + 0.004, b.pos[2] + fz * 0.05];
  return { eye, at, focusOn: b.pos };
}
function featureShot(name) {
  const c = CAMERAS[name];
  // focus on whichever toy is nearest the place the camera looks at
  let best = null, bd = 1e9;
  for (const r of race.active) { const d = Math.hypot(r.body.pos[0] - c.at[0], r.body.pos[2] - c.at[2]); if (d < bd) { bd = d; best = r; } }
  const near = bd < 0.3;
  const at = c.at.slice();
  // a tall phone screen sees less across: step back along the line of sight
  const eye = c.eye.slice();
  if (innerWidth < innerHeight && name !== 'wide') { const k = 1.55; for (let i = 0; i < 3; i++) eye[i] = at[i] + (eye[i] - at[i]) * k; eye[1] += 0.015; }
  if (near && name !== 'wide') { const k = 0.6 * (1 - bd / 0.3); for (let i = 0; i < 3; i++) at[i] += (best.body.pos[i] - at[i]) * k; }
  return { eye, at, focusOn: near ? best.body.pos : c.at };
}
// attract mode: cut to a set-piece camera when a toy is about to pass it, otherwise ride with a toy
let attractName = null, lastFeature = null;
function pickAttractShot() {
  if (shotIndex % 2 === 1) {
    let best = null, bd = 0.42;
    for (const name of ['books', 'sugar', 'colander', 'slalom', 'jump', 'seesaw', 'start']) {
      if (name === lastFeature) continue;
      const c = CAMERAS[name];
      for (const r of race.active) {
        // look a little ahead of the toy: where will it be in a second or two?
        const ahead = [r.body.pos[0] + r.body.v[0] * 1.2, r.body.pos[2] + r.body.v[2] * 1.2];
        const d = Math.hypot(ahead[0] - c.at[0], ahead[1] - c.at[2]);
        if (d < bd) { bd = d; best = name; }
      }
    }
    if (best) { lastFeature = best; return best; }
  }
  return 'chase';
}
function cameraUpdate(dt, t) {
  let shot;
  const fi = followIndex();
  const r = race.racers[fi];
  if (VIEW !== 'chase') shot = featureShot(VIEW);
  else if (mode === 'attract') {
    shotTime += dt;
    if (shotTime > ATTRACT_SHOT || !attractName) { shotTime = 0; shotIndex++; attractName = pickAttractShot(); }
    shot = attractName === 'chase' ? chaseShot(race.racers[shotIndex % 4], false) : featureShot(attractName);
  } else if (finishFreeze > 0 || (race.phase === 'race' && nearFinish())) {
    shot = featureShot('finish');
    shot.focusOn = [linePoint(0)[0], 0.01, linePoint(0)[1]];
  } else shot = chaseShot(r, r.isPlayer && r.holding);
  const cut = mode === 'attract' && shotTime < dt * 1.5;
  const k = cut ? 1 : 1 - Math.exp(-dt * 5);
  smoothTo(cam.eye, shot.eye, k); smoothTo(cam.at, shot.at, cut ? 1 : 1 - Math.exp(-dt * 8));
  const fd = Math.hypot(shot.focusOn[0] - cam.eye[0], shot.focusOn[1] - cam.eye[1], shot.focusOn[2] - cam.eye[2]);
  cam.focus += (fd - cam.focus) * (cut ? 1 : 1 - Math.exp(-dt * 10));
}
function nearFinish() {
  if (mode !== 'race') return false;
  const L = race.L;
  return race.active.some((r) => !r.finished && (race.finishOrder.length === 0 || r.isPlayer) && r.progress > COURSE.laps * L - 0.22) && !race.active.every((r) => r.finished);
}

// ---------------------------------------------------------------- HUD
const ordinal = (n) => ['1st', '2nd', '3rd', '4th'][n - 1];
function hud() {
  const p = race.racers.find((r) => r.isPlayer);
  if (!p) { $('status').textContent = mode === 'attract' ? '' : ''; return; }
  const st = race.standings();
  const place = st.indexOf(p) + 1;
  if (solo) {
    const t = race.phase === 'grid' ? 0 : p.finished ? p.finishTime : race.time - race.startTime;
    let ahead = '';
    if (ghost && race.phase !== 'grid' && !p.finished) {
      // when did the ghost reach the place you are now? the difference is how far ahead you are
      const f = ghost.f, n = f.length / GF;
      let lo = 0, hi = n - 1;
      if (p.progress <= f[(n - 1) * GF]) {
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid * GF] < p.progress) lo = mid; else hi = mid; }
        const d = t - hi / 30;
        ahead = Math.abs(d) < 0.05 ? ' · level with your ghost' : ` · ${d < 0 ? 'ahead of' : 'behind'} your ghost by ${Math.abs(d).toFixed(1)} s`;
      }
    }
    $('status').textContent = race.phase === 'grid' ? `Time trial · ${p.toy.name} · wind up before the bell` + (ghost ? ` · ghost: ${fmt(ghost.time)}` : '')
      : p.finished ? `Time trial · ${fmt(p.finishTime)}` : `Lap ${Math.min(p.lap + 1, COURSE.laps)} of ${COURSE.laps} · ${t.toFixed(1)} s${ahead}`;
  } else if (race.phase === 'grid') $('status').textContent = `${p.toy.name} on the grid · wind up before the bell`;
  else if (p.finished) $('status').textContent = `${p.toy.name} finished ${ordinal(p.place)}`;
  else $('status').textContent = `Lap ${Math.min(p.lap + 1, COURSE.laps)} of ${COURSE.laps} · ${ordinal(place)}`;
  // gauge: 0..1.15 across the arc, red past full
  const arc = (a0, a1) => {
    const pt = (a) => { const t = Math.PI * (1 - a / 1.15); return [66 + Math.cos(t) * 52, 80 - Math.sin(t) * 52]; };
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
    return a1 - a0 < 0.001 ? '' : `M${x0.toFixed(1)} ${y0.toFixed(1)} A52 52 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };
  $('gaugeTight').setAttribute('d', arc(1.0, 1.15));
  const arcR = (a0, a1, r) => {
    const pt = (a) => { const t = Math.PI * (1 - a / 1.15); return [66 + Math.cos(t) * r, 80 - Math.sin(t) * r]; };
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
    return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };
  $('gaugeSweet').setAttribute('d', arcR(SPRING.sweet[0], SPRING.sweet[1], 59));
  $('gauge').classList.toggle('perfect', perfectGlow > 0 || (p.holding && p.wind >= SPRING.sweet[0] && p.wind <= SPRING.sweet[1]));
  $('gaugeFill').setAttribute('d', arc(0, Math.min(p.wind, 1.0)));
  const t = Math.PI * (1 - Math.min(p.wind, 1.15) / 1.15) + (p.tight > 0 ? (Math.random() - 0.5) * 0.12 : 0);
  $('needle').setAttribute('x2', (66 + Math.cos(t) * 46).toFixed(1));
  $('needle').setAttribute('y2', (80 - Math.sin(t) * 46).toFixed(1));
}

function showResults() {
  resultsShown = true;
  idle = 0;   // the card stays up for 30 s from now, however long since the last press
  mode = 'results';
  document.body.classList.remove('racing');
  document.body.classList.add('results');
  const st = race.standings();
  $('order').innerHTML = st.map((r) => `<li class="${r.isPlayer ? 'you' : ''}">${r.toy.name}${r.isPlayer ? ' (you)' : ''}<span>${r.finished ? r.finishTime.toFixed(2) + ' s' : 'still going'}</span></li>`).join('');
  const p = race.racers.find((r) => r.isPlayer);
  if (solo && p && p.finished) {
    const old = loadGhost(p.toy.id);
    if (!old || p.finishTime < old.time) {
      saveGhost(p.toy.id, { time: p.finishTime, f: rec.map((v) => Math.round(v * 1e4) / 1e4) });
      $('best').textContent = old ? `New best for ${p.toy.name}, ${(old.time - p.finishTime).toFixed(2)} s quicker. That is your ghost now.` : `Your first time trial with ${p.toy.name}. Race it again to beat your ghost.`;
    } else $('best').textContent = `Your ghost is still ${(p.finishTime - old.time).toFixed(2)} s quicker (${fmt(old.time)}).`;
    $('best').hidden = false;
    updatePick();
  }
  if (p) sound.event({ type: 'place', place: p.place || 4 });
}

// ---------------------------------------------------------------- loop
let lastT = performance.now(), simT = 0, frameMs = 16, statsAcc = 0, statsN = 0;
function loop(now) { requestAnimationFrame(loop); frame(now); }
function frame(now) {
  const realDt = Math.max(0, Math.min(0.05, (now - lastT) / 1000));   // never negative: frame times can arrive out of order
  lastT = now;
  const frozen = FIX_T != null || LINEUP;
  let dt = frozen ? 0 : realDt;
  idle += realDt;

  // slow motion at the line
  const wantSlow = nearFinish() ? 0.3 : 1;
  slowmo += (wantSlow - slowmo) * Math.min(1, realDt * 6);
  if (finishFreeze > 0) { finishFreeze -= realDt; dt *= 0.0; if (finishFreeze <= 0 && !resultsShown) afterWinner(); }
  const simDt = dt * slowmo;
  if (simDt > 0) race.step(simDt);
  simT += simDt;

  // countdown bell
  if (race.phase === 'grid') {
    const n = Math.ceil(race.countdown);
    if (n < lastCount && n >= 1) { lastCount = n; if (mode === 'race') { toast(String(n), 0.7); sound.event({ type: 'count' }); } }
  }
  // events
  const fi = followIndex();
  const nearOf = (r) => { const d = Math.hypot(r.body.pos[0] - cam.eye[0], r.body.pos[2] - cam.eye[2]); return Math.max(0, Math.min(1, 0.25 / (d + 0.05))); };
  for (const e of race.events) {
    const r = race.racers[e.racer];
    const near = r ? nearOf(r) : 1;
    if (e.type === 'go') { if (mode === 'race') { toast('Go!', 0.9); sound.event({ type: 'count', last: true }); } continue; }
    if (e.type === 'click' && r && !r.isPlayer && near < 0.4) continue;
    if (e.type === 'seesaw') { const d = Math.hypot(e.x - cam.eye[0], e.z - cam.eye[2]); sound.event(e, Math.max(0, Math.min(1, 0.25 / (d + 0.05)))); shake = Math.max(shake, 0.3 * e.strength * (d < 0.4 ? 1 : 0)); continue; }
    sound.event(e, near);
    if (r && r.isPlayer) {
      if (e.type === 'slip') { toast('The spring slipped!', 1.4); shake = 1; }
      if (e.type === 'rundown') toast('Run down: hold to wind', 1.6);
      if (e.type === 'lap' && e.lap === COURSE.laps - 1) toast('Last lap', 1.2);
      if (e.type === 'bump') shake = Math.max(shake, Math.min(1, e.strength) * 0.6);
      if (e.type === 'hand') toast('Back on its feet', 1.0);
      if (e.type === 'flick') toast('A flick to free it', 0.8);
      if (e.type === 'perfect') { toast('Perfect wind!', 1.0); perfectGlow = 0.9; }
    }
    if (e.type === 'finish' && mode === 'race' && photoTaken && r && r.isPlayer && !resultsShown) {
      toast(`You finished ${ordinal(e.place)}`, 1.6); sound.event({ type: 'lap' }); resultsAt = Math.min(resultsAt, race.time + 1.6);
    }
    if (e.type === 'finish' && mode === 'race' && !photoTaken) {
      photoTaken = true;
      photoPending = true; sepia = 1; finishFreeze = 2.4;
      sound.event({ type: 'shutter' });
      setTimeout(() => sound.event({ type: 'fanfare' }), 250);
    }
  }
  race.events.length = 0;
  sound.update(simDt, race.active, nearOf);
  if (mode === 'results' && idle > 30) newAttract();
  if (mode === 'race' && race.active.every((r) => r.finished) && !resultsShown && finishFreeze <= 0) showResults();
  // record the time-trial run for the ghost, 30 frames a second of race time
  if (rec && race.phase === 'race') {
    const p = race.racers[selected];
    recAcc += simDt;
    while (recAcc >= 1 / 30 && !p.finished) { recAcc -= 1 / 30; rec.push(p.progress, ...p.body.pos, ...p.body.q, p.wheelSpin[0] || 0, p.keyAngle); }
  }
  perfectGlow = Math.max(0, perfectGlow - realDt);
  if (mode === 'race' && !resultsShown && finishFreeze <= 0 && race.time >= resultsAt) showResults();
  if (mode === 'race' && !resultsShown && race.time > 240) showResults();

  if (!LINEUP) cameraUpdate(Math.max(realDt, 1e-4) * (frozen ? 0 : 1) || 0, simT);
  if (photoPending) {
    // the photo is always from the finish camera, sharp on the winner at the tape
    const f = featureShot('finish'), w = race.racers[race.finishOrder[0]];
    cam.eye = [w.body.pos[0] + 0.03, 0.026, f.at[2] - 0.2]; cam.at = [w.body.pos[0] + 0.012, 0.016, f.at[2]];
    cam.focus = Math.hypot(w.body.pos[0] - cam.eye[0], w.body.pos[1] - cam.eye[1], w.body.pos[2] - cam.eye[2]);
  }
  toastTimer -= realDt; if (toastTimer <= 0) $('toast').classList.remove('show');
  flash = Math.max(0, flash - realDt * 2.2);
  if (finishFreeze <= 0 && mode !== 'results') sepia = Math.max(0, sepia - realDt * 2);
  shake = Math.max(0, shake - realDt * 3);
  hud();

  // draw
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const w = Math.max(320, Math.round(cw * renderScale)) & ~1, h = Math.max(200, Math.round(ch * renderScale)) & ~1;
  const aspect = cw / ch;
  const fov = aspect < 1 ? FOV * 1.5 : FOV;
  const proj = m4.perspective(fov, aspect, 0.004, 12);
  const sh = shake * 0.0012;
  const eye = [cam.eye[0] + (Math.random() - 0.5) * sh, cam.eye[1] + (Math.random() - 0.5) * sh, cam.eye[2] + (Math.random() - 0.5) * sh];
  const view = m4.lookAt(eye, cam.at, [0, 1, 0]);
  const t0 = performance.now();
  renderer.render({
    width: w, height: h, view, proj, eye, near: 0.004, far: 12, focus: Math.max(0.03, cam.focus), aperture: APERTURE * (aspect < 1 ? 0.8 : 1),
    ghost: ghostState(),
    toys: race.active.map((r) => ({ index: r.index, toy: r.toy, pos: r.body.pos, q: r.body.q, wheelSpin: r.wheelSpin, steer: r.steer, keyAngle: r.keyAngle, legs: r.legs, wobble: 1 })),
    time: simT, exposure: 1.0, flash: flash * 0.8, sepia: sepia * 0.85, grain: 0.03, msaa: renderScale > 0.7 ? 4 : 0,
  });
  // the photo for the result card: grabbed the moment the leader crosses
  // (taken before the flash goes off, so the print is not bleached)
  if (photoPending) {
    $('photo').src = canvas.toDataURL('image/jpeg', 0.82);
    photoPending = false; flash = 1;
  }

  // resolution follows the frame time
  const ms = performance.now() - t0 + (now - t0 > 0 ? 0 : 0);
  frameMs = frameMs * 0.92 + realDt * 1000 * 0.08;
  if (!FIX_SCALE && !frozen) {
    if (frameMs > TARGET_MS && renderScale > 0.45) renderScale = Math.max(0.45, renderScale - 0.02);
    else if (frameMs < SMOOTH_MS && renderScale < (isPhone ? 0.75 : 1)) renderScale = Math.min(isPhone ? 0.75 : 1, renderScale + 0.005);
  }
  if (SHOW_STATS) { $('stats').hidden = false; $('stats').textContent = `${frameMs.toFixed(1)} ms · scale ${renderScale.toFixed(2)} · ${w}×${h}`; }
}

// where the ghost is now: its frame at this moment of race time (before the bell, at the start)
function ghostState() {
  if (!ghost || mode !== 'race') return null;
  const f = ghost.f, n = f.length / GF;
  const t = race.phase === 'grid' ? 0 : (race.time - race.startTime) * 30;
  if (t >= n - 1) return null;            // the ghost has finished and left the table
  const i = Math.floor(t), k = t - i, a = i * GF, b = Math.min(n - 1, i + 1) * GF;
  const L = (o) => f[a + o] + (f[b + o] - f[a + o]) * k;
  const toy = toys[selected];
  const q = [L(4), L(5), L(6), L(7)], ql = Math.hypot(...q) || 1;
  const spin = L(8);
  return { index: selected, toy, pos: [L(1), L(2), L(3)], q: q.map((v) => v / ql), wheelSpin: toy.wheels.map(() => spin), steer: 0, keyAngle: L(9), legs: toy.legs ? legPose(toy, spin) : null };
}
// a frame-time check that does not trust the live loop (hidden panes throttle it)
window.__bench = (n = 20) => {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) { lastT = performance.now(); frame(performance.now()); renderer.finish(); }
  return (performance.now() - t0) / n;
};
// run the real game loop at 60 steps a second of game time, however slow the page is (for tests)
window.__pump = (seconds = 1) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) { const now = performance.now(); lastT = now - 1000 / 60; frame(now); }
  return { mode, phase: race.phase, finishOrder: race.finishOrder.slice(), toast: $('toast').textContent, flash, sepia, finishFreeze, slowmo, scale: renderScale };
};
window.__race = () => race;
window.__ghost = () => ghostState();
window.__cam = cam;

start();
// a fresh bots-only race for the bench: __sim(seed, seconds) -> progress log
window.__sim = (seed = 1, seconds = 120) => {
  const r = createRace(toys, { seed });
  const log = [];
  for (let t = 0; t < seconds; t += 0.5) {
    r.step(0.5);
    const ev = r.events.splice(0);
    const hands = ev.filter((e) => e.type === 'hand').map((e) => e.racer);
    if (Math.round(t * 2) % 16 === 15) log.push(`${(t + 0.5).toFixed(0)}s ` + r.racers.map((x) => `${x.progress.toFixed(2)}${x.finished ? 'F' : ''} w${x.wind.toFixed(2)} ${x.groundTag}`).join(' | ') + (hands.length ? ' hands ' + hands : ''));
    if (r.finishOrder.length === 4) break;
  }
  return { order: r.finishOrder, times: r.racers.map((x) => x.finishTime.toFixed(1)), log };
};
