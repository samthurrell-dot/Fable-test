// engine/meshkit.js
// Small mesh builders for made objects: bevelled boxes, cylinders, lathes, extruded outlines (with
// an ear-clipping triangulator, so concave outlines like a heart cam work), deformed spheres and
// tubes swept along a path. Every builder returns { pos: number[], nrm: number[], idx: number[] }
// in the part's own space; merge() joins meshes and transform() moves one.
//
// Shading in the build is done in each part's own space (wood grain, ply layers, pencil lines), so
// these meshes carry no texture coordinates: the local position is the coordinate.

const TAU = Math.PI * 2;
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function mesh() { return { pos: [], nrm: [], idx: [] }; }
function addV(m, p, n) { m.pos.push(p[0], p[1], p[2]); m.nrm.push(n[0], n[1], n[2]); return m.pos.length / 3 - 1; }

export function merge(...ms) {
  const out = mesh();
  for (const m of ms) {
    const base = out.pos.length / 3;
    out.pos.push(...m.pos); out.nrm.push(...m.nrm);
    for (const i of m.idx) out.idx.push(i + base);
  }
  return out;
}
// apply a 4x4 column-major matrix (and its rotation part to normals; no non-uniform scale)
export function transform(m, M) {
  const out = mesh();
  for (let i = 0; i < m.pos.length; i += 3) {
    const x = m.pos[i], y = m.pos[i + 1], z = m.pos[i + 2];
    out.pos.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]);
    const a = m.nrm[i], b = m.nrm[i + 1], c = m.nrm[i + 2];
    const n = norm([M[0] * a + M[4] * b + M[8] * c, M[1] * a + M[5] * b + M[9] * c, M[2] * a + M[6] * b + M[10] * c]);
    out.nrm.push(...n);
  }
  out.idx = m.idx.slice();
  return out;
}
export function translate(m, t) { return transform(m, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]); }

// A box centred at the origin, size w x h x d, with every edge rounded by r, so light catches the
// edges the way it does on a sanded part. Built as the inner box grown by a ball of radius r: each
// face carries half of each rounded edge (up to 45 degrees), so neighbouring faces meet exactly.
export function roundedBox(w, h, d, r = 0.05, seg = 2) {
  const m = mesh(), hx = w / 2, hy = h / 2, hz = d / 2;
  r = Math.min(r, hx * 0.49, hy * 0.49, hz * 0.49);
  const inner = [hx - r, hy - r, hz - r];
  const faces = [
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  ];
  // grid steps along one face axis: the corner at the minus side (t 1 -> 0), then the plus side
  const g = [];
  for (let i = 0; i <= seg; i++) g.push({ a: -1, t: 1 - i / seg });
  for (let i = 0; i <= seg; i++) g.push({ a: 1, t: i / seg });
  const R = g.length;
  const comp = (vec) => vec.findIndex((x) => x !== 0);
  for (const f of faces) {
    const base = m.pos.length / 3, ku = comp(f.u), kv = comp(f.v);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const gu = g[i], gv = g[j];
      const q = [f.n[0] * inner[0], f.n[1] * inner[1], f.n[2] * inner[2]];
      q[ku] += f.u[ku] * gu.a * inner[ku];
      q[kv] += f.v[kv] * gv.a * inner[kv];
      const au = gu.a * gu.t * Math.PI / 4, av = gv.a * gv.t * Math.PI / 4;
      const dv = norm([0, 1, 2].map((k) => f.n[k] + f.u[k] * Math.tan(au) + f.v[k] * Math.tan(av)));
      addV(m, [q[0] + dv[0] * r, q[1] + dv[1] * r, q[2] + dv[2] * r], dv);
    }
    for (let j = 0; j < R - 1; j++) for (let i = 0; i < R - 1; i++) {
      const a = base + j * R + i, b = a + 1, c = a + R, e = c + 1;
      m.idx.push(a, b, e, a, e, c);
    }
  }
  return m;
}

// A cylinder along y, radius r, from y0 to y1, with caps (bevelled by bev).
export function cylinder(r, y0, y1, seg = 24, bev = 0) {
  const prof = bev > 0
    ? [[0, y0], [r - bev, y0], [r - bev * 0.3, y0 + bev * 0.3], [r, y0 + bev], [r, y1 - bev], [r - bev * 0.3, y1 - bev * 0.3], [r - bev, y1], [0, y1]]
    : [[0, y0], [r, y0], [r, y0], [r, y1], [r, y1], [0, y1]];
  return lathe(prof, seg, { sharp: bev > 0 ? [] : [1, 3] });
}

// A surface of revolution about y from a profile [[r, y], ...]. sharp: indices where the profile
// has a crease (normals not smoothed across it; the point is doubled).
export function lathe(profile, seg = 32, { sharp = [] } = {}) {
  const m = mesh();
  const P = [];
  profile.forEach((p, i) => { P.push(p); if (sharp.includes(i)) P.push(p); });
  const n = P.length;
  // profile normals (in the r-y plane)
  const pn = P.map((p, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
    let prev = i > 0 ? sub([p[0], p[1], 0], [a[0], a[1], 0]) : null, next = i < n - 1 ? sub([b[0], b[1], 0], [p[0], p[1], 0]) : null;
    // a doubled point takes its normal from one side only
    if (i > 0 && P[i - 1][0] === p[0] && P[i - 1][1] === p[1]) prev = null;
    if (i < n - 1 && P[i + 1][0] === p[0] && P[i + 1][1] === p[1]) next = null;
    const t = norm([(prev ? prev[0] : 0) + (next ? next[0] : 0), (prev ? prev[1] : 0) + (next ? next[1] : 0), 0]);
    return [t[1], -t[0]];      // outward for a profile that runs bottom to top
  });
  for (let j = 0; j <= seg; j++) {
    const a = (j / seg) * TAU, c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < n; i++) addV(m, [P[i][0] * c, P[i][1], P[i][0] * s], norm([pn[i][0] * c, pn[i][1], pn[i][0] * s]));
  }
  for (let j = 0; j < seg; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + n;
    if (P[i][0] === P[i + 1][0] && P[i][1] === P[i + 1][1]) continue;
    m.idx.push(a, a + 1, b + 1, a, b + 1, b);
  }
  return m;
}

// Ear clipping for a simple polygon [[x, y], ...] (either winding). Returns triangle indices.
export function triangulate(poly) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const V = [...Array(n).keys()];
  if (area < 0) V.reverse();
  const out = [];
  const isEar = (i0, i1, i2) => {
    const a = poly[i0], b = poly[i1], c = poly[i2];
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-12) return false;
    for (const k of V) {
      if (k === i0 || k === i1 || k === i2) continue;
      const p = poly[k];
      const d1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const d2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
      const d3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
      if (d1 >= 0 && d2 >= 0 && d3 >= 0) return false;
    }
    return true;
  };
  let guard = 0;
  while (V.length > 3 && guard++ < 20000) {
    let cut = false;
    for (let i = 0; i < V.length; i++) {
      const i0 = V[(i + V.length - 1) % V.length], i1 = V[i], i2 = V[(i + 1) % V.length];
      if (isEar(i0, i1, i2)) { out.push(i0, i1, i2); V.splice(i, 1); cut = true; break; }
    }
    if (!cut) break;   // degenerate: give up on the rest
  }
  if (V.length === 3) out.push(V[0], V[1], V[2]);
  return { tris: out, ccw: area >= 0 };
}

// An outline in the xy plane extruded along z from -d/2 to d/2, with a small round on the edges
// (bev) so it reads as sanded. Holes are not supported.
export function extrude(outline, d, { bev = 0.04 } = {}) {
  const m = mesh(), n = outline.length;
  const { tris } = triangulate(outline);
  let area = 0;
  for (let i = 0; i < n; i++) { const a = outline[i], b = outline[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sgn = area >= 0 ? 1 : -1;
  // outward normals of the outline (2D)
  const on = outline.map((p, i) => {
    const a = outline[(i + n - 1) % n], b = outline[(i + 1) % n];
    const t = norm([b[0] - a[0], b[1] - a[1], 0]);
    return [t[1] * sgn, -t[0] * sgn];
  });
  const hz = d / 2, b = Math.min(bev, hz * 0.45);
  // caps, shrunk by the bevel
  for (const side of [1, -1]) {
    const base = m.pos.length / 3;
    outline.forEach((p, i) => addV(m, [p[0] - on[i][0] * b, p[1] - on[i][1] * b, side * hz], [0, 0, side]));
    for (let k = 0; k < tris.length; k += 3) {
      const [a, c, e] = [tris[k], tris[k + 1], tris[k + 2]];
      if (side === 1) m.idx.push(base + a, base + c, base + e); else m.idx.push(base + a, base + e, base + c);
    }
  }
  // the side wall in rings from the front cap round the bevel, down the wall, round to the back
  const ringPos = (p, nrm, t) => {
    // t from 0 (front cap) to 1 (back cap)
    let z, inset, nz;
    if (t < 0.2) { const a = (t / 0.2) * Math.PI / 2; z = hz - b + Math.cos(a) * b; inset = b - Math.sin(a) * b; nz = Math.cos(a); }
    else if (t > 0.8) { const a = ((1 - t) / 0.2) * Math.PI / 2; z = -hz + b - Math.cos(a) * b; inset = b - Math.sin(a) * b; nz = -Math.cos(a); }
    else { z = hz - b - ((t - 0.2) / 0.6) * (d - 2 * b); inset = 0; nz = 0; }
    const s = Math.sqrt(Math.max(0, 1 - nz * nz));
    return { p: [p[0] - nrm[0] * inset, p[1] - nrm[1] * inset, z], n: norm([nrm[0] * s, nrm[1] * s, nz]) };
  };
  const ts = [0, 0.07, 0.14, 0.2, 0.8, 0.86, 0.93, 1];
  const base = m.pos.length / 3, R = ts.length;
  for (let i = 0; i <= n; i++) {
    const k = i % n;
    for (const t of ts) { const r = ringPos(outline[k], on[k], t); addV(m, r.p, r.n); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < R - 1; j++) {
    const a = base + i * R + j, c = base + (i + 1) * R + j;
    // counter-clockwise seen from outside, whichever way the outline runs
    if (sgn > 0) m.idx.push(a, c + 1, c, a, a + 1, c + 1); else m.idx.push(a, c, c + 1, a, c + 1, a + 1);
  }
  return m;
}

// A sphere of radius 1 shaped by fn(p) -> new point (normals from finite differences on the grid).
export function shapedSphere(fn, seg = 32, rings = 20) {
  const m = mesh(), grid = [];
  for (let j = 0; j <= rings; j++) {
    const v = j / rings, th = v * Math.PI;
    for (let i = 0; i <= seg; i++) {
      const u = i / seg, ph = u * TAU;
      grid.push(fn([Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)], u, v));
    }
  }
  const W = seg + 1;
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) {
    const p = grid[j * W + i];
    const pu = sub(grid[j * W + ((i + 1) % seg)], grid[j * W + ((i - 1 + seg) % seg)]);
    const pv = sub(grid[Math.min(rings, j + 1) * W + i], grid[Math.max(0, j - 1) * W + i]);
    let n = norm(cross(pu, pv));   // outward (u runs east, v runs south)
    if (j === 0) n = norm(sub(grid[W + i], grid[0])).map((x) => -x);
    if (j === rings) n = norm(sub(grid[rings * W + i], grid[(rings - 1) * W + i]));
    addV(m, p, n);
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = j * W + i, b = a + 1, c = a + W, e = c + 1;
    m.idx.push(a, b, e, a, e, c);   // counter-clockwise from outside
  }
  return m;
}

// A round tube of radius r swept along a path of points (a wire, a string).
export function tube(path, r, seg = 8) {
  const m = mesh(), n = path.length;
  let prevN = null;
  for (let i = 0; i < n; i++) {
    const p = path[i], t = norm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]));
    // parallel transport of the frame so the tube does not twist
    let nx = prevN ? norm(sub(prevN, t.map((x) => x * (prevN[0] * t[0] + prevN[1] * t[1] + prevN[2] * t[2])))) : norm(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    prevN = nx;
    const bx = cross(t, nx);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * TAU, c = Math.cos(a), s = Math.sin(a);
      const d = [nx[0] * c + bx[0] * s, nx[1] * c + bx[1] * s, nx[2] * c + bx[2] * s];
      addV(m, [p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r], d);
    }
  }
  const W = seg + 1;
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) {
    const a = i * W + k, b = a + 1, c = a + W, e = c + 1;
    m.idx.push(a, c, e, a, e, b);
  }
  return m;
}
