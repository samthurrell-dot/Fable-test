// src/whale.js
// @scene whale
// The humpback, built in code: a body of rings along its length (flat-topped head, a jaw that
// bulges below, a small fin on a hump, a narrow keeled tail stock), two long flippers with a
// knobbled leading edge, and flukes with a ragged trailing edge and a notch.
//
// The whale's own space: x toward the nose, y along its back, z out of its left side; the centre
// of mass at the origin; metres. Each vertex carries a kind (0 body, 1 left flipper, 2 right
// flipper, 3 flukes); the shader bends the tail and swings the flippers by kind.
import { L } from './timeline.js';

const TAIL = -0.55 * L, NOSE = 0.45 * L;
export const FIN_HINGE = [1.75, -0.78, 1.12];          // left flipper root (the right one mirrors z)
const smooth = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// a profile through keys (u, value), smooth between them
function keyed(keys) {
  return (u) => {
    if (u <= keys[0][0]) return keys[0][1];
    for (let i = 0; i < keys.length - 1; i++) {
      const [a, va] = keys[i], [b, vb] = keys[i + 1];
      if (u <= b) return lerp(va, vb, smooth((u - a) / (b - a)));
    }
    return keys[keys.length - 1][1];
  };
}
// u: 0 at the fluke notch, 1 at the nose
const halfH = keyed([[0, 0.16], [0.07, 0.34], [0.2, 0.62], [0.36, 1.1], [0.52, 1.5], [0.62, 1.58], [0.72, 1.46], [0.82, 1.2], [0.9, 0.88], [0.96, 0.5], [0.995, 0.12], [1, 0.0]]);
const halfW = keyed([[0, 0.1], [0.07, 0.18], [0.2, 0.42], [0.36, 0.98], [0.52, 1.36], [0.62, 1.5], [0.72, 1.48], [0.82, 1.32], [0.9, 1.08], [0.96, 0.7], [0.995, 0.18], [1, 0.0]]);
const centreY = keyed([[0, 0.0], [0.4, -0.05], [0.6, -0.12], [0.8, -0.2], [0.95, -0.22], [1, -0.2]]);

// One point on the body's surface: u along it, a round it (0 = top, increasing toward the left side).
export function bodyPoint(u, a) {
  const x = lerp(TAIL, NOSE, u);
  let h = halfH(u), w = halfW(u);
  const cy = Math.cos(a), sz = Math.sin(a);
  // the head is flat on top and broad; the tail stock is a tall narrow keel
  const headFlat = smooth(clamp01((u - 0.74) / 0.16));
  const keel = 1 - smooth(clamp01((u - 0.06) / 0.2));
  let top = cy > 0 ? Math.pow(cy, 1 + 0.9 * headFlat) : -Math.pow(-cy, 0.85);
  let side = Math.sign(sz) * Math.pow(Math.abs(sz), 1 - 0.25 * keel);
  // the lower jaw bulges below and a little out under the head
  const jaw = cy < 0 ? smooth(clamp01((u - 0.7) / 0.15)) * (1 - smooth(clamp01((u - 0.97) / 0.03))) * 0.22 * Math.pow(-cy, 2) : 0;
  // the hump and the small dorsal fin, two thirds of the way back
  const hump = Math.exp(-Math.pow((u - 0.3) / 0.035, 2)) * 0.42 * Math.pow(Math.max(0, cy), 14)
    + Math.exp(-Math.pow((u - 0.36) / 0.08, 2)) * 0.12 * Math.max(0, cy);
  const y = centreY(u) + (h + hump) * top - jaw * 0.6;
  const z = (w + jaw * 0.8) * side;
  return [x, y, z];
}

function gridMesh(nu, nv, f, { wrapV = false, flip = false } = {}) {
  const pos = [], nrm = [], idx = [];
  const P = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) P.push(f(i / nu, j / nv));
  const at = (i, j) => P[Math.min(nu, Math.max(0, i)) * (nv + 1) + (wrapV ? ((j + nv) % nv) : Math.min(nv, Math.max(0, j)))];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const p = at(i, j);
    let du = sub(at(i + 1, j), at(i - 1, j)), dv = sub(at(i, j + 1), at(i, j - 1));
    if (Math.hypot(...du) < 1e-6) du = sub(at(i + 2, j), at(i - 2, j));
    let n = norm(cross(du, dv));
    if (flip) n = n.map((x) => -x);
    pos.push(...p); nrm.push(...n);
  }
  const W = nv + 1;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
    if (flip) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
  }
  return { pos, nrm, idx };
}

// the flipper: a long blade, chord shrinking toward the tip, bumps along the leading edge
function flipper(side) {
  const H = [FIN_HINGE[0], FIN_HINGE[1], FIN_HINGE[2] * side];
  const span = norm([-0.42, -0.86, 0.3 * side]);          // at rest: down, back and a little out
  const chord = norm(sub([1, 0, 0], span.map((x) => x * span[0])));
  const thick = norm(cross(span, chord)).map((x) => x * side);
  const LEN = 4.5;
  const blade = (top) => gridMesh(26, 12, (s, c) => {
    const ch = lerp(1.0, 0.2, Math.pow(s, 0.85));
    const bump = s > 0.12 && s < 0.95 ? 0.07 * Math.pow(Math.max(0, Math.sin(s * Math.PI * 11)), 2) : 0;
    const lead = 0.32 * ch + bump, trail = -0.68 * ch;
    const cc = lerp(lead, trail, c);
    const th = ch * 0.2 * (1 - 0.6 * s) * Math.pow(Math.sin(Math.PI * c), 0.7) * (s > 0.97 ? (1 - s) / 0.03 : 1);
    const t = (top ? 0.5 : -0.5) * th;
    return [H[0] + span[0] * s * LEN + chord[0] * cc + thick[0] * t, H[1] + span[1] * s * LEN + chord[1] * cc + thick[1] * t, H[2] + span[2] * s * LEN + chord[2] * cc + thick[2] * t];
  }, { flip: (side > 0) !== top });
  return [blade(true), blade(false)];
}

// the flukes: swept back to pointed tips, a notch in the middle of a ragged trailing edge
function flukes() {
  const SPAN = 2.35, X0 = TAIL + 0.35;
  const sheet = (top) => gridMesh(40, 10, (sv, c) => {
    const s = sv * 2 - 1, as = Math.abs(s);
    const lead = X0 - 0.95 * Math.pow(as, 1.35);
    const chordL = 0.95 * Math.pow(1 - as, 0.55) + 0.04;
    let trail = lead - chordL;
    trail += 0.38 * Math.exp(-Math.pow(s / 0.07, 2));                          // the notch
    trail -= 0.035 * Math.sin(s * 47) * smooth(clamp01((as - 0.12) / 0.1));    // the ragged edge
    const x = lerp(lead, trail, c);
    const th = 0.17 * Math.pow(1 - as, 1.2) * Math.pow(Math.sin(Math.PI * c), 0.6) + 0.002;
    return [x, (top ? 0.5 : -0.5) * th, s * SPAN];
  }, { flip: !top });
  return [sheet(true), sheet(false)];
}

export function buildWhale() {
  // body: 90 rings from fluke notch to nose, 44 points round each
  const body = gridMesh(90, 44, (u, v) => bodyPoint(Math.min(0.9995, u * 0.997 + 0.003), v * Math.PI * 2), { wrapV: true, flip: true });
  const parts = [[body], flipper(1), flipper(-1), flukes()];
  const pos = [], nrm = [], kind = [], idx = [];
  parts.forEach((list, k) => {
    for (const m of list) {
      const base = pos.length / 3;
      pos.push(...m.pos); nrm.push(...m.nrm);
      for (let i = 0; i < m.pos.length / 3; i++) kind.push(k);
      for (const i of m.idx) idx.push(i + base);
    }
  });
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), kind: new Float32Array(kind), idx: new Uint32Array(idx), count: idx.length };
}
export const WHALE_SPAN = { TAIL, NOSE };
