// engine/rigid.js
// Small rigid-body solver for toys on a table: one body = a mass, a diagonal inertia, and a set of
// contact spheres in body space. Ground is any function height(x, z) -> { h, n, ... }.
// Sequential impulses with a velocity bias for penetration, anisotropic friction for wheels
// (they roll forward, grip sideways), isotropic friction for feet and shells, sphere-sphere
// collisions between bodies, vertical cylinders and solid blocks as obstacles.
// No scene knowledge in here.

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

export const quat = {
  // rotate v by unit quaternion q = [x, y, z, w]
  rot(q, v) {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
  },
  inv: (q) => [-q[0], -q[1], -q[2], q[3]],
  mul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
  },
  axisAngle(ax, a) { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; },
  // q advanced by angular velocity w (world space) over dt
  integrate(q, w, dt) {
    const dq = quat.mul([w[0], w[1], w[2], 0], q);
    const o = [q[0] + 0.5 * dt * dq[0], q[1] + 0.5 * dt * dq[1], q[2] + 0.5 * dt * dq[2], q[3] + 0.5 * dt * dq[3]];
    const l = Math.hypot(...o);
    return o.map((x) => x / l);
  },
  // column-major 4x4 with translation p
  toMat(q, p) {
    const [x, y, z, w] = q;
    return new Float32Array([
      1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
      2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
      2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
      p[0], p[1], p[2], 1,
    ]);
  },
};

// def: { mass, inertia: [ix, iy, iz], points: [{ p, r, kind: 'wheel'|'foot'|'hull', drive, steer }],
//        spheres: [{ p, r }] for body-body and obstacle hits }
export class Body {
  constructor(def) {
    this.def = def;
    this.m = def.mass;
    this.invI = def.inertia.map((i) => 1 / i);
    this.pos = [0, 0, 0];
    this.q = [0, 0, 0, 1];
    this.v = [0, 0, 0];
    this.w = [0, 0, 0];
    this.steer = 0;            // radians, turns the 'steer' wheels about body up
    this.drive = 0;            // newtons pushed along the driven wheels' rolling direction
    this.brake = 0;            // 0..1, holds the wheels still
    this.rollMul = 1;          // rolling resistance multiplier (sugar)
    this.contacts = 0;         // points touching the ground this step
    this.wheelContacts = 0;
    this.footContacts = 0;
    this.groundTag = null;     // tag of the surface under the body
    this.hitImpulse = 0;       // biggest impact impulse this frame (for sound and shake)
    this.scrape = 0;
  }
  up() { return quat.rot(this.q, [0, 1, 0]); }
  fwd() { return quat.rot(this.q, [1, 0, 0]); }
  // apply world inverse inertia to vector a
  iw(a) {
    const l = quat.rot(quat.inv(this.q), a);
    return quat.rot(this.q, [l[0] * this.invI[0], l[1] * this.invI[1], l[2] * this.invI[2]]);
  }
  // effective inverse mass along direction d at arm r
  k(r, d) {
    const rn = v3.cross(r, d);
    return 1 / this.m + v3.dot(d, v3.cross(this.iw(rn), r));
  }
  velAt(r) { return v3.add(this.v, v3.cross(this.w, r)); }
  impulse(r, j) {
    this.v = v3.add(this.v, v3.mul(j, 1 / this.m));
    this.w = v3.add(this.w, this.iw(v3.cross(r, j)));
  }
}

const BETA = 0.25, SLOP = 0.0004;

// world: { gravity, ground(x, z) -> { h, n, tag, roll, grip }, cylinders: [{ x, z, r, h }],
//          sides(x, y, z, r) -> { n, depth } | null  (walls of raised surfaces) }
export function stepWorld(world, bodies, dt, iterations = 2) {
  const g = world.gravity;
  for (const b of bodies) {
    b.v[1] -= g * dt;
    // air and joint damping, small
    b.w = v3.mul(b.w, 1 - 0.6 * dt);
    b.contacts = b.wheelContacts = b.footContacts = 0;
  }
  // drive forces, through wheels in contact last step
  for (const b of bodies) if (b.drive && b._driveDir) b.impulse(b._driveArm, v3.mul(b._driveDir, b.drive * dt));

  for (let it = 0; it < iterations; it++) {
    for (const b of bodies) groundContacts(world, b, dt, it === 0);
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) bodyPair(bodies[i], bodies[j], dt, it === 0);
    for (const b of bodies) obstacles(world, b, dt, it === 0);
  }
  for (const b of bodies) {
    b.pos = v3.add(b.pos, v3.mul(b.v, dt));
    b.q = quat.integrate(b.q, b.w, dt);
  }
}

function groundContacts(world, b, dt, first) {
  let driveArm = null, driveDir = null, driveN = 0;
  const up = b.up();
  for (const pt of b.def.points) {
    const arm0 = quat.rot(b.q, pt.p);
    const pw = v3.add(b.pos, arm0);
    const gr = world.ground(pw[0], pw[2], pw[1], pt.r);
    const n = gr.n;
    const depth = (gr.h + pt.r - pw[1]) * n[1];
    if (depth <= 0) continue;
    const arm = v3.sub(v3.add(arm0, v3.mul(n, -pt.r)), [0, 0, 0]);
    const vr = b.velAt(arm);
    const vn = v3.dot(vr, n);
    const bias = Math.min(Math.max(depth - SLOP, 0) * BETA / dt, 0.4);
    const e = vn < -0.25 ? 0.18 : 0;
    let jn = (-(1 + e) * vn + bias) / b.k(arm, n);
    if (jn <= 0) continue;
    b.impulse(arm, v3.mul(n, jn));
    if (first) {
      b.contacts++;
      b.groundTag = gr.tag;
      if (-vn > 0.15) b.hitImpulse = Math.max(b.hitImpulse, -vn);
    }
    // friction
    const vr2 = b.velAt(arm);
    const vt = v3.sub(vr2, v3.mul(n, v3.dot(vr2, n)));
    if (pt.kind === 'wheel') {
      if (first) b.wheelContacts++;
      // rolling direction: body forward turned by steer, then laid on the ground plane
      let f = quat.rot(b.q, pt.steer ? [Math.cos(b.steer), 0, -Math.sin(b.steer)] : [1, 0, 0]);
      f = v3.norm(v3.sub(f, v3.mul(n, v3.dot(f, n))));
      const l = v3.cross(n, f);
      const grip = (pt.grip || 0.9) * (gr.grip ?? 1);
      const vl = v3.dot(vt, l);
      let jl = -vl / b.k(arm, l);
      const capL = grip * jn;
      jl = Math.max(-capL, Math.min(capL, jl));
      b.impulse(arm, v3.mul(l, jl));
      const vf = v3.dot(b.velAt(arm), f);
      const roll = b.brake > 0 ? 0.9 * b.brake : (pt.roll || 0.02) * b.rollMul * (gr.roll ?? 1);
      let jf = -vf / b.k(arm, f);
      jf = Math.max(-roll * jn, Math.min(roll * jn, jf));
      b.impulse(arm, v3.mul(f, jf));
      if (pt.drive && first) { driveArm = arm; driveDir = f; driveN++; }
    } else {
      if (first && pt.kind === 'foot') b.footContacts++;
      if (first && pt.kind === 'hull' && v3.len(vt) > 0.05) b.scrape = Math.max(b.scrape, v3.len(vt));
      const mu = (pt.mu ?? 0.45) * (gr.grip ?? 1);
      const vtl = v3.len(vt);
      if (vtl > 1e-6) {
        const t = v3.mul(vt, -1 / vtl);
        let jt = vtl / b.k(arm, t);
        jt = Math.min(jt, mu * jn);
        b.impulse(arm, v3.mul(t, jt));
      }
    }
  }
  if (first) {
    b._driveArm = driveArm; b._driveDir = driveDir;
    // keep the body's up roughly in mind: no drive if lying on its side
    if (v3.dot(up, [0, 1, 0]) < 0.5) b._driveDir = null;
  }
}

function bodyPair(a, b, dt, first) {
  for (const sa of a.def.spheres) {
    const ra = quat.rot(a.q, sa.p), pa = v3.add(a.pos, ra);
    for (const sb of b.def.spheres) {
      const rb = quat.rot(b.q, sb.p), pb = v3.add(b.pos, rb);
      const d = v3.sub(pb, pa), dist = v3.len(d), min = sa.r + sb.r;
      if (dist >= min || dist < 1e-6) continue;
      const n = v3.mul(d, 1 / dist);
      const armA = v3.add(ra, v3.mul(n, sa.r)), armB = v3.add(rb, v3.mul(n, -sb.r));
      const vrel = v3.sub(b.velAt(armB), a.velAt(armA));
      const vn = v3.dot(vrel, n);
      const bias = Math.max(min - dist - SLOP, 0) * BETA / dt;
      const e = vn < -0.1 ? 0.35 : 0;
      const k = a.k(armA, n) + b.k(armB, n);
      const j = (-(1 + e) * vn + bias) / k;
      if (j <= 0) continue;
      a.impulse(armA, v3.mul(n, -j));
      b.impulse(armB, v3.mul(n, j));
      if (first && -vn > 0.08) { a.hitImpulse = Math.max(a.hitImpulse, -vn); b.hitImpulse = Math.max(b.hitImpulse, -vn); a.bumped = b.bumped = true; }
    }
  }
}

function obstacles(world, b, dt, first) {
  const list = b.def.spheres.concat(b.def.points);
  for (const s of list) {
    const r0 = quat.rot(b.q, s.p), p = v3.add(b.pos, r0);
    for (const c of world.cylinders) {
      if (p[1] - s.r > c.h) continue;
      const dx = p[0] - c.x, dz = p[2] - c.z, dist = Math.hypot(dx, dz), min = c.r + s.r;
      if (dist >= min || dist < 1e-6) continue;
      const n = [dx / dist, 0, dz / dist];
      hitStatic(b, r0, s.r, n, min - dist, dt, first, 0.3);
    }
    const sd = world.sides && world.sides(p[0], p[1], p[2], s.r);
    if (sd) hitStatic(b, r0, s.r, sd.n, sd.depth, dt, first, 0.2);
  }
}

function hitStatic(b, r0, rad, n, depth, dt, first, e0) {
  const arm = v3.add(r0, v3.mul(n, -rad));
  const vn = v3.dot(b.velAt(arm), n);
  const bias = Math.min(Math.max(depth - SLOP, 0) * BETA / dt, 0.5);
  const e = vn < -0.1 ? e0 : 0;
  const j = (-(1 + e) * vn + bias) / b.k(arm, n);
  if (j <= 0) return;
  b.impulse(arm, v3.mul(n, j));
  // a little sideways friction against the obstacle
  const vr = b.velAt(arm), vt = v3.sub(vr, v3.mul(n, v3.dot(vr, n))), vtl = v3.len(vt);
  if (vtl > 1e-5) { const t = v3.mul(vt, -1 / vtl); b.impulse(arm, v3.mul(t, Math.min(vtl / b.k(arm, t), 0.2 * j))); }
  if (first && -vn > 0.08) { b.hitImpulse = Math.max(b.hitImpulse, -vn); b.bumped = true; }
}
