// src/spray.js
// @scene spray
// Every drop and every puff of mist, planned once at load from the whale's own motion:
//   sheets  water pouring off the body as it rises (from where it pierces the surface)
//   crown   a ring thrown up round the hole as it comes out
//   wall    the wall of spray when it lands, thrown from the edge of the landing patch
//   slap    a second, smaller burst as the flippers and flukes come down
//   mist    soft clouds that rise from the landing and drift on the wind
//   blow    a far whale breathing out, early in the shot
// Each gets: origin, birth time, velocity, size, drag, life, kind. The shader does the rest.
import { whaleAt, whaleBasis, toWorld, whaleVelocity, piercing, IMPACT, T_EXIT, T_IMPACT } from './timeline.js';
import { bodyPoint } from './whale.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function planSpray(scale = 1) {
  const R = rng(20261206);
  const birth = [], vel = [], misc = [];
  const add = (o, t, v, size, drag, life, kind) => { birth.push(o[0], o[1], o[2], t); vel.push(v[0], v[1], v[2], size); misc.push(drag, life, kind, R()); };
  const n = (x) => Math.round(x * scale);
  const gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += R(); return (s - 2) * 0.87; };

  // sheets: water pouring off the body where it leaves the sea, carried up with it
  for (let i = 0; i < n(9000); i++) {
    const t = T_EXIT - 0.05 + Math.pow(R(), 0.8) * 1.7;
    const pc = piercing(t);
    if (!pc) continue;
    const w = whaleAt(t), B = whaleBasis(w);
    const u = (pc.x + 7.7) / 14, a = R() * Math.PI * 2;
    const local = bodyPoint(Math.min(0.99, Math.max(0.02, u + (R() - 0.3) * 0.05)), a);
    const o = toWorld(w, B, local);
    const vb = whaleVelocity(t, local);
    const out = [o[0] - pc.p[0], 0, o[2] - pc.p[2]], ol = Math.hypot(out[0], out[2]) || 1;
    const carry = 0.55 + 0.4 * R();
    const v = [vb[0] * carry + out[0] / ol * (0.6 + 1.6 * R()), vb[1] * carry * (0.7 + 0.3 * R()) + gauss() * 0.8, vb[2] * carry + out[2] / ol * (0.6 + 1.6 * R())];
    add([o[0], Math.max(o[1], 0.05), o[2]], t, v, 0.035 + 0.05 * R(), 0.25, 3.5, 0);
  }
  // crown: a ring thrown up round the hole as the head comes out
  const exit = piercing(T_EXIT + 0.08) || { p: [0, 0, 0] };
  for (let i = 0; i < n(4500); i++) {
    const a = R() * Math.PI * 2, r = 1.6 + 1.4 * R();
    const o = [exit.p[0] + Math.cos(a) * r, 0.1, exit.p[2] + Math.sin(a) * r];
    const t = T_EXIT + 0.02 + R() * 0.45;
    const up = 4.5 + 6.5 * Math.pow(R(), 0.7), out = 1.2 + 3.2 * R();
    add(o, t, [Math.cos(a) * out + 2.0, up, Math.sin(a) * out], 0.03 + 0.05 * R(), 0.3, 3.2, 0);
  }
  // the wall: from the edge of the landing patch, highest along the sides of the body
  const c = Math.cos(Math.atan2(IMPACT.dir[2], IMPACT.dir[0])), s = Math.sin(Math.atan2(IMPACT.dir[2], IMPACT.dir[0]));
  const edge = (a) => { const ex = Math.cos(a) * IMPACT.half[0], ez = Math.sin(a) * IMPACT.half[1]; return [IMPACT.c[0] + ex * c - ez * s, IMPACT.c[2] + ex * s + ez * c, Math.cos(a), Math.sin(a)]; };
  for (let i = 0; i < n(22000); i++) {
    const a = R() * Math.PI * 2, [x, z, ca, sa] = edge(a);
    const t = T_IMPACT - 0.12 + Math.pow(R(), 1.6) * 0.75;
    const side = Math.abs(sa), along = ca;
    const up = (6 + 15 * Math.pow(R(), 0.6)) * (0.55 + 0.6 * side) * (1 - 0.35 * (t - T_IMPACT + 0.12));
    const out = 2 + 7 * R();
    const nx = ca * c * 0.4 - sa * s, nz = ca * s * 0.4 + sa * c, nl = Math.hypot(nx, nz) || 1;
    add([x + gauss() * 0.4, 0.15, z + gauss() * 0.4], t, [nx / nl * out + IMPACT.dir[0] * 2.5 * (0.5 + along), up, nz / nl * out + IMPACT.dir[2] * 2.5 * (0.5 + along)], 0.03 + 0.08 * Math.pow(R(), 2), 0.22, 5.0, 0);
  }
  // the slap: the flippers and flukes come down a moment later
  for (let i = 0; i < n(3500); i++) {
    const a = R() * Math.PI * 2, [x, z] = edge(a);
    const t = T_IMPACT + 0.35 + R() * 0.5;
    add([x + gauss() * 1.5, 0.1, z + gauss() * 1.5], t, [gauss() * 2.5, 3 + 6 * R(), gauss() * 2.5], 0.03 + 0.05 * R(), 0.3, 3.0, 0);
  }
  // mist: rises from the landing, grows and drifts
  for (let i = 0; i < n(420); i++) {
    const a = R() * Math.PI * 2, [x, z] = edge(a);
    const inside = R() < 0.4;
    const o = inside ? [IMPACT.c[0] + gauss() * 4, 0.6 + R() * 2, IMPACT.c[2] + gauss() * 1.5] : [x, 0.5 + R() * 3, z];
    const t = T_IMPACT + 0.05 + Math.pow(R(), 1.4) * 1.3;
    add(o, t, [gauss() * 3, 3 + 8 * R(), gauss() * 3], 1.4 + 2.2 * R(), 1.6, 5.5 + 1.5 * R(), 1);
  }
  // a little mist off the crown and the sheets
  for (let i = 0; i < n(90); i++) {
    const a = R() * Math.PI * 2;
    add([exit.p[0] + Math.cos(a) * 2, 1 + 3 * R(), exit.p[2] + Math.sin(a) * 2], T_EXIT + 0.2 + R() * 1.2, [gauss() * 1.5 + 1, 1.5 + 3 * R(), gauss() * 1.5], 1.0 + 1.2 * R(), 1.8, 4.0, 1);
  }
  // a far whale breathing out: a bushy column of mist on the horizon
  for (let i = 0; i < n(160); i++) {
    const t = 0.55 + R() * 0.35;
    add([-150 + gauss() * 0.4, 0.4, -330 + gauss() * 0.4], t, [gauss() * 1.2, 7 + 4 * R(), gauss() * 1.2], 0.7 + 0.8 * R(), 1.5, 3.5, 1);
  }
  return { birth: new Float32Array(birth), vel: new Float32Array(vel), misc: new Float32Array(misc), count: birth.length / 4 };
}
