// src/bakeworker.js
// The light bake on the CPU, one worker per core. The GPU version (BAKE_FS in shaders.js) lost
// the WebGL context on this PC's Intel chip inside its tracing loop, so the same path tracer runs
// here in plain JavaScript instead: the room is fewer than 128 boxes, spheres and cylinders, so a
// small bounding-volume tree over them makes each ray cost a dozen or so tests.
// Message in:  { prims: Float32Array (20 floats a primitive, as primTexture), n, light, texels:
//                Float32Array (px py pz nx ny nz per texel), samples, bounces, seed }
// Message out: { base, mon, ibase, imon: Float32Array (rgb per texel; i = bounced light) } and { progress }.

let P, NP, BV, L;           // primitives, count, tree, light settings
let rs = 1;
function rnd() { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return (rs >>> 0) / 4294967296; }

// ---- per primitive: type, centre, size, alpha, axes, glow, colour, and a world box
function prep(data, n) {
  P = [];
  for (let i = 0; i < n; i++) {
    const o = i * 20, d = data;
    const X = [d[o + 8], d[o + 9], d[o + 10]], Y = [d[o + 12], d[o + 13], d[o + 14]];
    const Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
    const type = Math.round(d[o]), c = [d[o + 1], d[o + 2], d[o + 3]], s = [d[o + 4], d[o + 5], d[o + 6]];
    const ls = type === 0 ? s : type === 1 ? [s[0], s[0], s[0]] : [s[0], s[1], s[0]];
    const ext = [0, 1, 2].map((k) => Math.abs(X[k]) * ls[0] + Math.abs(Y[k]) * ls[1] + Math.abs(Z[k]) * ls[2] + 1e-4);
    P.push({ type, c, s, alpha: d[o + 7], X, Y, Z, glow: d[o + 11], col: [d[o + 16], d[o + 17], d[o + 18]],
      lo: [c[0] - ext[0], c[1] - ext[1], c[2] - ext[2]], hi: [c[0] + ext[0], c[1] + ext[1], c[2] + ext[2]], id: i });
  }
  NP = n;
  BV = build(P.slice());
}
function build(list) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of list) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.lo[k]); hi[k] = Math.max(hi[k], p.hi[k]); }
  if (list.length <= 3) return { lo, hi, leaf: list };
  const ax = [0, 1, 2].reduce((a, k) => (hi[k] - lo[k] > hi[a] - lo[a] ? k : a), 0);
  list.sort((a, b) => (a.lo[ax] + a.hi[ax]) - (b.lo[ax] + b.hi[ax]));
  const m = list.length >> 1;
  return { lo, hi, a: build(list.slice(0, m)), b: build(list.slice(m)) };
}
function boxHit(lo, hi, o, inv, tmax) {
  let t0 = 0, t1 = tmax;
  for (let k = 0; k < 3; k++) {
    let a = (lo[k] - o[k]) * inv[k], b = (hi[k] - o[k]) * inv[k];
    if (a > b) { const t = a; a = b; b = t; }
    if (a > t0) t0 = a; if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }
  return true;
}
// one primitive in its own frame: returns t, sets HN (world normal before facing) or -1
const HN = [0, 0, 0];
function hitPrim(p, ro, rd) {
  const d0 = ro[0] - p.c[0], d1 = ro[1] - p.c[1], d2 = ro[2] - p.c[2];
  const X = p.X, Y = p.Y, Z = p.Z, b = p.s;
  const o = [d0 * X[0] + d1 * X[1] + d2 * X[2], d0 * Y[0] + d1 * Y[1] + d2 * Y[2], d0 * Z[0] + d1 * Z[1] + d2 * Z[2]];
  const r = [rd[0] * X[0] + rd[1] * X[1] + rd[2] * X[2], rd[0] * Y[0] + rd[1] * Y[1] + rd[2] * Y[2], rd[0] * Z[0] + rd[1] * Z[1] + rd[2] * Z[2]];
  let t = -1, nx = 0, ny = 0, nz = 0;
  if (p.type === 0) {
    let tn = -1e9, tf = 1e9, an = 0, af = 0;
    for (let k = 0; k < 3; k++) {
      const iv = 1 / r[k]; let a = (-b[k] - o[k]) * iv, c = (b[k] - o[k]) * iv;
      if (a > c) { const q = a; a = c; c = q; }
      if (a > tn) { tn = a; an = k; } if (c < tf) { tf = c; af = k; }
    }
    if (tn <= tf && tf > 1e-4) {
      const n = [0, 0, 0];
      if (tn > 1e-4) { t = tn; n[an] = -Math.sign(r[an]); } else { t = tf; n[af] = Math.sign(r[af]); }
      nx = n[0]; ny = n[1]; nz = n[2];
    }
  } else if (p.type === 1) {
    const bb = o[0] * r[0] + o[1] * r[1] + o[2] * r[2], c = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - b[0] * b[0];
    let h = bb * bb - c;
    if (h > 0) { h = Math.sqrt(h); let t0 = -bb - h; if (t0 < 1e-4) t0 = -bb + h; if (t0 > 1e-4) { t = t0; nx = (o[0] + r[0] * t) / b[0]; ny = (o[1] + r[1] * t) / b[0]; nz = (o[2] + r[2] * t) / b[0]; } }
  } else {
    const A = r[0] * r[0] + r[2] * r[2], B = o[0] * r[0] + o[2] * r[2], C = o[0] * o[0] + o[2] * o[2] - b[0] * b[0];
    let h = B * B - A * C;
    if (h > 0 && A > 1e-9) {
      h = Math.sqrt(h);
      for (let s = 0; s < 2; s++) {
        const tc = (-B + (s === 0 ? -h : h)) / A;
        if (tc > 1e-4 && Math.abs(o[1] + r[1] * tc) < b[1]) { t = tc; nx = (o[0] + r[0] * tc) / b[0]; ny = 0; nz = (o[2] + r[2] * tc) / b[0]; break; }
      }
    }
    if (p.type === 2 && Math.abs(r[1]) > 1e-9) {
      for (let s = 0; s < 2; s++) {
        const yy = s === 0 ? -b[1] : b[1], tc = (yy - o[1]) / r[1];
        const qx = o[0] + r[0] * tc, qz = o[2] + r[2] * tc;
        if (tc > 1e-4 && (t < 0 || tc < t) && qx * qx + qz * qz < b[0] * b[0]) { t = tc; nx = 0; ny = Math.sign(yy); nz = 0; }
      }
    }
  }
  if (t < 0) return -1;
  HN[0] = X[0] * nx + Y[0] * ny + Z[0] * nz; HN[1] = X[1] * nx + Y[1] * ny + Z[1] * nz; HN[2] = X[2] * nx + Y[2] * ny + Z[2] * nz;
  return t;
}
// closest hit (or any hit when any is true); returns { t, id, n }
const HIT = { t: 0, id: -1, n: [0, 0, 0] };
const STACK = [];
function trace(ro, rd, tmax, any) {
  HIT.t = tmax; HIT.id = -1;
  const inv = [1 / rd[0], 1 / rd[1], 1 / rd[2]];
  STACK.length = 0; STACK.push(BV);
  while (STACK.length) {
    const nd = STACK.pop();
    if (!boxHit(nd.lo, nd.hi, ro, inv, HIT.t)) continue;
    if (nd.leaf) {
      for (const p of nd.leaf) {
        const t = hitPrim(p, ro, rd);
        if (t < 0 || t >= HIT.t) continue;
        if (p.alpha < 1 && rnd() > p.alpha) continue;   // see-through foliage stops only some rays
        HIT.t = t; HIT.id = p.id;
        const f = HN[0] * rd[0] + HN[1] * rd[1] + HN[2] * rd[2] > 0 ? -1 : 1;
        HIT.n[0] = HN[0] * f; HIT.n[1] = HN[1] * f; HIT.n[2] = HN[2] * f;
        if (any) return HIT;
      }
    } else { STACK.push(nd.a, nd.b); }
  }
  return HIT;
}
function visible(p, q) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], Ld = Math.hypot(d[0], d[1], d[2]);
  d[0] /= Ld; d[1] /= Ld; d[2] /= Ld;
  return trace(p, d, Ld - 2e-3, true).id < 0;
}
function cosineDir(n) {
  const u = rnd(), v = rnd(), r = Math.sqrt(u), a = 2 * Math.PI * v;
  let t = Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [0, -n[2], n[1]];
  const tl = Math.hypot(t[0], t[1], t[2]); t = [t[0] / tl, t[1] / tl, t[2] / tl];
  const bt = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  const ca = r * Math.cos(a), sa = r * Math.sin(a), cz = Math.sqrt(Math.max(0, 1 - u));
  const d = [t[0] * ca + bt[0] * sa + n[0] * cz, t[1] * ca + bt[1] * sa + n[1] * cz, t[2] * ca + bt[2] * sa + n[2] * cz];
  const l = Math.hypot(d[0], d[1], d[2]); return [d[0] / l, d[1] / l, d[2] / l];
}
function duskSky(d) {
  const y = d[1];
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const zen = [0.10, 0.13, 0.30], mid = [0.42, 0.30, 0.46], hor = [1.15, 0.52, 0.26];
  const m1 = sm(0, 0.16, y), m2 = sm(0.12, 0.6, y);
  const c = [0, 1, 2].map((k) => { const a = hor[k] + (mid[k] - hor[k]) * m1; return a + (zen[k] - a) * m2; });
  const hl = Math.hypot(d[0], d[2]) || 1, sl = Math.hypot(0.42, 1);
  const g = Math.pow(Math.max((d[0] * 0.42 - d[2] * 1) / (hl * sl), 0), 18) * Math.exp(-Math.max(y, 0) * 9);
  return [c[0] + 1.3 * g, c[1] + 0.55 * g, c[2] + 0.2 * g];
}
// direct light at p with normal n, as irradiance / pi; the monitor's share goes to mon
function direct(p, n, mon) {
  const e = [0, 0, 0]; mon[0] = mon[1] = mon[2] = 0;
  const po = [p[0] + n[0] * 2e-3, p[1] + n[1] * 2e-3, p[2] + n[2] * 2e-3];
  // the bulb in the shade, jittered for a soft shadow
  {
    const q = [L.bulbPos[0] + (rnd() - 0.5) * 0.08, L.bulbPos[1] + (rnd() - 0.5) * 0.08, L.bulbPos[2] + (rnd() - 0.5) * 0.08];
    const d = [q[0] - po[0], q[1] - po[1], q[2] - po[2]], L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], il = 1 / Math.sqrt(L2);
    const c = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) * il;
    if (c > 0 && visible(po, q)) for (let k = 0; k < 3; k++) e[k] += L.bulbI[k] * c / (Math.max(L2, 0.012) * Math.PI);
  }
  // the two LED strips
  for (const s of L.leds) {
    const u = rnd(), N = s.n;
    const q = [s.a[0] + (s.b[0] - s.a[0]) * u + N[0] * 0.004, s.a[1] + (s.b[1] - s.a[1]) * u + N[1] * 0.004, s.a[2] + (s.b[2] - s.a[2]) * u + N[2] * 0.004];
    const d = [q[0] - po[0], q[1] - po[1], q[2] - po[2]], L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], il = 1 / Math.sqrt(L2);
    const c = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) * il, ce = -(N[0] * d[0] + N[1] * d[1] + N[2] * d[2]) * il;
    if (c > 0 && ce > 0 && visible(po, q)) { const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]); for (let k = 0; k < 3; k++) e[k] += L.ledI[k] * len * c * ce / (L2 * Math.PI); }
  }
  // the lamp's fabric shade glows: sample it as a light (an open tube), never by luck
  if (L.shade) {
    const S = L.shade, a = rnd() * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a), hy = (rnd() * 2 - 1) * S.hh;
    const q = [S.c[0] + ca * (S.r + 0.004), S.c[1] + hy, S.c[2] + sa * (S.r + 0.004)];
    const d = [q[0] - po[0], q[1] - po[1], q[2] - po[2]], L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], il = 1 / Math.sqrt(L2);
    const c = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) * il, ce = -(ca * d[0] + sa * d[2]) * il;
    if (c > 0 && ce > 0 && visible(po, q)) { const area = 2 * Math.PI * S.r * 2 * S.hh; for (let k = 0; k < 3; k++) e[k] += S.Le[k] * area * c * ce / (L2 * Math.PI); }
  }
  // the monitor, a lit rectangle facing +z
  {
    const M = L.mon, ux = (rnd() - 0.5) * M.size[0], uy = (rnd() - 0.5) * M.size[1];
    const q = [M.c[0] + ux, M.c[1] + uy, M.c[2] + 0.012];
    const d = [q[0] - po[0], q[1] - po[1], q[2] - po[2]], L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], il = 1 / Math.sqrt(L2);
    const c = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) * il, ce = -d[2] * il;
    if (c > 0 && ce > 0 && visible(po, q)) for (let k = 0; k < 3; k++) mon[k] += M.L[k] * M.size[0] * M.size[1] * c * ce / (L2 * Math.PI);
  }
  return e;
}
const DIRECT_N = 4;   // light samples at the first hit
function sample(px, py, pz, nx, ny, nz, bounces, base, mon, ibase, imon) {
  let p = [px, py, pz], n = [nx, ny, nz];
  const thr = [1, 1, 1], m = [0, 0, 0];
  for (let bounce = 0; bounce < bounces; bounce++) {
    // the first hit takes several light samples: direct light is what the eye reads most, and its
    // noise is what the filter leaves as blotches on the walls by the lamp
    let e;
    if (bounce === 0) {
      e = [0, 0, 0]; const mm = [0, 0, 0];
      for (let j = 0; j < DIRECT_N; j++) { const mj = [0, 0, 0], ej = direct(p, n, mj); for (let k = 0; k < 3; k++) { e[k] += ej[k] / DIRECT_N; mm[k] += mj[k] / DIRECT_N; } }
      for (let k = 0; k < 3; k++) m[k] = mm[k];
    } else e = direct(p, n, m);
    // light found after a bounce is clamped: a path that grazes the bulb inside its shade would
    // otherwise leave a bright speck the denoise cannot hide
    // direct light and bounced light are kept apart: the bounced part is filtered much harder
    if (bounce === 0) { for (let k = 0; k < 3; k++) { base[k] += e[k]; mon[k] += m[k]; } }
    else for (let k = 0; k < 3; k++) { ibase[k] += Math.min(1.5, thr[k] * e[k]); imon[k] += Math.min(1.5, thr[k] * m[k]); }
    if (bounce === bounces - 1) break;
    const rd = cosineDir(n);
    const o = [p[0] + n[0] * 2e-3, p[1] + n[1] * 2e-3, p[2] + n[2] * 2e-3];
    const h = trace(o, rd, 1e9, false);
    if (h.id < 0) { const s = duskSky(rd); for (let k = 0; k < 3; k++) ibase[k] += thr[k] * s[k] * L.sky; break; }   // out of the window
    const pr = P[h.id];
    if (pr.glow > 0) break;   // the glowing shade is sampled as a light at every vertex; hitting it ends the path
    for (let k = 0; k < 3; k++) thr[k] *= pr.col[k];
    p = [o[0] + rd[0] * h.t, o[1] + rd[1] * h.t, o[2] + rd[2] * h.t]; n = [h.n[0], h.n[1], h.n[2]];
  }
}

self.onmessage = (ev) => {
  const { prims, n, light, texels, samples, bounces, seed } = ev.data;
  prep(prims, n); L = light; rs = (seed * 2654435761) >>> 0 || 1;
  const count = texels.length / 6;
  const base = new Float32Array(count * 3), mon = new Float32Array(count * 3), ibase = new Float32Array(count * 3), imon = new Float32Array(count * 3);
  const b = [0, 0, 0], m = [0, 0, 0], ib = [0, 0, 0], im = [0, 0, 0];
  let last = performance.now();
  for (let i = 0; i < count; i++) {
    b[0] = b[1] = b[2] = m[0] = m[1] = m[2] = ib[0] = ib[1] = ib[2] = im[0] = im[1] = im[2] = 0;
    const o = i * 6;
    for (let s = 0; s < samples; s++) sample(texels[o], texels[o + 1], texels[o + 2], texels[o + 3], texels[o + 4], texels[o + 5], bounces, b, m, ib, im);
    for (let k = 0; k < 3; k++) { base[i * 3 + k] = b[k] / samples; mon[i * 3 + k] = m[k] / samples; ibase[i * 3 + k] = ib[k] / samples; imon[i * 3 + k] = im[k] / samples; }
    if ((i & 1023) === 0 && performance.now() - last > 500) { last = performance.now(); self.postMessage({ progress: i / count }); }
  }
  self.postMessage({ base, mon, ibase, imon }, [base.buffer, mon.buffer, ibase.buffer, imon.buffer]);
};
