// src/course.js
// The course on the kitchen table, in metres (table top at y = 0, x along the long side).
// One lap: start tape, a ramp of books, a spill of sugar on the far bend, a tunnel under a
// colander propped on two tins, a slalom of salt and pepper pots, a card ramp over a butter dish.
// Everything the physics needs (ground height, obstacles, zones) and where the scenery stands.

const CTRL = [
  [-0.30, -0.40], [-0.05, -0.40], [0.20, -0.40], [0.47, -0.40], [0.74, -0.40],
  [0.88, -0.33], [0.95, -0.17], [0.96, 0.00], [0.93, 0.17], [0.83, 0.32],
  [0.66, 0.40], [0.45, 0.40], [0.26, 0.40],
  // slalom
  [0.12, 0.445], [-0.02, 0.355], [-0.16, 0.445], [-0.30, 0.355], [-0.44, 0.42],
  [-0.62, 0.38], [-0.78, 0.27], [-0.86, 0.14],
  // jump, straight down the left side
  [-0.875, 0.02], [-0.875, -0.12], [-0.865, -0.25], [-0.81, -0.35], [-0.72, -0.40],
  // the see-saw board on the run-in to the line
  [-0.55, -0.40], [-0.42, -0.40],
];

export const COURSE = {
  laps: 3,
  tableHalf: [1.25, 0.8],
  startX: -0.12,
};

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
}

// Sample the closed spline evenly by arc length.
function buildLine() {
  const raw = [];
  const n = CTRL.length;
  for (let i = 0; i < n; i++) for (let k = 0; k < 40; k++) {
    raw.push(catmull(CTRL[(i - 1 + n) % n], CTRL[i], CTRL[(i + 1) % n], CTRL[(i + 2) % n], k / 40));
  }
  const len = [0];
  for (let i = 1; i <= raw.length; i++) len.push(len[i - 1] + Math.hypot(raw[i % raw.length][0] - raw[i - 1][0], raw[i % raw.length][1] - raw[i - 1][1]));
  const L = len[len.length - 1];
  const N = 900, pts = [];
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = (i / N) * L;
    while (len[j + 1] < s) j++;
    const t = (s - len[j]) / (len[j + 1] - len[j]);
    const a = raw[j], b = raw[(j + 1) % raw.length];
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { pts, L, N };
}

export const LINE = buildLine();

// rotate so that s = 0 sits on the start tape
(() => {
  let best = 0, bd = 1e9;
  LINE.pts.forEach((p, i) => { const d = Math.abs(p[0] - COURSE.startX) + Math.abs(p[1] + 0.40) * 3; if (d < bd && p[1] < 0) { bd = d; best = i; } });
  LINE.pts = LINE.pts.slice(best).concat(LINE.pts.slice(0, best));
})();

export function linePoint(s) {
  const { pts, L, N } = LINE;
  const f = ((((s % L) + L) % L) / L) * N, i = Math.floor(f), t = f - i;
  const a = pts[i % N], b = pts[(i + 1) % N];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
export function lineDir(s) {
  const a = linePoint(s - 0.01), b = linePoint(s + 0.01);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}
// nearest arc length to (x, z), searching near a hint (or everywhere)
export function nearestS(x, z, hint = null) {
  const { pts, L, N } = LINE;
  let best = 0, bd = 1e9;
  const from = hint == null ? 0 : Math.floor(((((hint % L) + L) % L) / L) * N) - 60;
  const count = hint == null ? N : 120;
  for (let k = 0; k < count; k++) {
    const i = (((from + k) % N) + N) % N, p = pts[i];
    const d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return { s: (best / N) * L, d: Math.sqrt(bd) };
}

// Where along the lap a point of the course sits (for placing scenery and zones).
const sOf = (x, z) => nearestS(x, z).s;

// ---------- the ground: surfaces, each an oriented rectangle in plan with a straight slope ----------
// { x, z, yaw, a (half length along yaw), b (half width), h0 (height at centre), slope (rise per metre along yaw),
//   tag, set (true: replaces what is below instead of taking the higher), roll, grip }
const surfaces = [];
function surface(o) {
  const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0);
  surfaces.push({ slope: 0, ...o, c, s });
}

// Books: a stack of two, a hardback leaning up to it and another leaning down.
export const BOOKS = { x: 0.47, z: -0.40, len: 0.20, wide: 0.25, h: 0.05 };
surface({ x: BOOKS.x, z: BOOKS.z, a: BOOKS.len / 2, b: BOOKS.wide / 2, h0: BOOKS.h, tag: 'book' });
// The ramps lean on the ends of the stack with their top edges flush with the top book, so there is
// no lip to climb at either end (a 12 mm lip there used to stop every toy with a low nose).
export const RAMP_UP = { x0: 0.13, x1: BOOKS.x - BOOKS.len / 2, z: -0.40, b: 0.105, h0: 0.004, h1: BOOKS.h };
export const RAMP_DOWN = { x0: 0.80, x1: BOOKS.x + BOOKS.len / 2, z: -0.40, b: 0.105, h0: 0.004, h1: BOOKS.h };
for (const r of [RAMP_UP, RAMP_DOWN]) {
  const len = Math.abs(r.x1 - r.x0), dir = Math.sign(r.x1 - r.x0);
  surface({ x: (r.x0 + r.x1) / 2, z: r.z, yaw: dir > 0 ? 0 : Math.PI, a: len / 2, b: r.b, h0: (r.h0 + r.h1) / 2, slope: (r.h1 - r.h0) / len, tag: 'book' });
}

// Card ramp on a matchbox, then a butter dish across the line.
// The card is long enough that its end overhangs the dish rim: a slow toy drops into the dish
// instead of stopping against the rim's outside wall.
export const JUMP = { x: -0.875, z0: 0.165, z1: 0.012, h0: 0.003, h1: 0.038, b: 0.085, box: 0.047 };
surface({ x: JUMP.x, z: (JUMP.z0 + JUMP.z1) / 2, yaw: -Math.PI / 2, a: Math.abs(JUMP.z0 - JUMP.z1) / 2, b: JUMP.b, h0: (JUMP.h0 + JUMP.h1) / 2, slope: (JUMP.h1 - JUMP.h0) / Math.abs(JUMP.z0 - JUMP.z1), tag: 'card' });
export const DISH = { x: -0.89, z: -0.045, a: 0.105, b: 0.062, rim: 0.0105, floor: 0.0045, wall: 0.009 };
surface({ x: DISH.x, z: DISH.z, a: DISH.a, b: DISH.b, h0: DISH.rim, tag: 'dish' });
surface({ x: DISH.x, z: DISH.z, a: DISH.a - DISH.wall, b: DISH.b - DISH.wall, h0: DISH.floor, tag: 'dish', set: true, grip: 0.8 });
// the butter block sits at the far end of the dish, mostly off the line
export const BUTTER = { x: -0.952, z: -0.045, a: 0.03, b: 0.045, h: DISH.floor + 0.03 };
surface({ x: BUTTER.x, z: BUTTER.z, a: BUTTER.a, b: BUTTER.b, h0: BUTTER.h, tag: 'butter', grip: 0.15, roll: 0.3 });

// A bread board balanced on a rolling pin, on the run-in to the line. The pin sits east of the
// board's middle, so an empty board rests with its west end down on the table (the end the toys
// drive up). A toy past the pin tips it with a clack; when the toys leave it rocks back.
export const SEESAW = { x: -0.52, z: -0.40, d: 0.02, a: 0.16, b: 0.085, pin: 0.031, th: 0.0055, mass: 0.06 };
SEESAW.restUp = Math.asin(SEESAW.pin / (SEESAW.a + SEESAW.d));    // west end on the table
SEESAW.restDown = -Math.asin(SEESAW.pin / (SEESAW.a - SEESAW.d)); // east end on the table
SEESAW.tilt = SEESAW.restUp; SEESAW.spin = 0;
const seesawSurface = { x: SEESAW.x - SEESAW.d, z: SEESAW.z, yaw: 0, a: SEESAW.a, b: SEESAW.b, h0: 0, slope: 0, tag: 'board', grip: 1.05, c: 1, s: 0 };
surfaces.push(seesawSurface);
export function setSeesaw(tilt) {
  SEESAW.tilt = tilt;
  const t = Math.tan(tilt);
  seesawSurface.slope = t;
  // height of the top face over the pin, then down to the board's middle
  seesawSurface.h0 = SEESAW.pin + SEESAW.th / Math.cos(tilt) - t * SEESAW.d;
  seesawSurface.a = SEESAW.a * Math.cos(tilt);
}
setSeesaw(SEESAW.restUp);

// Spilled sugar on the far bend: the ground is the table, but rolling is hard and grip poor.
export const SUGAR = { x: 0.95, z: 0.0, rx: 0.085, rz: 0.21 };

// The colander on two tins.
export const COLANDER = { x: 0.46, z: 0.40, r: 0.12, tinR: 0.038, tinH: 0.078, tinDz: 0.118 };

// Salt, pepper and a mill: at each slalom bend, on the outside.
export const POTS = [];
(() => {
  const bends = [[0.12, 0.445, -1], [-0.02, 0.355, 1], [-0.16, 0.445, -1], [-0.30, 0.355, 1]];
  const kinds = ['salt', 'pepper', 'mill', 'salt2'];
  bends.forEach(([x, z, side], i) => POTS.push({ x: x + 0.005, z: z + side * -0.075, kind: kinds[i], r: kinds[i] === 'mill' ? 0.026 : 0.022, h: kinds[i] === 'mill' ? 0.16 : 0.085 }));
})();

// The highest surface under (x, z) that a point of radius r at height y can stand on (it may climb
// a lip up to CLIMB); higher surfaces are walls, handled by sides().
const climbOf = (r) => r * 0.9 + 0.003;
export function ground(x, z, y = 1e9, r = 0) {
  let h = 0, best = null;
  const reach = y - r + climbOf(r);
  for (const f of surfaces) {
    const dx = x - f.x, dz = z - f.z;
    const u = dx * f.c + dz * f.s, w = -dx * f.s + dz * f.c;
    if (Math.abs(u) > f.a || Math.abs(w) > f.b) continue;
    const fh = f.h0 + f.slope * u;
    if (f.set) { if (best && fh <= reach) { h = fh; best = f; } continue; }
    if (fh > h && fh <= reach) { h = fh; best = f; }
  }
  let n = [0, 1, 0], tag = 'table', roll = 1, grip = 1;
  if (best) {
    if (best.slope) { const l = Math.hypot(best.slope, 1); n = [-best.slope * best.c / l, 1 / l, -best.slope * best.s / l]; }
    tag = best.tag; roll = best.roll ?? 1; grip = best.grip ?? 1;
  } else {
    const ex = (x - SUGAR.x) / SUGAR.rx, ez = (z - SUGAR.z) / SUGAR.rz;
    if (ex * ex + ez * ez < 1) { tag = 'sugar'; roll = 10; grip = 0.55; }
  }
  if (Math.abs(x) > COURSE.tableHalf[0] || Math.abs(z) > COURSE.tableHalf[1]) h = -2;
  return { h, n, tag, roll, grip };
}

// Walls: a point too low to climb onto a surface is pushed out of its side. Returns the deepest push.
export function sides(x, y, z, r) {
  let out = null;
  const bottom = y - r;
  for (const f of surfaces) {
    if (f.set) continue;
    const dx = x - f.x, dz = z - f.z;
    const u = dx * f.c + dz * f.s, w = -dx * f.s + dz * f.c;
    const ou = f.a + r - Math.abs(u), ow = f.b + r - Math.abs(w);
    if (ou <= 0 || ow <= 0) continue;
    const fh = f.h0 + f.slope * Math.max(-f.a, Math.min(f.a, u));
    if (fh - bottom <= climbOf(r) || bottom > fh) continue;
    let n, depth;
    if (ou < ow) { const sg = Math.sign(u) || 1; n = [f.c * sg, 0, f.s * sg]; depth = ou; }
    else { const sg = Math.sign(w) || 1; n = [-f.s * sg, 0, f.c * sg]; depth = ow; }
    if (!out || depth > out.depth) out = { n, depth };
  }
  return out;
}

export const CYLINDERS = [
  { x: COLANDER.x, z: COLANDER.z + COLANDER.tinDz, r: COLANDER.tinR, h: COLANDER.tinH },
  { x: COLANDER.x, z: COLANDER.z - COLANDER.tinDz, r: COLANDER.tinR, h: COLANDER.tinH },
  ...POTS.map((p) => ({ x: p.x, z: p.z, r: p.r, h: p.h })),
];

// Stretches where the toys go single file (their lanes squeeze to the middle): the card into the
// butter dish and out over its far rim, and the see-saw board.
const NARROW = [[sOf(-0.875, 0.24), sOf(-0.875, -0.16)], [sOf(-0.76, -0.39), sOf(-0.34, -0.40)]];
export function laneScale(s) {
  const L = LINE.L, ss = ((s % L) + L) % L;
  for (const [a, b] of NARROW) {
    const into = ((ss - a) % L + L) % L, len = ((b - a) % L + L) % L;
    if (into < len) return 0.12;
    const before = ((a - ss) % L + L) % L;
    if (before < 0.12) return 0.12 + 0.88 * (before / 0.12);
  }
  return 1;
}

// The course in lap order, for the commentary line and the bots' planning.
export const FEATURES = [
  { name: 'the books', s: sOf(0.13, -0.40), need: 0.45 },
  { name: 'the sugar', s: sOf(0.93, -0.12), need: 0.3 },
  { name: 'the colander', s: sOf(0.46, 0.40), need: 0.0 },
  { name: 'the slalom', s: sOf(0.14, 0.44), need: 0.0 },
  { name: 'the butter dish', s: sOf(-0.875, 0.13), need: 0.55 },
  { name: 'the see-saw', s: sOf(-0.71, -0.40), need: 0.4 },
];

export const CAMERAS = {
  start: { eye: [-0.34, 0.06, -0.62], at: [-0.12, 0.01, -0.40] },
  seesaw: { eye: [-0.30, 0.13, -0.74], at: [-0.55, 0.02, -0.40] },
  books: { eye: [0.30, 0.085, -0.62], at: [0.47, 0.03, -0.40] },
  sugar: { eye: [0.84, 0.055, 0.27], at: [0.95, 0.005, 0.0] },
  colander: { eye: [0.70, 0.04, 0.42], at: [0.46, 0.03, 0.40] },
  slalom: { eye: [-0.08, 0.055, 0.70], at: [-0.08, 0.02, 0.40] },
  jump: { eye: [-0.62, 0.05, -0.12], at: [-0.88, 0.02, -0.04] },
  finish: { eye: [-0.12, 0.03, -0.70], at: [-0.12, 0.02, -0.40] },
  wide: { eye: [0.0, 0.62, -1.25], at: [0.0, 0.0, 0.02] },
};
