// engine/aobake.js
// Bakes ambient occlusion and sky light into every vertex on the CPU, in workers, so no graphics
// driver can be upset by a long bake (the GPU bake of build 05 lost its context on an Intel chip).
//
//   const ao = await bakeAO(groups, { rays: 24, reach: 3, sky: [x, y, z] });
//   // groups: [{ pos: Float32Array, nrm: Float32Array, idx: Uint32Array, against: [groupIndex...] }]
//   // ao[i]: Float32Array, two values per vertex of group i: occlusion (0 open .. 1 shut in) and
//   //        how much of the sky direction (a window) it sees, 0..1
//
// Each group is traced against the triangles of the groups in its `against` list (static parts
// against all static parts; a moving part only against itself, because its light must not depend
// on where it is).

const WORKER_SRC = `
let T, NT, BV;
function build(ids) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const t of ids) for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) { const x = T[t * 9 + v * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  if (ids.length <= 4) return { lo, hi, leaf: ids };
  const ax = [0, 1, 2].reduce((a, k) => (hi[k] - lo[k] > hi[a] - lo[a] ? k : a), 0);
  const c = (t) => T[t * 9 + ax] + T[t * 9 + 3 + ax] + T[t * 9 + 6 + ax];
  ids.sort((a, b) => c(a) - c(b));
  const m = ids.length >> 1;
  return { lo, hi, a: build(ids.slice(0, m)), b: build(ids.slice(m)) };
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
const ST = [];
function anyHit(o, d, tmax) {
  const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
  ST.length = 0; ST.push(BV);
  while (ST.length) {
    const nd = ST.pop();
    if (!boxHit(nd.lo, nd.hi, o, inv, tmax)) continue;
    if (nd.leaf) {
      for (const t of nd.leaf) {
        const b = t * 9;
        const e1x = T[b + 3] - T[b], e1y = T[b + 4] - T[b + 1], e1z = T[b + 5] - T[b + 2];
        const e2x = T[b + 6] - T[b], e2y = T[b + 7] - T[b + 1], e2z = T[b + 8] - T[b + 2];
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const id = 1 / det, sx = o[0] - T[b], sy = o[1] - T[b + 1], sz = o[2] - T[b + 2];
        const u = (sx * px + sy * py + sz * pz) * id; if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (d[0] * qx + d[1] * qy + d[2] * qz) * id; if (v < 0 || u + v > 1) continue;
        const t2 = (e2x * qx + e2y * qy + e2z * qz) * id;
        if (t2 > 1e-3 && t2 < tmax) return true;
      }
    } else ST.push(nd.a, nd.b);
  }
  return false;
}
let rs = 1;
function rnd() { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return (rs >>> 0) / 4294967296; }
self.onmessage = (e) => {
  const { tris, pos, nrm, rays, reach, sky, skyCos, seed } = e.data;
  T = tris; NT = tris.length / 9; rs = seed | 1;
  BV = build([...Array(NT).keys()]);
  const n = pos.length / 3, out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], N = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]];
    const o = [p[0] + N[0] * 0.01, p[1] + N[1] * 0.01, p[2] + N[2] * 0.01];
    const t = Math.abs(N[1]) < 0.9 ? [N[2], 0, -N[0]] : [0, -N[2], N[1]], tl = Math.hypot(t[0], t[1], t[2]);
    t[0] /= tl; t[1] /= tl; t[2] /= tl;
    const bt = [N[1] * t[2] - N[2] * t[1], N[2] * t[0] - N[0] * t[2], N[0] * t[1] - N[1] * t[0]];
    let occ = 0, sk = 0, skw = 0;
    for (let r = 0; r < rays; r++) {
      // stratified cosine directions
      const u = (Math.floor(r / 4) + rnd()) / Math.ceil(rays / 4), v = ((r % 4) + rnd()) / 4;
      const rr = Math.sqrt(Math.min(u, 0.9999)), a = 2 * Math.PI * v, cz = Math.sqrt(1 - rr * rr);
      const d = [t[0] * rr * Math.cos(a) + bt[0] * rr * Math.sin(a) + N[0] * cz, t[1] * rr * Math.cos(a) + bt[1] * rr * Math.sin(a) + N[1] * cz, t[2] * rr * Math.cos(a) + bt[2] * rr * Math.sin(a) + N[2] * cz];
      if (anyHit(o, d, reach)) occ++;
      // the sky: rays within the window's cone, traced far
      const c = d[0] * sky[0] + d[1] * sky[1] + d[2] * sky[2];
      if (c > skyCos) { skw++; if (!anyHit(o, d, 400)) sk++; }
    }
    // a few extra rays straight at the window, so every vertex has a sky value
    for (let r = 0; r < 6; r++) {
      const j = [sky[0] + (rnd() - 0.5) * 0.5, sky[1] + (rnd() - 0.5) * 0.5, sky[2] + (rnd() - 0.5) * 0.5], jl = Math.hypot(j[0], j[1], j[2]);
      const d = [j[0] / jl, j[1] / jl, j[2] / jl];
      if (d[0] * N[0] + d[1] * N[1] + d[2] * N[2] <= 0) continue;
      skw++; if (!anyHit(o, d, 400)) sk++;
    }
    out[i * 2] = occ / rays;
    out[i * 2 + 1] = skw ? sk / skw : 0;
    if ((i & 2047) === 0) self.postMessage({ progress: i / n });
  }
  self.postMessage({ out }, [out.buffer]);
};`;

export async function bakeAO(groups, { rays = 24, reach = 3, sky = [-0.6, 0.6, 0.5], skyAngle = 0.5, onProgress = () => {} } = {}) {
  const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
  const sl = Math.hypot(...sky), skyN = sky.map((x) => x / sl);
  // triangle soups for each distinct `against` list
  const soup = (list) => {
    let n = 0; for (const g of list) n += groups[g].idx.length;
    const T = new Float32Array(n * 3); let o = 0;
    for (const gi of list) { const g = groups[gi]; for (const i of g.idx) { T[o++] = g.pos[i * 3]; T[o++] = g.pos[i * 3 + 1]; T[o++] = g.pos[i * 3 + 2]; } }
    return T;
  };
  const W = Math.max(1, Math.min(6, navigator.hardwareConcurrency || 4));
  const jobs = groups.map((g, i) => ({ i, g }));
  // big jobs first, each worker takes the next job when free
  jobs.sort((a, b) => b.g.pos.length - a.g.pos.length);
  const results = new Array(groups.length);
  let done = 0, total = jobs.reduce((s, j) => s + j.g.pos.length, 0);
  const cache = new Map();
  const runOne = (job, seed) => new Promise((res, rej) => {
    const key = job.g.against.join(',');
    if (!cache.has(key)) cache.set(key, soup(job.g.against));
    const wk = new Worker(url);
    let last = 0;
    wk.onmessage = (e) => {
      if (e.data.progress !== undefined) { const add = e.data.progress * job.g.pos.length - last; last += add; done += add; onProgress(done / total); return; }
      done += job.g.pos.length - last; onProgress(done / total);
      wk.terminate(); res(e.data.out);
    };
    wk.onerror = (e) => { wk.terminate(); rej(new Error('ao worker: ' + e.message)); };
    wk.postMessage({ tris: cache.get(key), pos: job.g.pos, nrm: job.g.nrm, rays, reach, sky: skyN, skyCos: Math.cos(skyAngle), seed });
  });
  let next = 0;
  await Promise.all(Array.from({ length: W }, async (_, w) => {
    while (next < jobs.length) { const j = jobs[next++]; results[j.i] = await runOne(j, 1 + j.i * 7919 + w); }
  }));
  URL.revokeObjectURL(url);
  return results;
}
