// engine/shardsim.js
// Rigid-body fall for the shards of a broken object, recorded so it can be played backwards.
// Uses the Body and quaternion maths of engine/rigid.js with its own step, made for many small
// pieces that start touching each other:
//   - a bounding-sphere test before any sphere-sphere test (pieces far apart cost nothing),
//   - sphere pairs that overlap at the start (the two sides of a crack) are ignored until they
//     have come apart once, so the pieces do not blow apart on the first step,
//   - pieces that have been still for a while go to sleep and stay exactly put.
//
//   const sim = createShardSim(defs, homes, { ground });   // defs from bowl.js shardBodyDef
//   sim.kick(i, v, w);                                    // starting velocity and spin
//   sim.advance(1 / 60);                                  // fixed substeps inside; records a frame
//   sim.frame(k) -> Float32Array of pos (3) and quaternion (4) per body
import { Body, quat, v3 } from './rigid.js';

export const SIM = {
  dt: 1 / 180,         // substep (s): smaller is steadier, costs more
  iterations: 3,       // contact passes per substep
  gravity: 9.81,
  bounce: 0.22,        // restitution on hard hits (stoneware on oiled wood: low)
  mu: 0.55,            // friction of a shard on the board
  beta: 0.3,           // how fast overlaps are pushed apart per step
  slop: 0.0002,        // overlap allowed before pushing (m)
  sleepV: 0.012,       // a body slower than this (m/s and rad/s x 0.01 m)...
  sleepT: 0.35,        // ...for this long goes to sleep
  angDamp: 1.2,        // spin lost per second in the air (small pieces tumble less for long)
};

export function createShardSim(defs, homes, { ground = () => ({ h: 0, n: [0, 1, 0] }) } = {}) {
  const S = SIM;
  const bodies = defs.map((d, i) => {
    const b = new Body(d);
    b.pos = homes[i].slice();
    b.rad = Math.max(...d.spheres.map((s) => v3.len(s.p) + s.r), ...d.points.map((p) => v3.len(p.p) + p.r));
    b.still = 0; b.asleep = false; b.hits = 0;
    return b;
  });
  // the sphere pairs that start overlapping: ignored until they part
  const ignore = new Set();
  const key = (a, b, i, j) => ((a * 64 + b) * 4096 + i) * 4096 + j;
  for (let a = 0; a < bodies.length; a++) for (let b = a + 1; b < bodies.length; b++) {
    const A = bodies[a], B = bodies[b];
    if (v3.len(v3.sub(A.pos, B.pos)) > A.rad + B.rad) continue;
    A.def.spheres.forEach((sa, i) => B.def.spheres.forEach((sb, j) => {
      if (v3.len(v3.sub(v3.add(A.pos, sa.p), v3.add(B.pos, sb.p))) < sa.r + sb.r + 0.0005) ignore.add(key(a, b, i, j));
    }));
  }
  const frames = [];
  const snap = () => {
    const f = new Float32Array(bodies.length * 7);
    bodies.forEach((b, i) => { f.set(b.pos, i * 7); f.set(b.q, i * 7 + 3); });
    frames.push(f);
  };
  snap();
  let events = [];          // impacts this frame: { body, speed, pos }

  function groundStep(b, dt, first) {
    for (const pt of b.def.points) {
      const arm0 = quat.rot(b.q, pt.p);
      const pw = v3.add(b.pos, arm0);
      const gr = ground(pw[0], pw[2]);
      const n = gr.n;
      const depth = gr.h + pt.r - pw[1];
      if (depth <= 0) continue;
      const arm = v3.add(arm0, v3.mul(n, -pt.r));
      const vn = v3.dot(b.velAt(arm), n);
      const bias = Math.min(Math.max(depth - S.slop, 0) * S.beta / dt, 0.3);
      const e = vn < -0.3 ? S.bounce : 0;
      const jn = (-(1 + e) * vn + bias) / b.k(arm, n);
      if (jn <= 0) continue;
      b.impulse(arm, v3.mul(n, jn));
      if (first && -vn > 0.12) { b.hitImpulse = Math.max(b.hitImpulse, -vn); b.hitPos = pw; }
      const vr = b.velAt(arm), vt = v3.sub(vr, v3.mul(n, v3.dot(vr, n))), vtl = v3.len(vt);
      if (vtl > 1e-7) {
        const t = v3.mul(vt, -1 / vtl);
        b.impulse(arm, v3.mul(t, Math.min(vtl / b.k(arm, t), S.mu * jn)));
      }
    }
  }
  function pairStep(ia, ib, dt, first) {
    const a = bodies[ia], b = bodies[ib];
    if (a.asleep && b.asleep) return;
    if (v3.len(v3.sub(a.pos, b.pos)) > a.rad + b.rad) return;
    const sa = a.def.spheres, sb = b.def.spheres;
    const pa = a.rotSph, pb = b.rotSph;          // sphere offsets turned by the body, once per substep
    for (let i = 0; i < sa.length; i++) {
      const wa = v3.add(a.pos, pa[i]);
      if (v3.len(v3.sub(wa, b.pos)) > b.rad + sa[i].r) continue;
      for (let j = 0; j < sb.length; j++) {
        const wb = v3.add(b.pos, pb[j]);
        const d = v3.sub(wb, wa), dist = v3.len(d), min = sa[i].r + sb[j].r;
        const k = key(ia, ib, i, j);
        if (ignore.has(k)) { if (dist > min + 0.0005) ignore.delete(k); continue; }
        if (dist >= min || dist < 1e-7) continue;
        const n = v3.mul(d, 1 / dist);
        const armA = v3.add(pa[i], v3.mul(n, sa[i].r)), armB = v3.add(pb[j], v3.mul(n, -sb[j].r));
        const vn = v3.dot(v3.sub(b.velAt(armB), a.velAt(armA)), n);
        const bias = Math.min(Math.max(min - dist - S.slop, 0) * S.beta / dt, 0.3);
        const e = vn < -0.2 ? 0.3 : 0;
        const jn = (-(1 + e) * vn + bias) / (a.k(armA, n) + b.k(armB, n));
        if (jn <= 0) continue;
        a.impulse(armA, v3.mul(n, -jn)); b.impulse(armB, v3.mul(n, jn));
        if (a.asleep) wake(a); if (b.asleep) wake(b);
        if (first && -vn > 0.1) { a.hitImpulse = Math.max(a.hitImpulse, -vn * 0.7); a.hitPos = wa; }
        // friction between pieces
        const vr = v3.sub(b.velAt(armB), a.velAt(armA)), vt = v3.sub(vr, v3.mul(n, v3.dot(vr, n))), vtl = v3.len(vt);
        if (vtl > 1e-6) {
          const t = v3.mul(vt, 1 / vtl);
          const jt = Math.min(vtl / (a.k(armA, t) + b.k(armB, t)), 0.4 * jn);
          a.impulse(armA, v3.mul(t, jt)); b.impulse(armB, v3.mul(t, -jt));
        }
      }
    }
  }
  function wake(b) { b.asleep = false; b.still = 0; }

  function substep(dt) {
    for (const b of bodies) {
      if (b.asleep) continue;
      b.v[1] -= S.gravity * dt;
      b.w = v3.mul(b.w, 1 - S.angDamp * dt);
    }
    for (const b of bodies) b.rotSph = b.def.spheres.map((s) => quat.rot(b.q, s.p));
    for (let it = 0; it < S.iterations; it++) {
      const first = it === 0;
      for (const b of bodies) if (!b.asleep) groundStep(b, dt, first);
      for (let a = 0; a < bodies.length; a++) for (let b = a + 1; b < bodies.length; b++) pairStep(a, b, dt, first);
    }
    for (const b of bodies) {
      if (b.asleep) continue;
      b.pos = v3.add(b.pos, v3.mul(b.v, dt));
      b.q = quat.integrate(b.q, b.w, dt);
      const sp = v3.len(b.v) + v3.len(b.w) * 0.01;
      b.still = sp < S.sleepV ? b.still + dt : 0;
      if (b.still > S.sleepT && b.contacts !== -1) { b.asleep = true; b.v = [0, 0, 0]; b.w = [0, 0, 0]; }
    }
  }

  return {
    bodies, frames,
    // starting velocity (m/s) and spin (rad/s) of body i
    kick(i, v, w) { const b = bodies[i]; b.v = v.slice(); b.w = w.slice(); wake(b); },
    // run for dt seconds of time in fixed substeps and record one frame; returns impacts
    advance(dt = 1 / 60) {
      for (const b of bodies) { b.hitImpulse = 0; b.hitPos = null; }
      const n = Math.max(1, Math.round(dt / S.dt));
      for (let k = 0; k < n; k++) substep(dt / n);
      snap();
      events = bodies.map((b, i) => (b.hitImpulse > 0 ? { body: i, speed: b.hitImpulse, pos: b.hitPos, mass: b.m } : null)).filter(Boolean);
      return events;
    },
    allAsleep() { return bodies.every((b) => b.asleep); },
    frame(k) { return frames[Math.max(0, Math.min(frames.length - 1, k))]; },
    // a pose between two recorded frames (t in frames, fractional), quaternions blended
    pose(t, out) {
      const k = Math.max(0, Math.min(frames.length - 1, Math.floor(t))), f = Math.min(1, Math.max(0, t - k));
      const A = frames[k], B = frames[Math.min(frames.length - 1, k + 1)];
      out = out || new Float32Array(A.length);
      for (let i = 0; i < A.length; i += 7) {
        for (let c = 0; c < 3; c++) out[i + c] = A[i + c] + (B[i + c] - A[i + c]) * f;
        let d = 0; for (let c = 3; c < 7; c++) d += A[i + c] * B[i + c];
        const s = d < 0 ? -1 : 1;
        let l = 0;
        for (let c = 3; c < 7; c++) { out[i + c] = A[i + c] + (B[i + c] * s - A[i + c]) * f; l += out[i + c] ** 2; }
        l = Math.sqrt(l); for (let c = 3; c < 7; c++) out[i + c] /= l;
      }
      return out;
    },
  };
}
