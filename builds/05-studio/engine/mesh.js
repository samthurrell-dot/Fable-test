// engine/mesh.js
// Geometry made in code: surfaces of revolution, rounded boxes, tubes along a path, flat
// shapes with thickness. Every builder returns the same plain mesh:
//   { pos: [], nrm: [], uv: [], uv2: [], idx: [] }
// uv  - where the print (or texture) is read. Builders take uvRect = [u0, v0, u1, v1] so many
//       parts can share one painted atlas.
// uv2 - a unique, non-overlapping layout of the surface inside [0,1]^2, used for baked light.
// No dependencies apart from plain arrays; no scene knowledge.

export function empty() { return { pos: [], nrm: [], uv: [], uv2: [], idx: [] }; }

const lerp = (a, b, t) => a + (b - a) * t;
const mapRect = (r, u, v) => (r ? [lerp(r[0], r[2], u), lerp(r[1], r[3], v)] : [u, v]);

function push(m, p, n, uv, uv2) {
  m.pos.push(p[0], p[1], p[2]);
  m.nrm.push(n[0], n[1], n[2]);
  m.uv.push(uv[0], uv[1]);
  m.uv2.push(uv2[0], uv2[1]);
  return m.pos.length / 3 - 1;
}

// A grid of (cols+1) x (rows+1) vertices, joined into quads. f(i, j) -> { p, n, uv, uv2 }.
function grid(m, cols, rows, f, flip = false) {
  const base = m.pos.length / 3;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const v = f(i, j);
    push(m, v.p, v.n, v.uv, v.uv2);
  }
  const w = cols + 1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = base + j * w + i, b = a + 1, c = a + w, d = c + 1;
    if (flip) m.idx.push(a, b, c, b, d, c);
    else m.idx.push(a, c, b, b, c, d);
  }
}

// Surface of revolution about the y axis. profile: [[radius, y], ...] from bottom to top.
// Normals come from the profile's slope, so a sharp corner needs its point given twice.
// opts: seg (around), uvRect, uv2Rect, arc (radians, default full turn), start angle a0,
//       sx, sz (stretch the circle into an ellipse).
export function lathe(profile, opts = {}) {
  const m = empty();
  const seg = opts.seg || 32, arc = opts.arc ?? Math.PI * 2, a0 = opts.a0 || 0;
  const sx = opts.sx || 1, sz = opts.sz || 1;
  const len = [0];
  for (let k = 1; k < profile.length; k++) {
    len.push(len[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  }
  const total = len[len.length - 1] || 1;
  const tang = profile.map((p, k) => {
    const a = profile[Math.max(0, k - 1)], b = profile[Math.min(profile.length - 1, k + 1)];
    let dr = b[0] - a[0], dy = b[1] - a[1];
    // a repeated point marks a crease: use the one-sided slope
    if (k > 0 && k < profile.length - 1) {
      const prevSame = Math.hypot(p[0] - a[0], p[1] - a[1]) < 1e-9;
      const nextSame = Math.hypot(p[0] - b[0], p[1] - b[1]) < 1e-9;
      if (prevSame) { dr = b[0] - p[0]; dy = b[1] - p[1]; }
      if (nextSame) { dr = p[0] - a[0]; dy = p[1] - a[1]; }
    }
    const l = Math.hypot(dr, dy) || 1;
    return [dr / l, dy / l];
  });
  grid(m, seg, profile.length - 1, (i, j) => {
    const u = i / seg, a = a0 + u * arc;
    const c = Math.cos(a), s = Math.sin(a);
    const [r, y] = profile[j];
    const [tr, ty] = tang[j];
    // outward normal of the profile, (ty, -tr) in (r, y)
    let nx = ty * c / sx, ny = -tr, nz = ty * s / sz;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const v = len[j] / total;
    return { p: [r * c * sx, y, r * s * sz], n: [nx / nl, ny / nl, nz / nl], uv: mapRect(opts.uvRect, u, v), uv2: mapRect(opts.uv2Rect, u, v) };
  });
  return m;
}

// Box with rounded edges, centred on the origin. w, h, d full sizes; r edge radius; n quads per face side.
// uv: each face 0..1 (then mapped through uvRect[face] if an array of six rects is given, or one rect).
// uv2: the six faces laid out in a 3 x 2 grid.
export function roundedBox(w, h, d, r, opts = {}) {
  const m = empty();
  const n = opts.n || 6;
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const ix = Math.max(hx - r, 0), iy = Math.max(hy - r, 0), iz = Math.max(hz - r, 0);
  // face: axis, sign, and two in-plane axes
  const faces = [
    [0, 1, 2, 1], [0, -1, 2, 1], [1, 1, 0, 2], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 0, 1],
  ];
  const half = [hx, hy, hz], inner = [ix, iy, iz];
  faces.forEach(([ax, sg, ua, va], f) => {
    const rect = Array.isArray(opts.uvRect?.[0]) ? opts.uvRect[f] : opts.uvRect;
    const col = f % 3, row = (f / 3) | 0;
    const r2 = [col / 3 + 0.004, row / 2 + 0.004, (col + 1) / 3 - 0.004, (row + 1) / 2 - 0.004];
    grid(m, n, n, (i, j) => {
      const s = i / n, t = j / n;
      const p = [0, 0, 0];
      p[ax] = half[ax] * sg;
      p[ua] = lerp(-half[ua], half[ua], s);
      p[va] = lerp(-half[va], half[va], t);
      // pull towards the inner box, then push out by r
      const q = [Math.max(-inner[0], Math.min(inner[0], p[0])), Math.max(-inner[1], Math.min(inner[1], p[1])), Math.max(-inner[2], Math.min(inner[2], p[2]))];
      let dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const pos = [q[0] + dx * r, q[1] + dy * r, q[2] + dz * r];
      return { p: pos, n: [dx, dy, dz], uv: mapRect(rect, s, t), uv2: mapRect(r2, s, t) };
    }, (ax === 0 && sg < 0) || (ax === 1 && sg > 0) || (ax === 2 && sg < 0) ? false : true);
  });
  return m;
}

// A round tube along a path of points (open), radius may be a number or f(t).
export function tube(points, radius, opts = {}) {
  const m = empty();
  const seg = opts.seg || 10;
  const N = points.length;
  const rad = typeof radius === 'function' ? radius : () => radius;
  // parallel-transport frames
  const T = points.map((p, k) => {
    const a = points[Math.max(0, k - 1)], b = points[Math.min(N - 1, k + 1)];
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
    return [d[0] / l, d[1] / l, d[2] / l];
  });
  let up = Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const frames = [];
  for (let k = 0; k < N; k++) {
    const t = T[k];
    let nx = cross(up, t); let l = Math.hypot(...nx) || 1; nx = nx.map((x) => x / l);
    const ny = cross(t, nx);
    frames.push([nx, ny]);
    up = ny;
  }
  let len = [0];
  for (let k = 1; k < N; k++) len.push(len[k - 1] + Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1], points[k][2] - points[k - 1][2]));
  const total = len[N - 1] || 1;
  grid(m, seg, N - 1, (i, j) => {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const [nx, ny] = frames[j];
    const n = [nx[0] * c + ny[0] * s, nx[1] * c + ny[1] * s, nx[2] * c + ny[2] * s];
    const r = rad(len[j] / total);
    const p = points[j];
    return { p: [p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, uv: mapRect(opts.uvRect, i / seg, len[j] / total), uv2: mapRect(opts.uv2Rect, i / seg, len[j] / total) };
  }, true);
  return m;
}

// A flat shape (polygon in x,y, counter-clockwise) given a thickness along z, with a slightly
// rounded rim. uv over the front face is the shape's bounding box, mapped through uvRect.
export function slab(shape, thick, opts = {}) {
  const m = empty();
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const [x, y] of shape) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  const bu = (x) => (x - minx) / (maxx - minx || 1), bv = (y) => (y - miny) / (maxy - miny || 1);
  const tris = earcut(shape);
  const hz = thick / 2;
  for (const side of [1, -1]) {
    const base = m.pos.length / 3;
    for (const [x, y] of shape) {
      const uv = mapRect(opts.uvRect, side > 0 ? bu(x) : 1 - bu(x), bv(y));
      const uv2 = [(side > 0 ? 0 : 0.5) + bu(x) * 0.48, bv(y) * 0.9];
      push(m, [x, y, hz * side], [0, 0, side], uv, uv2);
    }
    for (let k = 0; k < tris.length; k += 3) {
      if (side > 0) m.idx.push(base + tris[k], base + tris[k + 1], base + tris[k + 2]);
      else m.idx.push(base + tris[k], base + tris[k + 2], base + tris[k + 1]);
    }
  }
  // rim: the cut edge of the sheet, bare metal (uv points at rimUV if given)
  const N = shape.length;
  const base = m.pos.length / 3;
  for (let k = 0; k <= N; k++) {
    const p = shape[k % N], a = shape[(k - 1 + N) % N], b = shape[(k + 1) % N];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    const n = [ty / l, -tx / l, 0];
    const u = k / N;
    const ruv = opts.rimUV || mapRect(opts.uvRect, bu(p[0]), bv(p[1]));
    push(m, [p[0], p[1], hz], n, ruv, [u, 0.92]);
    push(m, [p[0], p[1], -hz], n, ruv, [u, 0.99]);
  }
  for (let k = 0; k < N; k++) {
    const a = base + k * 2, b = a + 1, c = a + 2, d = a + 3;
    m.idx.push(a, b, c, b, d, c);
  }
  return m;
}

// Ear clipping for a simple polygon [[x,y],...] (counter-clockwise). Returns triangle indices.
export function earcut(poly) {
  const n = poly.length, idx = [...Array(n).keys()], out = [];
  let area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area < 0) idx.reverse();
  const inside = (p, a, b, c) => {
    const d1 = (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]);
    const d2 = (p[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (p[1] - c[1]);
    const d3 = (p[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (p[1] - a[1]);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i - 1 + idx.length) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = poly[ia], b = poly[ib], c = poly[ic];
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 0) continue;
      let ok = true;
      for (const j of idx) { if (j === ia || j === ib || j === ic) continue; if (inside(poly[j], a, b, c)) { ok = false; break; } }
      if (!ok) continue;
      out.push(ia, ib, ic);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

export function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

// Applies a column-major 4x4 matrix (rotation, translation, uniform or non-uniform scale).
export function transform(mesh, mt) {
  const out = { pos: [], nrm: [], uv: mesh.uv.slice(), uv2: mesh.uv2.slice(), idx: mesh.idx.slice() };
  // normal matrix: inverse transpose of the upper 3x3
  const a = mt[0], b = mt[4], c = mt[8], d = mt[1], e = mt[5], f = mt[9], g = mt[2], h = mt[6], i = mt[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const D = -(b * i - c * h), E = a * i - c * g, F = -(a * h - b * g);
  const G = b * f - c * e, H = -(a * f - c * d), I = a * e - b * d;
  for (let k = 0; k < mesh.pos.length; k += 3) {
    const x = mesh.pos[k], y = mesh.pos[k + 1], z = mesh.pos[k + 2];
    out.pos.push(mt[0] * x + mt[4] * y + mt[8] * z + mt[12], mt[1] * x + mt[5] * y + mt[9] * z + mt[13], mt[2] * x + mt[6] * y + mt[10] * z + mt[14]);
    const nx = mesh.nrm[k], ny = mesh.nrm[k + 1], nz = mesh.nrm[k + 2];
    let ox = A * nx + B * ny + C * nz, oy = D * nx + E * ny + F * nz, oz = G * nx + H * ny + I * nz;
    const l = Math.hypot(ox, oy, oz) || 1;
    out.nrm.push(ox / l, oy / l, oz / l);
  }
  // a mirror flips the winding
  const det = a * A + b * B + c * C;
  if (det < 0) for (let k = 0; k < out.idx.length; k += 3) { const t = out.idx[k + 1]; out.idx[k + 1] = out.idx[k + 2]; out.idx[k + 2] = t; }
  return out;
}

export function merge(list) {
  const m = empty();
  for (const s of list) {
    const base = m.pos.length / 3;
    m.pos.push(...s.pos); m.nrm.push(...s.nrm); m.uv.push(...s.uv); m.uv2.push(...s.uv2);
    for (const i of s.idx) m.idx.push(i + base);
  }
  return m;
}

// Moves every uv2 into rect [u0, v0, u1, v1] (for packing several meshes into one light atlas).
export function packUV2(mesh, rect) {
  for (let k = 0; k < mesh.uv2.length; k += 2) {
    mesh.uv2[k] = lerp(rect[0], rect[2], mesh.uv2[k]);
    mesh.uv2[k + 1] = lerp(rect[1], rect[3], mesh.uv2[k + 1]);
  }
  return mesh;
}

// Interleaved Float32Array: pos3 nrm3 uv2 uv2b2 (10 floats per vertex), and Uint32Array indices.
export function pack(mesh) {
  const n = mesh.pos.length / 3, v = new Float32Array(n * 10);
  for (let k = 0; k < n; k++) {
    v.set(mesh.pos.slice(k * 3, k * 3 + 3), k * 10);
    v.set(mesh.nrm.slice(k * 3, k * 3 + 3), k * 10 + 3);
    v[k * 10 + 6] = mesh.uv[k * 2]; v[k * 10 + 7] = mesh.uv[k * 2 + 1];
    v[k * 10 + 8] = mesh.uv2[k * 2]; v[k * 10 + 9] = mesh.uv2[k * 2 + 1];
  }
  return { verts: v, idx: new Uint32Array(mesh.idx), count: mesh.idx.length };
}

// Small matrix makers for building parts (column-major, same as engine/mat4.js).
export function T(x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; }
export function S(x, y, z) { return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]; }
export function RX(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
export function RY(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
export function RZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
export function M(...ms) {
  // M(a, b, c) = a * b * c (c is applied first)
  let o = ms[0];
  for (let k = 1; k < ms.length; k++) {
    const a = o, b = ms[k], r = new Array(16);
    for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) r[c * 4 + rr] = a[rr] * b[c * 4] + a[4 + rr] * b[c * 4 + 1] + a[8 + rr] * b[c * 4 + 2] + a[12 + rr] * b[c * 4 + 3];
    o = r;
  }
  return o;
}
