// src/geometry.js
// Turns the room's parts (src/room.js) into three things:
//   - one big static mesh: pos3 nrm3 uv2 lm2 col3 mat1 wave1 per vertex (15 floats)
//   - a light atlas layout: every chart (a face, a lathe surface) gets its own rectangle sized by
//     its area in texels; vertex-lit parts get one texel per vertex in a strip at the end
//   - the primitive list the baker traces: type, centre, size, rotation, albedo, alpha, glow
// Screens (the monitor's and the laptop's) come back separately, with a 0..1 uv for their picture.
import { lathe, roundedBox } from '../engine/mesh.js';

export const FLOATS = 15;
const PAD = 2;              // texels of padding round each chart (dilated after the bake)

// ---- small vector and rotation helpers (3x3 as three columns: local x, y, z in world)
const v = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] };
const rotY = (a) => [[Math.cos(a), 0, -Math.sin(a)], [0, 1, 0], [Math.sin(a), 0, Math.cos(a)]];
const rotX = (a) => [[1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)]];
const rotZ = (a) => [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
const apply = (R, p) => [R[0][0] * p[0] + R[1][0] * p[1] + R[2][0] * p[2], R[0][1] * p[0] + R[1][1] * p[1] + R[2][1] * p[2], R[0][2] * p[0] + R[1][2] * p[1] + R[2][2] * p[2]];
const compose = (A, B) => [apply(A, B[0]), apply(A, B[1]), apply(A, B[2])];   // A after B
const ID = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
function partRot(p) {
  let R = ID;
  if (p.axis === 'z') R = rotX(Math.PI / 2);
  if (p.tiltZ) R = compose(rotZ(p.tiltZ), R);
  if (p.tiltX) R = compose(rotX(p.tiltX), R);
  if (p.rot) R = compose(rotY(p.rot), R);
  return R;
}
// a frame whose local y runs from a to b
function frameAlong(a, b) {
  const y = v.norm(v.sub(b, a));
  const t = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = v.norm(v.cross(t, y)), z = v.cross(x, y);
  return [x, y, z];
}

// ---- charts: a mesh piece with uv2 in 0..1 and a size in metres
function chart(mesh, wm, hm, density) { return { mesh, w: Math.max(4, Math.ceil(wm * density)), h: Math.max(4, Math.ceil(hm * density)) }; }
function quad(o, ux, uy, n, flip = false) {
  // corners o, o+ux, o+uy, o+ux+uy; uv and uv2 run 0..1 across
  const m = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  const P = [o, v.add(o, ux), v.add(o, uy), v.add(v.add(o, ux), uy)], UV = [[0, 0], [1, 0], [0, 1], [1, 1]];
  for (let k = 0; k < 4; k++) { m.pos.push(...P[k]); m.nrm.push(...n); m.uv.push(...UV[k]); m.uv2.push(...UV[k]); }
  m.idx.push(...(flip ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2]));
  return m;
}
function xform(m, R, c) {
  const out = { pos: [], nrm: [], uv: m.uv.slice(), uv2: m.uv2.slice(), idx: m.idx.slice() };
  for (let k = 0; k < m.pos.length; k += 3) {
    out.pos.push(...v.add(apply(R, [m.pos[k], m.pos[k + 1], m.pos[k + 2]]), c));
    out.nrm.push(...v.norm(apply(R, [m.nrm[k], m.nrm[k + 1], m.nrm[k + 2]])));
  }
  return out;
}
// make sure a mesh's triangles face their normals (builders differ in winding)
function fixWinding(m) {
  for (let k = 0; k < m.idx.length; k += 3) {
    const [a, b, c] = [m.idx[k], m.idx[k + 1], m.idx[k + 2]];
    const P = (i) => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    const n = v.cross(v.sub(P(b), P(a)), v.sub(P(c), P(a)));
    const vn = [m.nrm[a * 3] + m.nrm[b * 3] + m.nrm[c * 3], m.nrm[a * 3 + 1] + m.nrm[b * 3 + 1] + m.nrm[c * 3 + 1], m.nrm[a * 3 + 2] + m.nrm[b * 3 + 2] + m.nrm[c * 3 + 2]];
    if (v.dot(n, vn) < 0) { m.idx[k + 1] = c; m.idx[k + 2] = b; }
  }
  return m;
}

// six faces of a box as six charts (or only the faces asked for)
function boxCharts(p) {
  const [sx, sy, sz] = p.s, R = partRot(p), h = [sx / 2, sy / 2, sz / 2];
  if (p.round) {
    const m = fixWinding(xform(roundedBox(sx, sy, sz, p.round, { n: 4 }), R, p.c));
    const big = Math.max(sx, sy, sz), mid = [sx, sy, sz].sort((a, b) => b - a)[1];
    return [chart(m, big * 3, mid * 2, p.density)];
  }
  const want = p.faces ? p.faces.replace('top', '+y').replace('bottom', '-y').split(' ') : ['+x', '-x', '+y', '-y', '+z', '-z'];
  const out = [];
  for (const f of want) {
    const ax = 'xyz'.indexOf(f[1]), sg = f[0] === '+' ? 1 : -1;
    const ua = (ax + 1) % 3, va = (ax + 2) % 3;
    const n = [0, 0, 0]; n[ax] = sg;
    const o = [-h[0], -h[1], -h[2]]; o[ax] = sg * h[ax];
    const ux = [0, 0, 0]; ux[ua] = 2 * h[ua];
    const uy = [0, 0, 0]; uy[va] = 2 * h[va];
    const m = fixWinding(xform(quad(o, ux, uy, n), R, p.c));
    out.push(chart(m, 2 * h[ua], 2 * h[va], p.density));
  }
  return out;
}
function latheChart(profile, R, c, density, seg = 28) {
  const m = fixWinding(xform(lathe(profile, { seg }), R, c));
  let len = 0, rmax = 0;
  for (let k = 1; k < profile.length; k++) len += Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]);
  for (const q of profile) rmax = Math.max(rmax, q[0]);
  return chart(m, Math.PI * 2 * rmax, len, density);
}
function cylCharts(p) {
  const r = p.r, hh = p.h / 2;
  const prof = [[0, -hh], [r, -hh], [r, -hh], [r, hh], [r, hh], [0, hh]];
  return [latheChart(prof, partRot(p), p.c, p.density)];
}
function tubeCharts(p) {
  const r = p.r, hh = p.h / 2;
  const out = latheChart([[r, -hh], [r, hh]], partRot(p), p.c, p.density, 36);
  const inn = latheChart([[r - 0.003, hh], [r - 0.003, -hh]], partRot(p), p.c, p.density, 36);
  return [out, inn];
}
function sphCharts(p) {
  const prof = [];
  for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * Math.PI; prof.push([Math.cos(a) * p.r, Math.sin(a) * p.r]); }
  return [latheChart(prof, ID, p.c, p.density, 24)];
}
function rodCharts(p) {
  const F = frameAlong(p.a, p.b), L = v.len(v.sub(p.b, p.a));
  const c = v.mul(v.add(p.a, p.b), 0.5);
  return [latheChart([[p.r, -L / 2], [p.r, L / 2]], F, c, Math.max(p.density, 160), 10)];
}
function bowlCharts(p) {
  const r = p.r, h = p.h;
  const outer = [[r * 0.42, 0], [r * 0.42, 0.006], [r * 0.7, h * 0.25], [r * 0.93, h * 0.62], [r, h]];
  const inner = [[r - 0.004, h], [r * 0.9, h * 0.6], [r * 0.6, h * 0.22], [0.0, 0.012]];
  return [latheChart(outer, ID, p.c, p.density), latheChart(inner, ID, p.c, p.density)];
}
// the monitor: a curved slab; its front is the screen (returned apart, not lightmapped)
function curveParts(p) {
  const { c, w, h, bend, depth } = p, span = w / bend, N = 24;
  const back = { pos: [], nrm: [], uv: [], uv2: [], idx: [] }, screen = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  const at = (u, y, off) => { const a = (u - 0.5) * span; const r = bend + off; return [c[0] + Math.sin(a) * r, c[1] + y, c[2] + bend - Math.cos(a) * r]; };
  const nrmAt = (u, s) => { const a = (u - 0.5) * span; return [-Math.sin(a) * s, 0, Math.cos(a) * s]; };
  for (let i = 0; i <= N; i++) for (let j = 0; j <= 1; j++) {
    const u = i / N, y = (j - 0.5) * h;
    screen.pos.push(...at(u, y * 0.94, 0)); screen.nrm.push(...nrmAt(u, 1)); screen.uv.push(u, j); screen.uv2.push(u, j);
    back.pos.push(...at(u, y, depth)); back.nrm.push(...nrmAt(u, -1)); back.uv.push(u, j); back.uv2.push(u, j);
  }
  for (let i = 0; i < N; i++) { const a = i * 2; screen.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); back.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  fixWinding(screen); fixWinding(back);
  // a thin bezel all round: top, bottom, the two ends (one chart for the rim)
  const rim = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  for (const [j, s] of [[0.5, 1], [-0.5, -1]]) {
    const base = rim.pos.length / 3;
    for (let i = 0; i <= N; i++) { const u = i / N; for (const off of [0, depth]) { rim.pos.push(...at(u, j * h, off)); rim.nrm.push(0, s, 0); rim.uv.push(u, off / depth); rim.uv2.push(u, (s > 0 ? 0.5 : 0) + 0.5 * (off / depth)); } }
    for (let i = 0; i < N; i++) { const a = base + i * 2; rim.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  fixWinding(rim);
  return { charts: [chart(back, w, h, p.density), chart(rim, w, 0.02, p.density)], screen };
}
function panelParts(p) {
  // the laptop lid: a thin box tilted back, turned to face the chair; its screen on the front
  const R = compose(rotY(p.rot), rotX(p.tilt));
  const c = v.add(p.c, apply(R, [0, 0, -0.006]));
  const charts = boxCharts({ s: [p.w, p.h, 0.008], c, density: p.density, round: 0, faces: '-z +y -x +x' }).map((ch) => ch);
  // boxCharts used no rotation: rotate here instead
  const fix = (m) => { const out = xform({ ...m, pos: m.pos.map((q, i) => q - c[i % 3]), nrm: m.nrm }, R, c); return out; };
  for (const ch of charts) ch.mesh = fixWinding(fix(ch.mesh));
  const sw = p.w - 0.02, sh = p.h - 0.02;
  const scr = fixWinding(xform(quad([-sw / 2, -sh / 2, 0.0], [sw, 0, 0], [0, sh, 0], [0, 0, 1]), R, p.c));
  return { charts, screen: scr };
}
function prismMesh(p) {
  const { c, w, h, d } = p;
  const m = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  const add = (P, n) => { const b = m.pos.length / 3; for (const q of P) { m.pos.push(...v.add(c, q)); m.nrm.push(...n); m.uv.push(0, 0); m.uv2.push(0, 0); } return b; };
  const L = [-w / 2, 0, 0], Rr = [w / 2, 0, 0], T = [0, h, 0];
  for (const s of [-1, 1]) { const b = add([v.add(L, [0, 0, s * d / 2]), v.add(Rr, [0, 0, s * d / 2]), v.add(T, [0, 0, s * d / 2])], [0, 0, s]); m.idx.push(b, b + 1, b + 2); }
  const nl = v.norm([-h, w / 2, 0]), nr = v.norm([h, w / 2, 0]);
  let b = add([v.add(L, [0, 0, -d / 2]), v.add(L, [0, 0, d / 2]), v.add(T, [0, 0, -d / 2]), v.add(T, [0, 0, d / 2])], nl); m.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  b = add([v.add(Rr, [0, 0, -d / 2]), v.add(Rr, [0, 0, d / 2]), v.add(T, [0, 0, -d / 2]), v.add(T, [0, 0, d / 2])], nr); m.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  return fixWinding(m);
}
// plants: leaves as quads (shape cut by the shader from uv), stems as thin rods; vertex lit.
// wave (last attribute) is how much each vertex sways.
function plantMesh(p, rnd) {
  const m = { pos: [], nrm: [], uv: [], uv2: [], idx: [], wave: [] };
  const leaf = (base, dir, len, wid, sway) => {
    const d = v.norm(dir), side = v.norm(v.cross(d, [0, 1, 0].map((q, i) => q + (i === 0 ? 0.01 : 0)))), n = v.norm(v.cross(side, d));
    const nn = n[1] < 0 ? v.mul(n, -1) : n;
    const b = m.pos.length / 3;
    const pts = [v.add(base, v.mul(side, -wid / 2)), v.add(base, v.mul(side, wid / 2)), v.add(v.add(base, v.mul(d, len)), v.mul(side, -wid / 2)), v.add(v.add(base, v.mul(d, len)), v.mul(side, wid / 2))];
    const uvs = [[0, 0], [1, 0], [0, 1], [1, 1]];
    pts.forEach((q, k) => { m.pos.push(...q); m.nrm.push(...nn); m.uv.push(...uvs[k]); m.uv2.push(0, 0); m.wave.push(sway * (k < 2 ? 0.6 : 1)); });
    m.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };
  const stem = (a, b2, r, swayA, swayB) => {
    const F = frameAlong(a, b2), L = v.len(v.sub(b2, a)), c = v.mul(v.add(a, b2), 0.5);
    const s = xform(lathe([[r, -L / 2], [r, L / 2]], { seg: 5 }), F, c);
    const base = m.pos.length / 3;
    m.pos.push(...s.pos); m.nrm.push(...s.nrm); m.uv.push(...s.uv.map(() => 0.5)); m.uv2.push(...s.uv2.map(() => 0));
    for (let k = 0; k < s.pos.length / 3; k++) m.wave.push(s.pos[k * 3 + 1] > c[1] ? swayB : swayA);
    m.idx.push(...s.idx.map((i) => i + base));
  };
  const S = p.size, c = p.c;
  if (p.trail) {
    // a trailing plant: vines spilling over the pot's rim and down
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + rnd() * 0.4;
      let q = [c[0] + Math.cos(a) * 0.03, c[1] + 0.02, c[2] + Math.sin(a) * 0.03];
      const out = [Math.cos(a), 0, Math.sin(a)];
      const n = 4 + Math.floor(rnd() * 4);
      for (let j = 0; j < n; j++) {
        const nq = v.add(q, [out[0] * 0.022, j < 2 ? 0.01 : -0.035 - rnd() * 0.02, out[2] * 0.022 + (out[2] < 0 ? 0.01 : 0)]);
        stem(q, nq, 0.0025, j * 0.15, (j + 1) * 0.15);
        leaf(nq, [out[0] + (rnd() - 0.5), 0.3 + rnd() * 0.4, out[2] + (rnd() - 0.5) + 0.4], 0.05 + rnd() * 0.02, 0.04, (j + 1) * 0.15);
        q = nq;
      }
    }
  } else {
    // a tall plant: stems from the pot, each with big leaves near the top
    for (let k = 0; k < 13; k++) {
      const a = rnd() * Math.PI * 2, lean = 0.08 + rnd() * 0.22, hgt = S * (0.55 + rnd() * 0.45);
      const top = [c[0] + Math.cos(a) * lean * hgt, c[1] + hgt, c[2] + Math.sin(a) * lean * hgt];
      stem(c, top, 0.008, 0, 1);
      const nl = 2 + Math.floor(rnd() * 3);
      for (let j = 0; j < nl; j++) {
        const t = 0.55 + (j / nl) * 0.45, base = v.add(c, v.mul(v.sub(top, c), t));
        const b2 = a + (rnd() - 0.5) * 2.4;
        leaf(base, [Math.cos(b2), 0.25 + rnd() * 0.6, Math.sin(b2)], 0.22 + rnd() * 0.12, 0.13 + rnd() * 0.05, t);
      }
    }
  }
  return m;
}

// ---- the shelf packer: tallest first, rows left to right
function packCharts(charts, size, reserveRows) {
  const order = charts.map((c, i) => i).sort((a, b) => charts[b].h - charts[a].h);
  let x = 0, y = 0, rowH = 0;
  const limit = size - reserveRows;
  for (const i of order) {
    const c = charts[i], w = c.w + PAD * 2, h = c.h + PAD * 2;
    if (x + w > size) { x = 0; y += rowH; rowH = 0; }
    if (y + h > limit) throw new Error('light atlas full: lower some densities');
    c.x = x + PAD; c.y = y + PAD;
    x += w; rowH = Math.max(rowH, h);
  }
  return y + rowH;
}

export function buildGeometry(room, atlasSize = 2048) {
  const charts = [], vparts = [], prims = [], screens = {}, picks = [];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const p of room.parts) {
    const meta = { col: p.col, mat: p.mat, pick: p.pick || null };
    // meshes
    if (p.mesh !== false) {
      let cs = [];
      if (p.kind === 'box') cs = boxCharts(p);
      else if (p.kind === 'cyl') cs = cylCharts(p);
      else if (p.kind === 'tube') cs = tubeCharts(p);
      else if (p.kind === 'sph') cs = sphCharts(p);
      else if (p.kind === 'rod') { if (p.vertexLit) vparts.push({ mesh: rodCharts({ ...p, density: 100 })[0].mesh, meta }); else cs = rodCharts({ ...p, density: p.density || 160 }); }
      else if (p.kind === 'bowl') cs = bowlCharts(p);
      else if (p.kind === 'curve') { const r = curveParts(p); cs = r.charts; screens[p.screen] = r.screen; }
      else if (p.kind === 'panel') { const r = panelParts(p); cs = r.charts; screens[p.screen] = r.screen; }
      else if (p.kind === 'prism') vparts.push({ mesh: prismMesh(p), meta });
      else if (p.kind === 'plant') vparts.push({ mesh: plantMesh(p, rnd), meta, plant: true });
      for (const c of cs) { c.meta = meta; charts.push(c); }
    }
    // primitives for the baker
    if (p.prim !== false) {
      const base = { col: p.col, alpha: p.alpha ?? 1, glow: p.glow || 0, pick: p.pick || null };
      if (p.kind === 'box') prims.push({ ...base, type: 0, c: p.c, s: [p.s[0] / 2, p.s[1] / 2, p.s[2] / 2], R: partRot(p) });
      else if (p.kind === 'sph') prims.push({ ...base, type: 1, c: p.c, s: [p.r, p.r, p.r], R: ID });
      else if (p.kind === 'cyl') prims.push({ ...base, type: 2, c: p.c, s: [p.r, p.h / 2, p.r], R: partRot(p) });
      else if (p.kind === 'tube') prims.push({ ...base, type: 3, c: p.c, s: [p.r, p.h / 2, p.r], R: partRot(p) });
      else if (p.kind === 'rod') { const L = v.len(v.sub(p.b, p.a)); prims.push({ ...base, type: 2, c: v.mul(v.add(p.a, p.b), 0.5), s: [p.r, L / 2, p.r], R: frameAlong(p.a, p.b) }); }
      else if (p.kind === 'bowl') prims.push({ ...base, type: 2, c: [p.c[0], p.c[1] + p.h * 0.45, p.c[2]], s: [p.r * 0.85, p.h * 0.45, p.r * 0.85], R: ID });
      else if (p.kind === 'panel') { const R = compose(rotY(p.rot), rotX(p.tilt)); prims.push({ ...base, type: 0, c: p.c, s: [p.w / 2, p.h / 2, 0.006], R }); }
      else if (p.kind === 'prism') prims.push({ ...base, type: 0, c: [p.c[0], p.c[1] + p.h * 0.35, p.c[2]], s: [p.w * 0.3, p.h * 0.35, p.d / 2], R: ID });
    }
  }
  // vertex-lit texels go in the last rows of the atlas
  let vcount = 0; for (const vp of vparts) vcount += vp.mesh.pos.length / 3;
  const vrows = Math.ceil(vcount / atlasSize) + 1;
  const used = packCharts(charts, atlasSize, vrows);
  // assemble one vertex buffer
  const verts = [], idx = [];
  const push = (m, uv2At, meta, waveAt) => {
    const base = verts.length / FLOATS;
    for (let k = 0; k < m.pos.length / 3; k++) {
      const [lu, lv] = uv2At(k);
      verts.push(m.pos[k * 3], m.pos[k * 3 + 1], m.pos[k * 3 + 2], m.nrm[k * 3], m.nrm[k * 3 + 1], m.nrm[k * 3 + 2],
        m.uv[k * 2], m.uv[k * 2 + 1], lu, lv, meta.col[0], meta.col[1], meta.col[2], meta.mat, waveAt(k));
    }
    for (const i of m.idx) idx.push(i + base);
  };
  for (const c of charts) {
    push(c.mesh, (k) => [(c.x + c.mesh.uv2[k * 2] * c.w) / atlasSize, (c.y + c.mesh.uv2[k * 2 + 1] * c.h) / atlasSize], c.meta, () => 0);
  }
  const chartIndexCount = idx.length;
  let vi = 0; const vy0 = atlasSize - vrows;
  const vertexStart = verts.length / FLOATS, plantRanges = [];
  for (const vp of vparts) {
    const startIdx = idx.length;
    push(vp.mesh, () => { const t = vi++; return [((t % atlasSize) + 0.5) / atlasSize, (vy0 + Math.floor(t / atlasSize) + 0.5) / atlasSize]; }, vp.meta, (k) => (vp.mesh.wave ? vp.mesh.wave[k] : 0));
    if (vp.plant) plantRanges.push([startIdx, idx.length - startIdx]);
  }
  return {
    verts: new Float32Array(verts), idx: new Uint32Array(idx), vertexStart, vertexCount: vcount, chartIndexCount,
    atlasSize, atlasUsedRows: used, vertexRows: vrows, charts: charts.length, prims, screens, plantRanges,
  };
}

// primitives as a float texture: 5 texels each
//   0: type, cx, cy, cz   1: sx, sy, sz, alpha   2: local x axis, glow   3: local y axis, 0   4: albedo, 0
export function primTexture(prims) {
  const data = new Float32Array(prims.length * 5 * 4);
  prims.forEach((p, i) => {
    const o = i * 20;
    data.set([p.type, ...p.c], o);
    data.set([...p.s, p.alpha], o + 4);
    data.set([...p.R[0], p.glow], o + 8);
    data.set([...p.R[1], 0], o + 12);
    data.set([...p.col, 0], o + 16);
  });
  return { data, width: 5, height: prims.length };
}

// ray against the primitive list on the CPU (for clicks); returns { t, prim } or null
export function pickRay(prims, ro, rd) {
  let best = null;
  for (const p of prims) {
    if (!p.pick) continue;
    const X = p.R[0], Y = p.R[1], Z = v.cross(X, Y);
    const d = v.sub(ro, p.c);
    const o = [v.dot(d, X), v.dot(d, Y), v.dot(d, Z)], r = [v.dot(rd, X), v.dot(rd, Y), v.dot(rd, Z)];
    // pad small things so they are easy to hit
    const s = p.s.map((q) => q + 0.02);
    let t0 = -1e9, t1 = 1e9;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(r[a]) < 1e-9) { if (Math.abs(o[a]) > s[a]) { t0 = 1e9; break; } continue; }
      let ta = (-s[a] - o[a]) / r[a], tb = (s[a] - o[a]) / r[a];
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    }
    if (t0 <= t1 && t1 > 0 && (!best || t0 < best.t)) best = { t: t0, prim: p };
  }
  return best;
}
