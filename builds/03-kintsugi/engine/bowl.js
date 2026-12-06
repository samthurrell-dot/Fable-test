// engine/bowl.js
// A thrown tea bowl as a grid over its surface, broken by fracture into shards, and mended with
// gold. Pure maths and arrays: no WebGL, no scene. Units are metres.
//
//   const bowl = createBowl({ seed });           // the shape, the grid, an unbroken state
//   const fr = fracture(bowl, hitNode, seed);    // shard label per cell, walls, gold times
//   const meshes = shardMeshes(bowl, fr);        // one mesh per shard, in the shard's own frame
//   mend(bowl, fr);                              // fold the new seams and fills into the bowl
//
// The surface is a grid of NT x NV cells over (angle, v): v runs along the bowl's profile from
// the middle of the base (v = 0) to the rim (v = 1). Every grid node has an outer point (the
// outside of the bowl, foot ring included) and an inner point (the inside), so a cell is a
// little block of wall. A shard is a set of cells; where two shards meet, the block's side is
// a broken face of bare clay. Cracks run along cell edges; the nodes on a crack are smoothed
// along it so the crack is a clean curve, not a staircase, and every shard shares the moved
// nodes, so the pieces still fit.

export const NT = 192;            // cells around (more: finer cracks, more triangles)
export const NV = 64;             // cells from the middle of the base to the rim
export const RIM_Y = 0.078;       // height of the rim (8 cm tea bowl)

// ---- small maths
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// seeded random numbers (mulberry32)
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// smooth 3D value noise, for wandering crack paths and seam widths
function hash3(x, y, z) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
    r += hash3(xi + dx, yi + dy, zi + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r;
}

// ---- the profile: inner and outer section of the wall, as (radius, height) points.
// The outside has the foot ring: a ring of bare clay the bowl stands on, hollow inside.
const INNER = [[0, 0.0165], [0.012, 0.0168], [0.024, 0.0185], [0.036, 0.0235], [0.046, 0.031], [0.054, 0.0415], [0.0595, 0.054], [0.0625, 0.066], [0.0638, RIM_Y]];
const OUTER = [[0, 0.0062], [0.0175, 0.0066], [0.0198, 0.0058], [0.0206, 0.0012], [0.0218, 0.0], [0.0258, 0.0], [0.0269, 0.0014], [0.0272, 0.0072],
  [0.033, 0.0102], [0.042, 0.0158], [0.051, 0.0245], [0.0585, 0.0365], [0.0636, 0.05], [0.0666, 0.064], [0.0678, RIM_Y]];
// the point of each section that marks where the wall proper begins (outer: top of the foot ring)
const OUTER_MARK = 7, INNER_MARK = 3;
const V_MARK = 0.34;              // v at that point: the base and foot take a third of the grid

function catmull(pts, n) {
  // a smooth curve through the points, n samples per span
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}
// sample a polyline at arc-length fraction f
function atFraction(poly, cum, f) {
  const L = cum[cum.length - 1] * f;
  let i = 1; while (i < cum.length - 1 && cum[i] < L) i++;
  const t = (L - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
  return [lerp(poly[i - 1][0], poly[i][0], t), lerp(poly[i - 1][1], poly[i][1], t)];
}
function sectionSampler(pts, mark) {
  const a = catmull(pts.slice(0, mark + 1), 8), b = catmull(pts.slice(mark), 8);
  const cumOf = (p) => { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return c; };
  const ca = cumOf(a), cb = cumOf(b);
  return (v) => (v <= V_MARK ? atFraction(a, ca, v / V_MARK) : atFraction(b, cb, (v - V_MARK) / (1 - V_MARK)));
}
const innerAt = sectionSampler(INNER, INNER_MARK), outerAt = sectionSampler(OUTER, OUTER_MARK);

// v of each grid row: rows bunch a little near the rim and the foot, where the shape turns
function rowV(j) { const t = j / NV; return t; }

// ---- the bowl
// Returns { nodesO, nodesI, nrmO, nrmI, tanO, mid, theta, v, cellFill, seamT (per edge), gen, seed }
// Edges: edge e = 2 * cell + 0 is the edge between cell (i, j) and (i + 1, j) (a line of constant
// angle at i + 1), e = 2 * cell + 1 is the edge between (i, j) and (i, j + 1) (constant v).
export function createBowl({ seed = 1 } = {}) {
  const R = rng(seed);
  // the hand: a bowl that is not quite round, with a rim that rises and dips
  const ov = { a2: 0.007 * (R() - 0.3), p2: R() * TAU, a3: 0.006 * R(), p3: R() * TAU, h2: 0.0009 * (R() + 0.4), ph: R() * TAU, h5: 0.0006 * R(), lean: 0.0012 * (R() - 0.5) };
  const nNode = NT * (NV + 1);
  const nodesO = new Float32Array(nNode * 3), nodesI = new Float32Array(nNode * 3);
  const theta = new Float32Array(nNode), vv = new Float32Array(nNode);
  for (let j = 0; j <= NV; j++) {
    const v = rowV(j);
    const so = outerAt(v), si = innerAt(v);
    const up = smooth(V_MARK * 0.8, 1, v);                     // the wall wanders more as it rises
    for (let i = 0; i < NT; i++) {
      const th = (i / NT) * TAU;
      const wob = 1 + up * (ov.a2 * Math.sin(2 * th + ov.p2) + ov.a3 * Math.sin(3 * th + ov.p3));
      const dy = smooth(0.8, 1, v) * (ov.h2 * Math.sin(2 * th + ov.ph) + ov.h5 * Math.sin(5 * th + 1.3 * ov.ph)) + up * ov.lean * Math.cos(th);
      const k = (j * NT + i) * 3, c = Math.cos(th), s = Math.sin(th);
      nodesO[k] = so[0] * wob * c; nodesO[k + 1] = so[1] + dy; nodesO[k + 2] = so[0] * wob * s;
      nodesI[k] = si[0] * wob * c; nodesI[k + 1] = si[1] + dy; nodesI[k + 2] = si[0] * wob * s;
      theta[j * NT + i] = th; vv[j * NT + i] = v;
    }
  }
  const bowl = { seed, nodesO, nodesI, theta, v: vv, nNode, nCell: NT * NV,
    cellFill: new Uint8Array(NT * NV),                      // 1 where a lost chip was filled with gold
    seamT: new Float32Array(NT * NV * 2).fill(NaN),          // gold seam on this edge (NaN: none)
    seamGen: new Uint8Array(NT * NV * 2),                    // which mend put it there (1, 2, 3...)
    seamStr: new Float32Array(NT * NV * 2).fill(0.5),        // how strong that mend was (0..1)
    gen: 0, base: null };
  bowl.base = { nodesO: nodesO.slice(), nodesI: nodesI.slice() };   // before any crack smoothing
  computeNormals(bowl);
  return bowl;
}

export const nodeIndex = (i, j) => j * NT + (((i % NT) + NT) % NT);
export const cellIndex = (i, j) => j * NT + (((i % NT) + NT) % NT);
const P = (arr, n) => [arr[n * 3], arr[n * 3 + 1], arr[n * 3 + 2]];
export const outerPoint = (bowl, n) => P(bowl.nodesO, n);
export const innerPoint = (bowl, n) => P(bowl.nodesI, n);
export const midPoint = (bowl, n) => mul(add(P(bowl.nodesO, n), P(bowl.nodesI, n)), 0.5);

function computeNormals(bowl) {
  const nO = new Float32Array(bowl.nNode * 3), nI = new Float32Array(bowl.nNode * 3);
  for (let j = 0; j <= NV; j++) for (let i = 0; i < NT; i++) {
    const n = nodeIndex(i, j);
    for (const [arr, out, sign] of [[bowl.nodesO, nO, -1], [bowl.nodesI, nI, 1]]) {
      const ja = Math.max(0, j - 1), jb = Math.min(NV, j + 1);
      let tv = sub(P(arr, nodeIndex(i, jb)), P(arr, nodeIndex(i, ja)));
      let tt = sub(P(arr, nodeIndex(i + 1, j)), P(arr, nodeIndex(i - 1, j)));
      if (j === 0) { const th = bowl.theta[n]; tt = [-Math.sin(th), 0, Math.cos(th)]; tv = [Math.cos(th), 0, Math.sin(th)]; }
      let nn = norm(cross(tt, tv));
      // outside faces away from the axis and down; inside faces the axis and up
      nn = mul(nn, sign);
      if (j === 0) nn = arr === bowl.nodesO ? [0, -1, 0] : [0, 1, 0];
      out.set(nn, n * 3);
    }
  }
  bowl.nrmO = nO; bowl.nrmI = nI;
}

// the node nearest a point on the bowl (outer or inner surface), and which surface it is on
export function nearestNode(bowl, p) {
  let best = 1e9, bn = 0, inner = false;
  for (let n = 0; n < bowl.nNode; n++) {
    const dO = (bowl.nodesO[n * 3] - p[0]) ** 2 + (bowl.nodesO[n * 3 + 1] - p[1]) ** 2 + (bowl.nodesO[n * 3 + 2] - p[2]) ** 2;
    const dI = (bowl.nodesI[n * 3] - p[0]) ** 2 + (bowl.nodesI[n * 3 + 1] - p[1]) ** 2 + (bowl.nodesI[n * 3 + 2] - p[2]) ** 2;
    if (dO < best) { best = dO; bn = n; inner = false; }
    if (dI < best) { best = dI; bn = n; inner = true; }
  }
  return { node: bn, inner };
}

// ---- fracture
// The crack pattern depends on where the bowl is struck: seeds crowd round the hit (small
// shards and chips there, big pieces far away), and the distance used to share out cells is
// stretched along lines from the hit, so the pieces are wedges with cracks running away from
// it. Old gold seams are weak or strong at random along their length: weak stretches break
// again, strong ones hold. Returns { label (per cell), nShards, walls (per edge), hit, lost: [shard...] }.
export const FRACTURE = {
  seeds: 18,           // how many pieces at most (before tiny ones are merged)
  near: 0.0035,        // seeds crowd within about this distance of the hit (m)
  stretch: 0.32,       // < 1: pieces long along lines from the hit (radial cracks)
  wander: 0.0045,      // how far a crack wanders from straight (m)
  minCells: 14,        // smaller pieces are merged into a neighbour (except chips kept as lost)
  oldBreak: 0.5,       // share of old seam length that breaks again (for a mend of strength 0.5)
  weakOpen: 1.0,       // a hasty mend (strength under 0.5) opens more: cut-off oldBreak * (1 + weakOpen * (0.5 - strength))
  strongHold: 0.4,     // a careful one (over 0.5) holds more: oldBreak * (1 - strongHold * (strength - 0.5))
  chips: 4,            // extra small pieces crowded round the hit
  chipReach: 0.008,    // ...within this distance of it (m)
  chipGap: 0.0035,     // ...at least this far apart (m)
};
export function fracture(bowl, hitNode, seed, opts = {}) {
  const F = { ...FRACTURE, ...opts };
  const R = rng(seed * 7919 + 17);
  const hit = midPoint(bowl, hitNode);
  const nCell = bowl.nCell;
  // cell centres on the middle of the wall
  const cc = new Float32Array(nCell * 3);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const a = midPoint(bowl, nodeIndex(i, j)), b = midPoint(bowl, nodeIndex(i + 1, j)), c = midPoint(bowl, nodeIndex(i + 1, j + 1)), d = midPoint(bowl, nodeIndex(i, j + 1));
    cc.set(mul(add(add(a, b), add(c, d)), 0.25), cellIndex(i, j) * 3);
  }
  const C = (c) => [cc[c * 3], cc[c * 3 + 1], cc[c * 3 + 2]];
  // seeds: chosen among the cells, more of them near the hit, kept apart by a gap that grows
  // with distance from the hit
  const seeds = [];
  const want = F.seeds;
  let tries = 0;
  const hitCell = Math.min(hitNode, nCell - 1);
  seeds.push(C(hitCell));
  // a few small chips right round the point of impact (the hammer crushes a little ring)
  const ring = [];
  for (let c = 0; c < nCell; c++) { const d = len(sub(C(c), hit)); if (d > 0.002 && d < F.chipReach) ring.push(c); }
  for (let k = 0; k < 400 && seeds.length < 1 + F.chips && ring.length; k++) {
    const p = C(ring[Math.floor(R() * ring.length)]);
    if (seeds.some((s) => len(sub(s, p)) < F.chipGap)) continue;
    seeds.push(p);
  }
  while (seeds.length < want + F.chips && tries++ < 20000) {
    const c = Math.floor(R() * nCell), p = C(c), d = len(sub(p, hit));
    // keep with a chance that falls with distance (so seeds crowd near the hit)
    if (R() > Math.pow(F.near / (d + F.near), 0.9) * 2.2) continue;
    const gap = 0.006 + 0.42 * d;
    if (seeds.some((s) => len(sub(s, p)) < gap)) continue;
    seeds.push(p);
  }
  // share out the cells: nearest seed in a distance stretched along the line from the hit,
  // with a wandering offset so cracks are not straight
  const label0 = new Int32Array(nCell);
  const nz = R() * 100;
  for (let c = 0; c < nCell; c++) {
    const p = C(c);
    const rdir = norm(sub(p, hit));
    const w1 = (noise3(p[0] * 90 + nz, p[1] * 90, p[2] * 90) - 0.5) * F.wander;
    let best = 1e9, bl = 0;
    for (let s = 0; s < seeds.length; s++) {
      const d = sub(p, seeds[s]);
      const along = dot(d, rdir), side = len(sub(d, mul(rdir, along)));
      const dist = Math.sqrt(along * along * F.stretch + side * side) + w1;
      if (dist < best) { best = dist; bl = s; }
    }
    label0[c] = bl;
  }
  // walls: where labels differ, and old seams on their weak stretches
  const walls = new Uint8Array(nCell * 2);
  const onz = R() * 100;
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j), cr = cellIndex(i + 1, j);
    if (label0[c] !== label0[cr]) walls[c * 2] = 1;
    if (j < NV - 1 && label0[c] !== label0[cellIndex(i, j + 1)]) walls[c * 2 + 1] = 1;
    for (const k of [0, 1]) {
      const e = c * 2 + k;
      if (!Number.isNaN(bowl.seamT[e]) && !walls[e]) {
        const p = C(c);
        const sg = bowl.seamStr[e] - 0.5, cut = F.oldBreak * (1 - (sg < 0 ? F.weakOpen : F.strongHold) * sg);
        if (noise3(p[0] * 40 + onz, p[1] * 40, p[2] * 40) < cut) walls[e] = 2;   // breaks again
      }
    }
  }
  // shards: connected cells not split by a wall
  const label = new Int32Array(nCell).fill(-1);
  let nShards = 0;
  const stack = [];
  for (let c0 = 0; c0 < nCell; c0++) {
    if (label[c0] >= 0) continue;
    label[c0] = nShards; stack.push(c0);
    while (stack.length) {
      const c = stack.pop(), i = c % NT, j = (c / NT) | 0;
      const nb = [[cellIndex(i + 1, j), c * 2], [cellIndex(i - 1, j), cellIndex(i - 1, j) * 2]];
      if (j < NV - 1) nb.push([cellIndex(i, j + 1), c * 2 + 1]);
      if (j > 0) nb.push([cellIndex(i, j - 1), cellIndex(i, j - 1) * 2 + 1]);
      for (const [d, e] of nb) if (label[d] < 0 && !walls[e]) { label[d] = nShards; stack.push(d); }
    }
    nShards++;
  }
  // the innermost row of cells all meet at the middle of the base: keep them with their neighbours
  // sizes; merge crumbs; keep one or two small pieces near the hit as chips that are lost
  const size = new Int32Array(nShards);
  for (let c = 0; c < nCell; c++) size[label[c]]++;
  const dHit = new Float32Array(nShards).fill(1e9);
  for (let c = 0; c < nCell; c++) dHit[label[c]] = Math.min(dHit[label[c]], len(sub(C(c), hit)));
  const lost = [];
  const order = [...Array(nShards).keys()].sort((a, b) => dHit[a] - dHit[b]);
  for (const s of order) if (size[s] >= 6 && size[s] <= 60 && dHit[s] < 0.012 && lost.length < 2 && R() < 0.75) lost.push(s);
  const merged = mergeSmall(label, nShards, size, walls, F.minCells, new Set(lost));
  // number the shards from 0 again
  const remap = new Map();
  for (let c = 0; c < nCell; c++) { if (!remap.has(merged[c])) remap.set(merged[c], remap.size); merged[c] = remap.get(merged[c]); }
  const lostShards = lost.filter((s) => remap.has(s)).map((s) => remap.get(s));
  // final walls follow the final labels (merged crumbs leave no wall)
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j);
    if (merged[c] === merged[cellIndex(i + 1, j)]) walls[c * 2] = 0; else if (!walls[c * 2]) walls[c * 2] = 1;
    if (j < NV - 1) { if (merged[c] === merged[cellIndex(i, j + 1)]) walls[c * 2 + 1] = 0; else if (!walls[c * 2 + 1]) walls[c * 2 + 1] = 1; }
  }
  return { label: merged, nShards: remap.size, walls, hitNode, hit, lost: lostShards, seed };
}

function mergeSmall(label, n, size, walls, minCells, keep) {
  const out = Int32Array.from(label);
  for (let pass = 0; pass < 4; pass++) {
    const sz = new Int32Array(n);
    for (let c = 0; c < out.length; c++) sz[out[c]]++;
    let changed = false;
    for (let c = 0; c < out.length; c++) {
      const s = out[c];
      if (sz[s] >= minCells || keep.has(s)) continue;
      const i = c % NT, j = (c / NT) | 0;
      const nbs = [cellIndex(i + 1, j), cellIndex(i - 1, j)];
      if (j < NV - 1) nbs.push(cellIndex(i, j + 1));
      if (j > 0) nbs.push(cellIndex(i, j - 1));
      let best = -1;
      for (const d of nbs) if (out[d] !== s && !keep.has(out[d]) && (best < 0 || sz[out[d]] > sz[best])) best = out[d];
      if (best >= 0) {
        // move the whole crumb into that neighbour
        for (let k = 0; k < out.length; k++) if (out[k] === s) out[k] = best;
        sz[best] += sz[s]; sz[s] = 0; changed = true;
      }
    }
    if (!changed) break;
  }
  return out;
}

// Move the nodes on cracks along the crack so it is a smooth curve. Nodes where three or more
// pieces meet, and nodes on old seams, stay put. Works on the bowl's own nodes (all shards
// share them).
export function smoothCracks(bowl, fr, iterations = 3) {
  const { walls } = fr;
  // for each node, the crack edges that touch it (as neighbour node indices)
  const nb = new Map();
  const link = (a, b) => { (nb.get(a) || nb.set(a, []).get(a)).push(b); (nb.get(b) || nb.set(b, []).get(b)).push(a); };
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j);
    if (walls[c * 2] === 1) link(nodeIndex(i + 1, j), nodeIndex(i + 1, j + 1));
    if (walls[c * 2 + 1] === 1) link(nodeIndex(i, j + 1), nodeIndex(i + 1, j + 1));
  }
  // nodes on old gold seams do not move (the gold is already laid along them)
  const fixed = new Set();
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j);
    if (!Number.isNaN(bowl.seamT[c * 2])) { fixed.add(nodeIndex(i + 1, j)); fixed.add(nodeIndex(i + 1, j + 1)); }
    if (!Number.isNaN(bowl.seamT[c * 2 + 1])) { fixed.add(nodeIndex(i, j + 1)); fixed.add(nodeIndex(i + 1, j + 1)); }
  }
  for (let it = 0; it < iterations; it++) {
    const moves = [];
    for (const [n, list] of nb) {
      if (list.length !== 2) continue;                       // an end or a junction: keep
      const j = (n / NT) | 0;
      if (j === 0 || j === NV) continue;                     // the middle of the base, and the rim, stay
      if (fixed.has(n)) continue;
      for (const arr of [bowl.nodesO, bowl.nodesI]) {
        const a = P(arr, list[0]), b = P(arr, list[1]), p = P(arr, n);
        const target = mul(add(a, b), 0.5);
        moves.push([arr, n, add(p, mul(sub(target, p), 0.5))]);
      }
    }
    for (const [arr, n, p] of moves) arr.set(p, n * 3);
  }
  computeNormals(bowl);
}

// Gold arrives along the seams from the place that was struck: each crack edge gets a time in
// [0, 1], its distance from the hit along the cracks, scaled.
export function goldTimes(bowl, fr) {
  const { walls } = fr;
  const adj = new Map();
  const edgeOf = [];
  const link = (a, b, e) => { (adj.get(a) || adj.set(a, []).get(a)).push([b, e]); (adj.get(b) || adj.set(b, []).get(b)).push([a, e]); };
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j);
    if (walls[c * 2]) link(nodeIndex(i + 1, j), nodeIndex(i + 1, j + 1), c * 2);
    if (walls[c * 2 + 1]) link(nodeIndex(i, j + 1), nodeIndex(i + 1, j + 1), c * 2 + 1);
  }
  // start from the crack node nearest the hit
  let start = -1, bd = 1e9;
  for (const n of adj.keys()) { const d = len(sub(midPoint(bowl, n), fr.hit)); if (d < bd) { bd = d; start = n; } }
  const dist = new Map([[start, 0]]);
  const queue = [start];
  // Dijkstra on a small graph (a few thousand nodes): a sorted queue is enough
  while (queue.length) {
    queue.sort((a, b) => dist.get(a) - dist.get(b));
    const n = queue.shift();
    for (const [m] of adj.get(n) || []) {
      const d = dist.get(n) + len(sub(midPoint(bowl, n), midPoint(bowl, m)));
      if (!dist.has(m) || d < dist.get(m)) { if (!dist.has(m)) queue.push(m); dist.set(m, d); }
    }
  }
  let maxD = 1e-6; for (const d of dist.values()) maxD = Math.max(maxD, d);
  const t = new Float32Array(bowl.nCell * 2).fill(NaN);
  for (const [n, list] of adj) for (const [m, e] of list) {
    const d = Math.min(dist.get(n) ?? maxD, dist.get(m) ?? maxD) / maxD;
    // pieces of crack not joined to the rest (rare) fill in last
    t[e] = Number.isFinite(d) ? d : 1;
  }
  return t;
}

// After the mend: the new cracks become gold seams of this generation, and lost chips become gold fills.
// strength (0..1): how careful the mend was; strong seams hold better at the next blow
export function mend(bowl, fr, times, strength = 0.5) {
  bowl.gen++;
  for (let e = 0; e < bowl.nCell * 2; e++) if (fr.walls[e]) { bowl.seamT[e] = times[e]; bowl.seamGen[e] = bowl.gen; bowl.seamStr[e] = strength; }
  for (let c = 0; c < bowl.nCell; c++) if (fr.lost.includes(fr.label[c])) bowl.cellFill[c] = 1;
}

// ---- meshes
// For each shard: a mesh in the shard's own frame (positions minus its centre), and the centre.
// idx holds three parts one after another (glaze and clay, broken faces, gold); ranges gives each.
// Vertex layout (13 floats): position 3, normal 3, theta, v, kind, fill, goldT, seamGen, side
//   kind: 0 outer surface, 1 inner surface, 2 broken face (bare clay), 3 rim, 4 gold seam bead
//   fill: 1 where the cell was filled with gold; goldT: when the gold reaches this seam (0..1,
//   -1 for seams that were there before); seamGen: which mend; side: across-bead coordinate -1..1
export const STRIDE = 13;
export function shardMeshes(bowl, fr, { goldT = null, onlyShards = null } = {}) {
  const label = fr ? fr.label : new Int32Array(bowl.nCell);
  const walls = fr ? fr.walls : new Uint8Array(bowl.nCell * 2);
  const n = fr ? fr.nShards : 1;
  const out = [];
  for (let s = 0; s < n; s++) out.push({ v: [], idx: null, parts: [[], [], []], cells: 0, centre: [0, 0, 0], pts: [], share: new Map() });
  const O = (nn) => P(bowl.nodesO, nn), I = (nn) => P(bowl.nodesI, nn);
  const NO = (nn) => P(bowl.nrmO, nn), NI = (nn) => P(bowl.nrmI, nn);
  const vert = (m, p, nrm, th, v, kind, fill, gt = 2, gen = 0, side = 0) => {
    m.v.push(p[0], p[1], p[2], nrm[0], nrm[1], nrm[2], th, v, kind, fill, gt, gen, side);
    return m.v.length / STRIDE - 1;
  };
  // triangles go to one of three lists by what they are, drawn by different programs:
  // 0 glaze and bare clay, 1 broken faces, 2 gold (beads and filled cells)
  const quad = (m, a, b, c, d) => {
    const k = m.v[a * STRIDE + 8], f = m.v[a * STRIDE + 9];
    m.parts[k > 3.5 || f > 0.5 ? 2 : k > 1.5 && k < 2.5 ? 1 : 0].push(a, b, c, a, c, d);
  };
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j), s = label[c];
    if (onlyShards && !onlyShards.has(s)) continue;
    const m = out[s];
    const fill = bowl.cellFill[c];
    const n00 = nodeIndex(i, j), n10 = nodeIndex(i + 1, j), n11 = nodeIndex(i + 1, j + 1), n01 = nodeIndex(i, j + 1);
    const th0 = (i / NT) * TAU, th1 = ((i + 1) / NT) * TAU, v0 = bowl.v[n00], v1 = bowl.v[n01];
    m.cells++;
    // outer (faces out), inner (faces in)
    // outer (faces out), inner (faces in); neighbouring cells of one shard share these vertices
    // (key: grid column 0..NT so the angle does not wrap inside a cell, row, surface, gold fill)
    const sv = (ii, jj, kind) => {
      const key = ((jj * (NT + 1) + ii) * 2 + kind) * 2 + fill;
      let id = m.share.get(key);
      if (id === undefined) {
        const nn = nodeIndex(ii, jj);
        id = vert(m, kind ? I(nn) : O(nn), kind ? NI(nn) : NO(nn), (ii / NT) * TAU, bowl.v[nn], kind, fill);
        m.share.set(key, id);
      }
      return id;
    };
    quad(m, sv(i, j, 0), sv(i, j + 1, 0), sv(i + 1, j + 1, 0), sv(i + 1, j, 0));
    quad(m, sv(i, j, 1), sv(i + 1, j, 1), sv(i + 1, j + 1, 1), sv(i, j + 1, 1));
    m.pts.push(n00);
    // broken faces on the cell's sides where it meets another piece
    const side = (na, nb, outward) => {
      const oa = O(na), ob = O(nb), ia = I(na), ib = I(nb);
      let nrm = norm(cross(sub(ob, oa), sub(ia, oa)));
      if (dot(nrm, outward) < 0) nrm = mul(nrm, -1);
      const thA = bowl.theta[na], thB = bowl.theta[nb];
      const a = vert(m, oa, nrm, thA, bowl.v[na], 2, 0), b = vert(m, ob, nrm, thB, bowl.v[nb], 2, 0);
      const cc = vert(m, ib, nrm, thB, bowl.v[nb], 2, 0), d = vert(m, ia, nrm, thA, bowl.v[na], 2, 0);
      // wind so the face looks out of the cell
      const fn = cross(sub(ob, oa), sub(ib, oa));
      if (dot(fn, nrm) > 0) quad(m, a, b, cc, d); else quad(m, a, d, cc, b);
    };
    const mid = (nn) => mul(add(O(nn), I(nn)), 0.5);
    const cellMid = mul(add(add(mid(n00), mid(n10)), add(mid(n11), mid(n01))), 0.25);
    const outw = (na, nb) => sub(mul(add(mid(na), mid(nb)), 0.5), cellMid);
    if (walls[c * 2]) side(n10, n11, outw(n10, n11));
    if (walls[cellIndex(i - 1, j) * 2]) side(n00, n01, outw(n00, n01));
    if (j < NV - 1 && walls[c * 2 + 1]) side(n01, n11, outw(n01, n11));
    if (j > 0 && walls[cellIndex(i, j - 1) * 2 + 1]) side(n00, n10, outw(n00, n10));
    // the rim: a rounded lip from the outside over to the inside
    if (j === NV - 1) {
      const ring = (nn, th) => {
        const o = O(nn), ii = I(nn), up = [0, 1, 0];
        const w = len(sub(o, ii)), across = norm(sub(o, ii));
        const ids = [];
        for (let k = 0; k <= 4; k++) {
          const t = k / 4, a = Math.PI * t;               // half round from outside (0) to inside (pi)
          const p = add(add(mul(add(o, ii), 0.5), mul(across, Math.cos(a) * w * 0.5)), mul(up, Math.sin(a) * w * 0.42));
          const nrm = norm(add(mul(across, Math.cos(a)), mul(up, Math.sin(a))));
          ids.push(vert(m, p, nrm, th, 1, 3, fill));
        }
        return ids;
      };
      const ra = ring(n01, th0), rb = ring(n11, th1);
      for (let k = 0; k < 4; k++) quad(m, ra[k], rb[k], rb[k + 1], ra[k + 1]);
    }
  }
  // gold beads along seams: old seams (always shown) and this break's cracks (shown as the gold flows)
  // Each node on a seam gets one direction along the seam and one width, shared by the two
  // segments that meet there, so the bead is one unbroken ribbon (no gaps or ticks at the joins).
  const seamEdges = [];
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j);
    for (const k of [0, 1]) {
      const e = c * 2 + k;
      if (k === 1 && j === NV - 1) continue;
      const old = !Number.isNaN(bowl.seamT[e]), now = goldT && !Number.isNaN(goldT[e]) && walls[e];
      if (old || now) seamEdges.push([k === 0 ? nodeIndex(i + 1, j) : nodeIndex(i, j + 1), nodeIndex(i + 1, j + 1)]);
    }
  }
  const tanAt = new Map();
  for (const [na, nb] of seamEdges) {
    const d = norm(sub(midPoint(bowl, nb), midPoint(bowl, na)));
    for (const n of [na, nb]) {
      const t = tanAt.get(n);
      if (!t) tanAt.set(n, d.slice());
      else { const sgn = dot(t, d) < 0 ? -1 : 1; t[0] += d[0] * sgn; t[1] += d[1] * sgn; t[2] += d[2] * sgn; }
    }
  }
  const bead = (m, na, nb, gt, gen, wa, wb, surf) => {
    const arr = surf === 0 ? bowl.nodesO : bowl.nodesI, nrmA = surf === 0 ? bowl.nrmO : bowl.nrmI;
    const a = P(arr, na), b = P(arr, nb), an = P(nrmA, na), bn = P(nrmA, nb);
    const dir = norm(sub(b, a));
    const ids = [];
    for (const [p, nn, th, v, node, w] of [[a, an, bowl.theta[na], bowl.v[na], na, wa], [b, bn, bowl.theta[nb], bowl.v[nb], nb, wb]]) {
      let tg = norm(tanAt.get(node) || dir);
      if (dot(tg, dir) < 0) tg = mul(tg, -1);
      const sd = norm(cross(nn, tg));
      const h = w * 0.22;
      // a low rounded bead: five points across, the middle standing proud
      for (let k = -2; k <= 2; k++) {
        const t = k / 2;
        const lift = h * (1 - t * t) + 0.00004;
        const p2 = add(add(p, mul(sd, t * w * 0.5 * (1 + 0.15 * (1 - Math.abs(t))))), mul(nn, lift));
        const nrm2 = norm(add(nn, mul(sd, -t * 1.6 * (h / (w * 0.5)) * 2)));
        ids.push(vert(m, p2, nrm2, th, v, 4, 0, gt, gen, t));
      }
    }
    for (let k = 0; k < 4; k++) quad(m, ids[k], ids[k + 1], ids[5 + k + 1], ids[5 + k]);
  };
  // seam width wanders along the seam: thin where the pieces met tight, wide where a crumb was lost
  const width = (p) => 0.0008 + 0.0011 * Math.pow(noise3(p[0] * 220, p[1] * 220, p[2] * 220), 1.5) + 0.0004 * noise3(p[0] * 900, p[1] * 900, p[2] * 900);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NT; i++) {
    const c = cellIndex(i, j);
    for (const k of [0, 1]) {
      const e = c * 2 + k;
      const old = !Number.isNaN(bowl.seamT[e]);
      const nowT = goldT && !Number.isNaN(goldT[e]) && walls[e] ? goldT[e] : NaN;
      if (!old && Number.isNaN(nowT)) continue;
      if (k === 1 && j === NV - 1) continue;
      // which shard carries it: the cell's own (old seams that hold are inside one shard anyway)
      const s = label[c];
      if (onlyShards && !onlyShards.has(s)) continue;
      const m = out[s];
      const na = k === 0 ? nodeIndex(i + 1, j) : nodeIndex(i, j + 1);
      const nb = nodeIndex(i + 1, j + 1);
      // an old seam that broke again is re-gilded with the new flow; one that held keeps its gold
      const gt = !Number.isNaN(nowT) ? nowT : -1;
      // the mend's strength rides along with its number: gen + strength * 0.9 (the shader reads the fraction)
      const gen = !Number.isNaN(nowT) ? bowl.gen + 1 + 0.45 : bowl.seamGen[e] + bowl.seamStr[e] * 0.9;
      const w = width(midPoint(bowl, na)), wb = width(midPoint(bowl, nb));
      bead(m, na, nb, gt, gen, w, wb, 0);
      bead(m, na, nb, gt, gen, w * 0.9, wb * 0.9, 1);
      // over the rim, a short bead across the lip
      if (k === 0 && j === NV - 1) {
        const o = O(nb), ii = I(nb), mdl = mul(add(o, ii), 0.5), up = [0, 1, 0];
        const wa = len(sub(o, ii));
        const across = norm(sub(o, ii)), along = norm(cross(across, up));
        const ids = [];
        for (let q = 0; q <= 4; q++) {
          const a = Math.PI * q / 4;
          const base = add(add(mdl, mul(across, Math.cos(a) * wa * 0.5)), mul(up, Math.sin(a) * wa * 0.42));
          const nrm = norm(add(mul(across, Math.cos(a)), mul(up, Math.sin(a))));
          for (const t of [-1, 0, 1]) ids.push(vert(m, add(add(base, mul(along, t * w * 0.5)), mul(nrm, (1 - t * t) * w * 0.22 + 0.00005)), norm(add(nrm, mul(along, -t * 0.7))), bowl.theta[nb], 1, 4, 0, gt, gen, t));
        }
        for (let q = 0; q < 4; q++) for (let t = 0; t < 2; t++) quad(m, ids[q * 3 + t], ids[q * 3 + t + 1], ids[(q + 1) * 3 + t + 1], ids[(q + 1) * 3 + t]);
      }
    }
  }
  // centres, contact points, and positions moved into each shard's own frame
  for (const m of out) {
    m.share = null;
    // one index list, with the range of each part: ranges[k] = [first, count]
    m.idx = m.parts[0].concat(m.parts[1], m.parts[2]);
    m.ranges = [[0, m.parts[0].length], [m.parts[0].length, m.parts[1].length], [m.parts[0].length + m.parts[1].length, m.parts[2].length]];
    m.parts = null;
    if (!m.v.length) continue;
    let cx = 0, cy = 0, cz = 0, k = 0;
    for (let q = 0; q < m.v.length; q += STRIDE) { cx += m.v[q]; cy += m.v[q + 1]; cz += m.v[q + 2]; k++; }
    m.centre = [cx / k, cy / k, cz / k];
    for (let q = 0; q < m.v.length; q += STRIDE) { m.v[q] -= m.centre[0]; m.v[q + 1] -= m.centre[1]; m.v[q + 2] -= m.centre[2]; }
  }
  return out;
}

// Contact points for the rigid-body solver: corners of the shard's outer and inner surfaces
// (in the shard's frame), thinned to at most maxPts, and spheres along the middle of the wall
// for knocks between shards.
export function shardBodyDef(bowl, fr, s, centre, { maxPts = 36, sphereGap = 0.011 } = {}) {
  const cells = [];
  for (let c = 0; c < bowl.nCell; c++) if (fr.label[c] === s) cells.push(c);
  const nodes = new Set();
  for (const c of cells) { const i = c % NT, j = (c / NT) | 0; for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) nodes.add(nodeIndex(i + a, j + b)); }
  const all = [];
  for (const n of nodes) { all.push(sub(P(bowl.nodesO, n), centre)); all.push(sub(P(bowl.nodesI, n), centre)); }
  // farthest-point thinning: spread points over the shard
  const pts = [all[0]];
  const dmin = all.map((p) => len(sub(p, all[0])));
  while (pts.length < Math.min(maxPts, all.length)) {
    let bi = 0; for (let q = 1; q < all.length; q++) if (dmin[q] > dmin[bi]) bi = q;
    pts.push(all[bi]);
    for (let q = 0; q < all.length; q++) dmin[q] = Math.min(dmin[q], len(sub(all[q], all[bi])));
  }
  const mids = [...nodes].map((n) => sub(midPoint(bowl, n), centre));
  const spheres = [];
  for (const p of mids) if (!spheres.some((q) => len(sub(q, p)) < sphereGap)) spheres.push(p);
  // mass from the wall's volume (about 2.3 g per cm^3 for stoneware)
  let vol = 0;
  for (const c of cells) {
    const i = c % NT, j = (c / NT) | 0;
    const a = midPoint(bowl, nodeIndex(i, j)), b = midPoint(bowl, nodeIndex(i + 1, j)), d = midPoint(bowl, nodeIndex(i, j + 1));
    const area = len(cross(sub(b, a), sub(d, a)));
    const th = len(sub(P(bowl.nodesO, nodeIndex(i, j)), P(bowl.nodesI, nodeIndex(i, j))));
    vol += area * th;
  }
  const mass = Math.max(0.002, vol * 2300);
  let r2 = 0; for (const p of all) r2 += dot(p, p); r2 /= all.length;
  const I = mass * r2 * 0.5 + 1e-8;
  return { mass, inertia: [I, I, I], points: pts.map((p) => ({ p, r: 0.0006, kind: 'hull', mu: 0.55 })), spheres: spheres.map((p) => ({ p, r: 0.0034 })), cells: cells.length };
}
