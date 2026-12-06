// src/main.js
// The thermostat: the dial, the year that turns by itself when nobody touches it, the LCD world,
// the secrets, the camera and the frame budget.
//   ?t=<seconds>   freeze at that moment of the year (no input, LCD settled)
//   ?temp=<0..40>  hold the dial at that temperature
//   ?view=front|angle|close
//   ?secret=<id>   show a secret (for stills)
import { createLCD } from '../engine/lcd.js';
import { SEGMENTS, GAUGE, drawPrint } from './art.js';
import { segmentsOn, SECRETS, TICK, POKE_STEPS, secretLen } from './world.js';
import { createRenderer } from './render.js';
import { DEVICE } from './shaders.js';
import { createSound } from './sound.js';

const q = new URLSearchParams(location.search);
const FIXED_T = q.has('t') ? parseFloat(q.get('t')) : null;
const FIXED_TEMP = q.has('temp') ? Math.max(0, Math.min(40, parseFloat(q.get('temp')))) : null;
const VIEW = q.get('view') || 'front';
const FORCE_SECRET = q.get('secret');
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;

// ---- timings and feel
const YEAR = 64;               // seconds for the idle dial to go round the year (0 -> 40 -> 0)
const IDLE_WAIT = 6;           // seconds of no input before the year turns by itself again
const SET_SHOW = 3;            // SET blinks this long after a turn
const SNAP_TIME = 2.0;         // 40 -> 0 within this many seconds: the cold snap
const DEG_PER_TURN = 40 / ((GAUGE.sweep * Math.PI) / 180);   // degrees C per radian of ring

const VIEWS = {
  front: { yaw: -9, pitch: 6, target: [0, 0, 0.15], radius: 1.18, fov: 24 },
  angle: { yaw: -40, pitch: 17, target: [0.05, 0, 0.15], radius: 1.2, fov: 24 },
  close: { yaw: -6, pitch: 5, target: [0.0, 0.06, 0.26], radius: 0.56, fov: 24 },
};
const KEY = normalize([-0.55, 0.62, 0.56]);

function normalize(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---- set up
const canvas = document.getElementById('c');
const R = createRenderer(canvas);
const lcd = createLCD({ segments: SEGMENTS, units: 1000, res: PHONE ? 1024 : 1536 });
R.upload('ghost', lcd.ghost);
{
  const size = PHONE ? 1024 : 1536;
  const pc = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
  drawPrint(pc.getContext('2d'), size, { faceR: DEVICE.ringIn, lcdR: DEVICE.lcdR });
  R.upload('print', pc);
}
const sound = createSound();

// ---- the dial
const dial = {
  T: 12, target: 12, vel: 0,       // degrees C (continuous), where it is heading, speed
  d: 12, trend: 1,                 // whole degrees shown, which way it last went
  user: false, lastInput: -1e9, setUntil: -1e9,
  phase: 0,                        // idle year phase (radians)
  secret: null, secretStart: 0, last40: -1e9, snapUntil: -1e9, coast: 0,
  hogAwake: false, rainAt: -1e9, rainFor: 0,   // the hedgehog woken this year; when it last rained properly, and how long this rain has lasted
};
const yearT = (ph) => 20 - 20 * Math.cos(ph);
// start the year just into spring, rising
dial.phase = Math.acos((20 - 9) / 20);
dial.T = dial.target = yearT(dial.phase); dial.d = Math.round(dial.T);

// (a new key: the secrets became puzzles in round 7, and the old finds were for other things)
const found = new Set(JSON.parse(localStorage.getItem('thermostat-secrets-2') || '[]').filter((id) => SECRETS.some((s) => s.id === id)));

// ---- camera
const cam = { yaw: VIEWS[VIEW]?.yaw ?? -9, pitch: VIEWS[VIEW]?.pitch ?? 6, px: 0, py: 0, ppx: 0, ppy: 0, tx: 0, ty: 0 };
// the phone's tilt, from where it was held at first; the rest position drifts slowly to how it is
// held now, so a tilt is felt but a new way of holding it settles back to the middle
const tilt = { b: 0, g: 0, b0: null, g0: null, asked: false };
addEventListener('deviceorientation', (e) => {
  if (e.beta == null || e.gamma == null) return;
  tilt.b = e.beta; tilt.g = e.gamma;
  if (tilt.b0 === null) { tilt.b0 = e.beta; tilt.g0 = e.gamma; }
});
function askTilt() {
  // iPhones ask first, and only from a tap
  if (tilt.asked) return; tilt.asked = true;
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') D.requestPermission().catch(() => {});
}
function camera(aspect) {
  const v = VIEWS[VIEW] || VIEWS.front;
  const fov = (v.fov * Math.PI) / 180, tanHalf = Math.tan(fov / 2);
  const fit = aspect < 1 ? 1.1 * aspect : 0.84;      // share of the short side the device fills
  const D = v.radius / (tanHalf * fit);
  // the pointer moves the view a little; tilting a phone moves it more, as you would tilt a real
  // LCD to see its colours shift
  const yaw = ((v.yaw + cam.ppx * 2.4 + cam.tx * 14) * Math.PI) / 180, pitch = ((v.pitch - cam.ppy * 1.8 - cam.ty * 10) * Math.PI) / 180;
  const t = v.target;
  const pos = [t[0] + D * Math.sin(yaw) * Math.cos(pitch), t[1] + D * Math.sin(pitch), t[2] + D * Math.cos(yaw) * Math.cos(pitch)];
  const z = normalize([t[0] - pos[0], t[1] - pos[1], t[2] - pos[2]]);
  const x = normalize(cross(z, [0, 1, 0])), y = cross(x, z);
  return { pos, x, y, z, tanHalf, aspect };
}
function project(c, p) {
  const v = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
  const X = v[0] * c.x[0] + v[1] * c.x[1] + v[2] * c.x[2], Y = v[0] * c.y[0] + v[1] * c.y[1] + v[2] * c.y[2], Z = v[0] * c.z[0] + v[1] * c.z[1] + v[2] * c.z[2];
  const nx = X / (Z * c.tanHalf * c.aspect), ny = Y / (Z * c.tanHalf);
  return [(nx * 0.5 + 0.5) * innerWidth, (0.5 - ny * 0.5) * innerHeight];
}

// ---- the little world under a tap: the LCD lies flat in the face, so a ray from the eye meets it
// at FACE_Z; the boxes of a few segments in LCD units say what is where
// [what a tap there pokes, its segments, padding (LCD units), only while one of them is on]
const ZONES = {
  house: ['house', ['house-walls', 'house-roof', 'house-chimney', 'house-door'], 18],
  door: ['house', ['house-door'], 0],   // (the door on its own: the bird on the roof and the person in front take the rest)
  tree: ['tree', ['tree-branches', 'tree-trunk'], 18],
  pond: ['pond', ['pond'], 18],
  person: ['person', ['person-head', 'person-body', 'person-legs'], 34],
  sky: ['sky', ['sun', 'cloud-rain', 'cloud-snow'], 18],
  sun: ['sky', ['sun'], 14, true],   // (its own small area, so a tap on the sun beats the birds round it)
  snowman: ['snowman', ['snow-base', 'snow-middle', 'snow-head', 'snow-hat'], 16, true],
  skater: ['skater', ['skater-1', 'skater-2', 'skater-3', 'skater-4', 'figure-eight'], 10, true],
  hedgehog: ['hedgehog', ['hedgehog'], 12, true],
  frog: ['frog', ['frog'], 8, true],
  ducks: ['ducks', ['duck-1', 'duck-2'], 14, true],
  geese: ['flock', ['geese-1', 'geese-2'], 22, true],
  swallows: ['flock', ['swallow-1', 'swallow-2', 'swallow-3'], 22, true],
  birdRoof: ['bird', ['bird-roof'], 20, true],
  birdChimney: ['bird', ['bird-chimney'], 20, true],
  birdHill: ['bird', ['bird-hill'], 20, true],
};
// a finger is wider than a cursor: a tap this close to a small thing still finds it (CSS px)
const FINGER = PHONE ? 22 : 8;
const zoneBox = {};
for (const [z, [, names, pad]] of Object.entries(ZONES)) {
  const kk = lcd.res / lcd.units, b = [1e9, 1e9, -1e9, -1e9];
  for (const n of names) { const st = lcd.stamps[lcd.index(n)]; if (!st) continue; b[0] = Math.min(b[0], st.x / kk); b[1] = Math.min(b[1], st.y / kk); b[2] = Math.max(b[2], (st.x + st.w) / kk); b[3] = Math.max(b[3], (st.y + st.h) / kk); }
  const p = pad;
  zoneBox[z] = [b[0] - p, b[1] - p, b[2] + p, b[3] + p];
}
const lit = (n) => lcd.target[lcd.index(n)] > 0;
function sceneAt(sx, sy) {
  const c = camera(innerWidth / innerHeight);
  const nx = (sx / innerWidth) * 2 - 1, ny = 1 - (sy / innerHeight) * 2;
  const d = c.z.map((z, i) => z + c.x[i] * nx * c.tanHalf * c.aspect + c.y[i] * ny * c.tanHalf);
  const t = (DEVICE.faceZ - c.pos[2]) / d[2];
  const X = c.pos[0] + d[0] * t, Y = c.pos[1] + d[1] * t;
  if (Math.hypot(X, Y) > DEVICE.lcdR) return null;
  const u = (X / (2 * DEVICE.lcdR) + 0.5) * lcd.units, v = (-Y / (2 * DEVICE.lcdR) + 0.5) * lcd.units;
  // LCD units per screen pixel here, for the finger's reach
  const [ox, oy] = project(c, [0, 0, DEVICE.faceZ]), [ex, ey] = project(c, [DEVICE.lcdR, 0, DEVICE.faceZ]);
  const reach = FINGER * lcd.units / 2 / Math.max(1, Math.hypot(ex - ox, ey - oy));
  // the smallest box within a finger's reach (the person stands in front of the house, the
  // ducks swim on the pond)
  let best = null, area = 1e12;
  for (const [z, b] of Object.entries(zoneBox)) {
    const dx = Math.max(b[0] - u, 0, u - b[2]), dy = Math.max(b[1] - v, 0, v - b[3]);
    if (Math.hypot(dx, dy) > reach) continue;
    const [what, names, , onlyLit] = ZONES[z];
    if (onlyLit && !names.some(lit)) continue;
    const a = (b[2] - b[0]) * (b[3] - b[1]);
    if (a < area) { area = a; best = what; }
  }
  return best || (v < 420 ? 'sky' : null);
}
const pokes = [];
const knocks = [];
let lastPoke = null;   // the tap before this one: some secrets take two in a row
const isRaining = (d) => (d >= 8 && d <= 14) || (d >= 26 && d <= 28);   // showers, and the summer storm
function tapSecret(id, now) {
  dial.secret = id; dial.secretStart = now;
  if (id === 'hedgehog') dial.hogAwake = true;
  discover(SECRETS.find((s) => s.id === id));
  sound.chirp();
}
function poke(what) {
  const now = performance.now() / 1000;
  const prev = lastPoke; lastPoke = { what, t: now };
  const after = (w) => prev && prev.what === w && now - prev.t < 4;   // this tap came just after one on w
  const raining = isRaining(dial.d), sunny = lit('sun');
  // the snowman claps (waves its twig arms), then the skater shows off
  if (what === 'skater' && after('snowman')) { tapSecret('eight', now); return; }
  // the hedgehog wakes only in spring (the dial last went up, and it is warm enough for blossom)
  if (what === 'hedgehog' && dial.trend > 0 && dial.d >= 10) { tapSecret('hedgehog', now); return; }
  // sun and rain together: the sun shows a rainbow
  if (what === 'sky' && sunny && raining) { tapSecret('rainbow', now); return; }
  // the person (in sunglasses) then the squinting sun: the shades go up to the sun
  if (what === 'sky' && sunny && dial.d >= 34 && after('person') && lit('person-shades')) { tapSecret('shades', now); return; }
  // the person, then the frog: a kiss
  if (what === 'frog' && after('person')) { tapSecret('heart', now); return; }
  // the house just after the rain stopped: the cat goes out
  if (what === 'house' && !raining && now - dial.rainAt < 25) { tapSecret('cat', now); return; }
  // the person with bread while the ducks are out: feeding the ducks
  if (what === 'person' && (lit('duck-1') || lit('duck-2'))) { tapSecret('feed', now); return; }
  // three knocks on the thickest ice (0 to 2 degrees) within three seconds break it
  if ((what === 'pond' || what === 'skater') && dial.d <= 2 && dial.secret !== 'crack') {
    knocks.push(now);
    while (knocks.length && now - knocks[0] > 3) knocks.shift();
    if (knocks.length >= 3) { knocks.length = 0; tapSecret('crack', now); return; }
  }
  for (let i = pokes.length - 1; i >= 0; i--) if (pokes[i].what === what) pokes.splice(i, 1);
  pokes.push({ what, t0: now });
  sound.chirp();
}

// ---- input: drag round the ring, wheel, arrow keys
let drag = null;
function touchInput() {
  const now = performance.now() / 1000;
  if (!dial.user || now - dial.lastInput > IDLE_WAIT) sound.chirp();
  dial.user = true; dial.lastInput = now; dial.setUntil = now + SET_SHOW;
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const c = camera(innerWidth / innerHeight);
  const [cx, cy] = project(c, [0, 0, DEVICE.ringTop]);
  askTilt();
  drag = { id: e.pointerId, cx, cy, a: Math.atan2(e.clientY - cy, e.clientX - cx), x0: e.clientX, y0: e.clientY, t0: e.timeStamp, moved: 0, v: 0, lt: performance.now() };
  touchInput();
  dial.coast = 0;
  dial.target = dial.T;
});
canvas.addEventListener('pointermove', (e) => {
  cam.px = (e.clientX / innerWidth - 0.5) * 2; cam.py = (e.clientY / innerHeight - 0.5) * 2;
  if (!drag || e.pointerId !== drag.id) return;
  const a = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
  let da = a - drag.a; da = Math.atan2(Math.sin(da), Math.cos(da));
  // near the middle the angle swings wildly: count less of it there
  const rr = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy);
  da *= clamp((rr - 12) / 40, 0, 1);
  drag.a = a;
  const before = dial.target;
  dial.target = clamp(dial.target + da * DEG_PER_TURN, 0, 40);
  // how fast the hand is turning the ring (degrees a second), for a flick
  const tnow = performance.now(), sdt = Math.max(1, tnow - drag.lt) / 1000;
  drag.v = drag.v * 0.6 + ((dial.target - before) / sdt) * 0.4; drag.lt = tnow;
  drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0));
  touchInput();
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  // (timed by the events themselves, so a slow frame between them does not turn a tap into a press)
  const quick = e.timeStamp - drag.t0 < 450;
  // a tap (not a turn) on the little world: whatever is there answers
  if (drag.moved < 8 && quick && e.type === 'pointerup') { const w = sceneAt(e.clientX, e.clientY); if (w) poke(w); }
  // let go while turning fast: the ring spins on and slows by itself
  const fresh = performance.now() - drag.lt < 90;
  if (fresh && Math.abs(drag.v) > 14) dial.coast = clamp(drag.v, -140, 140);
  else dial.target = Math.round(dial.target);
  drag = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  touchInput();
  dial.target = clamp(Math.round(dial.target) + (e.deltaY < 0 ? 1 : -1), 0, 40);
}, { passive: false });
addEventListener('keydown', (e) => {
  const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
  if (step) { e.preventDefault(); touchInput(); dial.target = clamp(Math.round(dial.target) + step, 0, 40); }
  else if (e.key === 'Home') { touchInput(); dial.target = 0; }
  else if (e.key === 'End') { touchInput(); dial.target = 40; }
});

// ---- UI
const soundBtn = document.getElementById('sound');
soundBtn.addEventListener('click', () => { const on = sound.toggle(); soundBtn.textContent = on ? 'Sound on' : 'Enable sound'; soundBtn.setAttribute('aria-pressed', on); });
const listBtn = document.getElementById('found'), list = document.getElementById('list');
function renderList() {
  listBtn.textContent = `Secrets ${found.size} of ${SECRETS.length}`;
  list.innerHTML = SECRETS.map((s) => `<li class="${found.has(s.id) ? 'got' : ''}">${found.has(s.id) ? s.name : s.clue}</li>`).join('');
}
listBtn.addEventListener('click', () => { list.hidden = !list.hidden; listBtn.setAttribute('aria-expanded', !list.hidden); });
renderList();
function discover(s) {
  if (found.has(s.id)) return;
  found.add(s.id);
  localStorage.setItem('thermostat-secrets-2', JSON.stringify([...found]));
  renderList();
  listBtn.classList.remove('flash'); void listBtn.offsetWidth; listBtn.classList.add('flash');
  sound.tune(found.size === SECRETS.length ? 'all' : s.id === 'snap' ? 'snap' : 'secret');
  toast.textContent = (found.size === SECRETS.length ? 'All of them! ' : 'Found: ') + s.name;
  toast.classList.remove('show'); void toast.offsetWidth; toast.classList.add('show');
  if (found.size === SECRETS.length) testUntil = performance.now() / 1000 + 2.4;
}
const toast = document.getElementById('toast');

// ---- the dial's motion and the year
function stepDial(dt, now) {
  const idle = FIXED_TEMP === null && (!dial.user || now - dial.lastInput > IDLE_WAIT) && !drag && !dial.coast;
  if (idle && dial.user) {
    // hand back to the year from where the dial is, going the same way
    const c = clamp((20 - dial.T) / 20, -1, 1), a = Math.acos(c);
    dial.phase = dial.trend >= 0 ? a : Math.PI * 2 - a;
    dial.user = false;
  }
  if (FIXED_TEMP !== null) dial.target = FIXED_TEMP;
  else if (idle) {
    dial.phase = (dial.phase + (dt * Math.PI * 2) / YEAR) % (Math.PI * 2);
    dial.target = yearT(dial.phase);
  }
  // a flicked ring spins on, slows by itself, and knocks against the stops at 0 and 40
  if (dial.coast && !drag) {
    dial.target += dial.coast * dt;
    dial.coast *= Math.exp(-dt * 1.7);
    dial.lastInput = now; dial.setUntil = now + SET_SHOW;
    if (dial.target <= 0 || dial.target >= 40) {
      dial.target = clamp(dial.target, 0, 40);
      sound.click(Math.min(1, Math.abs(dial.coast) / 40) + 0.3);
      dial.coast = Math.abs(dial.coast) > 10 ? -dial.coast * 0.3 : 0;
    }
    if (Math.abs(dial.coast) < 2.5) { dial.coast = 0; dial.target = Math.round(dial.target); }
  }
  // the ring follows the hand with a little weight, and settles into its detents
  const k = drag || idle || dial.coast ? 60 : 160, damp = 2 * Math.sqrt(k);
  let goal = dial.target;
  if (!drag && !idle && !dial.coast) goal = Math.round(goal);
  const acc = k * (goal - dial.T) - damp * dial.vel;
  dial.vel += acc * dt; dial.T += dial.vel * dt;
  if (idle) { dial.T = dial.target; dial.vel = 0; }
  dial.T = clamp(dial.T, 0, 40);
  const nd = clamp(Math.round(dial.T), 0, 40);
  if (nd !== dial.d) {
    dial.trend = nd > dial.d ? 1 : -1;
    if (!idle) sound.click(Math.min(1, Math.abs(dial.vel) / 30));
    dial.d = nd;
    if (dial.secret && dial.secret !== 'snap') dial.secret = null;
    if (dial.user && nd === 40) dial.last40 = now;
    if (dial.user && nd === 0 && now - dial.last40 < SNAP_TIME) {
      dial.secret = 'snap'; dial.secretStart = now; dial.snapUntil = now + 9;
      discover(SECRETS.find((s) => s.id === 'snap'));
    }
  }
  if (dial.secret === 'snap' && (now > dial.snapUntil || dial.d > 4)) dial.secret = null;
  // a tapped secret plays once through
  if (dial.secret && dial.secret !== 'snap' && now - dial.secretStart > secretLen(dial.secret) * TICK) dial.secret = null;
  // a turn straight through the showers is not rain: it has to rain for a couple of seconds
  if (isRaining(dial.d)) { dial.rainFor += dt; if (dial.rainFor > 2) dial.rainAt = now; } else dial.rainFor = 0;
  if (dial.d <= 4) dial.hogAwake = false;
  // the cold snap is timed from leaving 40, however long the ring rested there first
  if (dial.user && dial.d === 40) dial.last40 = now;     // the first frost: it curls up again for the winter
  return idle;
}

// ---- frame loop
let SCALE = PHONE ? 0.7 : 1, lastNow = 0, ema = 1 / 60, goodFor = 0, lastSig = '', shown = false;
const loadEl = document.getElementById('load');
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; lastSig = ''; }
}
addEventListener('resize', resize);
resize();

const ALL = lcd.segments.map((s) => s.name);
let testUntil = -1;
const light = { warm: 0.5, cloud: 1, flash: 0, bolt: false };
const LIGHTNING = lcd.index('lightning');
const mix = (a, b, t) => a + (b - a) * t;
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
function frame(ms) {
  const now = FIXED_T !== null ? FIXED_T : ms / 1000;
  const dt = FIXED_T !== null ? 1 / 60 : Math.min(0.1, now - lastNow || 1 / 60);
  lastNow = now;
  let idle;
  if (FIXED_T !== null) {
    // a still: put the year at that time and let everything settle
    dial.phase = (Math.acos((20 - 9) / 20) + (FIXED_T * Math.PI * 2) / YEAR) % (Math.PI * 2);
    const T = FIXED_TEMP !== null ? FIXED_TEMP : yearT(dial.phase);
    dial.trend = FIXED_TEMP !== null ? 1 : Math.sin(dial.phase) >= 0 ? 1 : -1;
    dial.T = T; dial.d = Math.round(T); idle = FIXED_TEMP === null;
  } else idle = stepDial(dt, now);
  const k = Math.floor(now / TICK);
  const secret = FORCE_SECRET || dial.secret;
  const secretK = Math.floor((now - (FORCE_SECRET ? 0 : dial.secretStart)) / TICK);
  // the power-on test every LCD of the time did: all segments for a moment (and again, longer,
  // when the last secret is found)
  if (FIXED_T === null && testUntil < 0) testUntil = now + 0.8;
  if (now < testUntil) lcd.set(ALL);
  else {
    for (let i = pokes.length - 1; i >= 0; i--) if (now - pokes[i].t0 > (POKE_STEPS * TICK) / 2) pokes.splice(i, 1);
    const pk = pokes.map((p) => ({ what: p.what, age: Math.floor((now - p.t0) / (TICK / 2)) }));
    lcd.set(segmentsOn(dial.d, { trend: dial.trend, k, secret, secretK, mode: { auto: idle, set: now < dial.setUntil }, pokes: pk, hogAwake: dial.hogAwake }));
  }
  if (FIXED_T !== null) lcd.settle();
  const lcdChanged = lcd.update(dt);
  if (lcdChanged) R.upload('on', lcd.on);

  // camera eases toward the pointer (a small parallax: the reflections slide)
  const e = 1 - Math.exp(-dt * 3);
  cam.ppx += (cam.px - cam.ppx) * e; cam.ppy += (cam.py - cam.ppy) * e;
  if (tilt.b0 !== null && FIXED_T === null) {
    const rest = 1 - Math.exp(-dt * 0.12);
    tilt.b0 += (tilt.b - tilt.b0) * rest; tilt.g0 += (tilt.g - tilt.g0) * rest;
    const tx = clamp((tilt.g - tilt.g0) / 25, -1, 1), ty = clamp((tilt.b - tilt.b0) / 25, -1, 1);
    cam.tx += (tx - cam.tx) * e * 2; cam.ty += (ty - cam.ty) * e * 2;
  }
  const aspect = innerWidth / innerHeight;
  const c = camera(aspect);
  const pointer = -((GAUGE.start + (dial.T / 40) * GAUGE.sweep) * Math.PI) / 180;
  const ring = pointer + (GAUGE.start * Math.PI) / 180;
  // the window light follows the season on the dial: low, cool and dim in winter, high and warm
  // in summer, greyer under the rain clouds; the LCD's lightning flashes the room
  const warmGoal = smooth01(dial.d / 40);
  const cloudGoal = dial.d >= 26 && dial.d <= 28 ? 0.62 : dial.d >= 7 && dial.d <= 15 ? 0.8 : 1;
  const le = FIXED_T !== null ? 1 : 1 - Math.exp(-dt * 1.6);
  light.warm += (warmGoal - light.warm) * le; light.cloud += (cloudGoal - light.cloud) * le;
  const bolt = lcd.target[LIGHTNING] > 0 && now >= testUntil;
  if (bolt && !light.bolt) light.flash = 1;
  light.bolt = bolt;
  light.flash = FIXED_T !== null ? 0 : light.flash * Math.exp(-dt * 4.5);
  const w = light.warm, kmul = (0.84 + 0.3 * w) * light.cloud * (1 + 1.6 * light.flash);
  const keyCol = [mix(0.86, 1.07, w) * kmul, mix(0.93, 0.98, w) * kmul, mix(1.07, 0.85, w) * kmul].map((v, i) => v + light.flash * [0.5, 0.55, 0.7][i]);
  const key = normalize([-0.55, mix(0.4, 0.86, w), 0.56]);
  const sig = [c.pos.map((v) => v.toFixed(4)).join(), dial.T.toFixed(4), canvas.width, canvas.height, SCALE.toFixed(2), keyCol.map((v) => v.toFixed(3)).join()].join('|');
  const moving = sig !== lastSig;
  if (moving || lcdChanged) {
    const t0 = performance.now();
    R.draw({ cam: c, ring, pointer, key, keyCol, time: now, exposure: 1.0, scale: FIXED_T !== null ? 1 : SCALE });
    lastSig = sig;
    // adaptive resolution from the time between frames while drawing every frame
    if (FIXED_T === null) {
      // one-off stalls (an LCD upload, a tab switch) are ignored; only a steady slow rate counts
      if (dt < 0.06) ema = ema * 0.94 + dt * 0.06;
      if (ema > 1 / 36 && SCALE > 0.55) { SCALE = Math.max(0.55, SCALE * 0.93); ema = 1 / 48; goodFor = 0; }
      else if (ema < 1 / 50) { goodFor += dt; if (goodFor > 1.5 && SCALE < 1) { SCALE = Math.min(1, SCALE * 1.06); goodFor = 0; } }
    }
    window.__k.drawMs = performance.now() - t0;
  }
  if (!shown) { shown = true; loadEl.remove(); }
  requestAnimationFrame(frame);
}
window.__k = { dial, lcd, cam, tilt, sceneAt, poke, zoneBox, pokes, get scale() { return SCALE; }, set scale(v) { SCALE = v; }, segmentsOn, found };
requestAnimationFrame(frame);
