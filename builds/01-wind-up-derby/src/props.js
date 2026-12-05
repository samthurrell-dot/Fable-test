// src/props.js
// The kitchen table and everything on it, as meshes with painted surfaces. Nothing here moves,
// so all of it is baked (see engine/bake.js). Each item: { name, mesh, mat, matrix?, holes? }.
// Materials: { kind: 'wood'|'paint'|'ceramic'|'metal'|'cloth'|'paper'|'butter'|'glow', tex, data, rough, metal, coat }

import { lathe, roundedBox, tube, slab, merge, transform, T, S, RX, RY, RZ, M } from '../engine/mesh.js';
import { SEESAW, BOOKS, RAMP_UP, RAMP_DOWN, JUMP, DISH, BUTTER, SUGAR, COLANDER, POTS, COURSE, CYLINDERS, LINE, linePoint, lineDir } from './course.js';

const PI = Math.PI;
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// value noise, for wood and plaster
function makeNoise(seed) {
  const r = rng(seed), P = new Float32Array(256 * 256);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const at = (x, y) => P[((y & 255) << 8) | (x & 255)];
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

// ------------------------------------------------------------------ the table
export const TABLE = { x0: -1.3, x1: 1.3, z0: -0.86, z1: 0.86, thick: 0.035 };

function paintTable() {
  const W = 2048, H = 1360;
  const col = canvas(W, H), dat = canvas(W, H);
  const cx = col.getContext('2d'), dx = dat.getContext('2d');
  const img = cx.createImageData(W, H), dimg = dx.createImageData(W, H);
  const n1 = makeNoise(5), n2 = makeNoise(9), n3 = makeNoise(13);
  const planks = 12, ph = H / planks;
  const r = rng(77);
  const plankTone = Array.from({ length: planks }, () => [0.85 + r() * 0.3, r() * 1000, (r() - 0.5) * 0.004]);
  for (let y = 0; y < H; y++) {
    const pi = Math.floor(y / ph), py = (y - pi * ph) / ph;
    const [tone, off, slope] = plankTone[pi];
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      // grain: stretched noise along the plank, warped
      const gx = x * 0.004 + off, gy = y * 0.09 + n1(x * 0.003 + off, y * 0.02) * 6 + x * slope;
      const ring = Math.sin(gy * 2.2 + n2(gx, gy * 0.3) * 5) * 0.5 + 0.5;
      const fine = n3(x * 0.5, y * 0.05 + off);
      let g = 0.55 + 0.22 * Math.pow(ring, 3) + 0.12 * fine;
      // knots
      let k = 0;
      const kx = ((x + off * 37) % 900) - 450, ky = (py - 0.5) * ph;
      const kd = Math.hypot(kx * 0.35, ky);
      if (pi % 3 === 1 && kd < 40) k = Math.pow(1 - kd / 40, 2);
      g -= k * 0.35;
      // seam between planks
      const seam = Math.min(py, 1 - py) * ph;
      const sm = seam < 2.2 ? 1 - seam / 2.2 : 0;
      let R = (196 - g * 60) * tone, G = (148 - g * 58) * tone, B = (98 - g * 52) * tone;
      R *= 1 - 0.55 * sm; G *= 1 - 0.6 * sm; B *= 1 - 0.65 * sm;
      img.data[i] = R; img.data[i + 1] = G; img.data[i + 2] = B; img.data[i + 3] = 255;
      // data: R height (seams are grooves, grain a little raised), G roughness, B unused
      dimg.data[i] = 150 - sm * 150 + ring * 20 - k * 30;
      dimg.data[i + 1] = 120 + fine * 60 + k * 30;
      dimg.data[i + 2] = 0; dimg.data[i + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0); dx.putImageData(dimg, 0, 0);
  // knife scratches, a ring from a mug, a few crumbs
  cx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 160; i++) {
    const x = r() * W, y = r() * H, a = (r() - 0.5) * 0.5 + (r() < 0.5 ? 0 : PI / 2), l = 10 + r() * 70;
    cx.strokeStyle = `rgba(120,84,50,${0.15 + r() * 0.25})`; cx.lineWidth = 0.7 + r();
    cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); cx.stroke();
  }
  const ring = (x, y, rr) => { cx.strokeStyle = 'rgba(110,70,40,0.22)'; cx.lineWidth = 6; cx.beginPath(); cx.arc(x, y, rr, 0.3, PI * 1.85); cx.stroke(); cx.lineWidth = 2; cx.strokeStyle = 'rgba(90,56,30,0.25)'; cx.beginPath(); cx.arc(x + 2, y, rr - 3, 0.2, PI * 1.6); cx.stroke(); };
  ring(1180, 700, 58); ring(560, 820, 52);
  cx.globalCompositeOperation = 'source-over';
  // wax worn to a sheen in the middle (lower roughness there)
  dx.globalCompositeOperation = 'source-over';
  const gr = dx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.45);
  gr.addColorStop(0, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  dx.fillStyle = gr; dx.fillRect(0, 0, W, H);
  paintCourse(cx, dx, W, H, r);
  return { tex: col, data: dat };
}

// The course marked out on the table with strips of blue painter's tape down both edges, torn off the
// roll in short lengths (so the bends are a run of straight pieces), and left off where a prop stands.
function paintCourse(cx, dx, W, H, r) {
  const { x0, x1, z0, z1 } = TABLE;
  const px = (x, z) => [((x - x0) / (x1 - x0)) * W, ((z - z0) / (z1 - z0)) * H];
  const inBox = (x, z, cx0, cz0, hx, hz) => Math.abs(x - cx0) < hx && Math.abs(z - cz0) < hz;
  const blocked = (x, z) =>
    inBox(x, z, (RAMP_UP.x0 + RAMP_DOWN.x0) / 2, BOOKS.z, (RAMP_DOWN.x0 - RAMP_UP.x0) / 2 + 0.01, BOOKS.wide / 2 + 0.01) ||
    inBox(x, z, JUMP.x, (JUMP.z0 + DISH.z - DISH.b) / 2, 0.11, (JUMP.z0 - (DISH.z - DISH.b)) / 2 + 0.01) ||
    inBox(x, z, SEESAW.x - SEESAW.d, SEESAW.z, SEESAW.a + 0.012, SEESAW.b + 0.01) ||
    CYLINDERS.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.016) ||
    inBox(x, z, COLANDER.x, COLANDER.z, COLANDER.r + 0.01, 0.07);
  const off = 0.088, piece = 0.075, gap = 0.012, tapeW = 0.017 / (x1 - x0) * W;
  const strips = [];
  for (let s0 = 0; s0 < LINE.L; s0 += piece + gap) {
    for (const side of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= 4; k++) {
        const s = s0 + (piece * k) / 4, p = linePoint(s), d = lineDir(s);
        const x = p[0] - d[1] * off * side, z = p[1] + d[0] * off * side;
        if (blocked(x, z)) { pts.length = 0; break; }
        pts.push([x, z]);
      }
      if (pts.length < 2) continue;
      // a torn length is straight: from its first point to its last, with a little wobble
      const a = px(...pts[0]), b = px(...pts[pts.length - 1]);
      const j = () => (r() - 0.5) * 2.5;
      strips.push([a[0] + j(), a[1] + j(), b[0] + j(), b[1] + j(), 0.82 + r() * 0.12]);
    }
  }
  for (const [ax, ay, bx, by, alpha] of strips) {
    cx.lineCap = 'butt';
    cx.strokeStyle = `rgba(58,104,168,${alpha})`; cx.lineWidth = tapeW;
    cx.beginPath(); cx.moveTo(ax, ay); cx.lineTo(bx, by); cx.stroke();
    cx.strokeStyle = 'rgba(120,96,60,0.25)'; cx.lineWidth = 1;
    const nx = -(by - ay), ny = bx - ax, nl = Math.hypot(nx, ny) || 1, o = tapeW / 2;
    for (const sg of [-1, 1]) { cx.beginPath(); cx.moveTo(ax + nx / nl * o * sg, ay + ny / nl * o * sg); cx.lineTo(bx + nx / nl * o * sg, by + ny / nl * o * sg); cx.stroke(); }
    // data: tape sits a hair proud and is matt
    dx.strokeStyle = 'rgb(175,215,0)'; dx.lineWidth = tapeW;
    dx.beginPath(); dx.moveTo(ax, ay); dx.lineTo(bx, by); dx.stroke();
  }
}

function tableMesh() {
  const { x0, x1, z0, z1, thick } = TABLE;
  // top: a grid so the light atlas and the depth have enough vertices; uv = plan position
  const m = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  const nx = 64, nz = 42;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx, v = j / nz;
    m.pos.push(x0 + (x1 - x0) * u, 0, z0 + (z1 - z0) * v); m.nrm.push(0, 1, 0); m.uv.push(u, v); m.uv2.push(u, v);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; m.idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); }
  const edge = transform(roundedBox(x1 - x0, thick, z1 - z0, 0.006, { n: 4, uvRect: [0.0, 0.0, 1, 0.02] }), T(0, -thick / 2 - 0.0005, 0));
  for (let k = 0; k < edge.uv2.length; k++) edge.uv2[k] = 0.999;
  return { top: m, edge };
}

// ------------------------------------------------------------------ books
function clothTex(base, title, sub, seed) {
  const c = canvas(512, 512), x = c.getContext('2d'), r = rng(seed);
  x.fillStyle = base; x.fillRect(0, 0, 512, 512);
  // woven cloth
  for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.03 + r() * 0.05})`; x.fillRect(r() * 512, r() * 512, 1 + r() * 3, 1); }
  for (let y = 0; y < 512; y += 2) { x.fillStyle = 'rgba(0,0,0,0.04)'; x.fillRect(0, y, 512, 1); }
  // worn corners
  x.fillStyle = 'rgba(255,240,220,0.12)';
  for (const [a, b] of [[0, 0], [512, 0], [0, 512], [512, 512]]) { x.beginPath(); x.arc(a, b, 40, 0, PI * 2); x.fill(); }
  // stamped title (gold) on the front board area (upper half) and spine band
  x.fillStyle = '#caa45a'; x.font = 'italic 600 34px Georgia, serif'; x.textAlign = 'center';
  x.fillText(title, 256, 150);
  x.font = '22px Georgia, serif'; x.fillText(sub, 256, 190);
  x.strokeStyle = '#caa45a'; x.lineWidth = 2; x.strokeRect(40, 90, 432, 130);
  return c;
}
function pagesTex() {
  const c = canvas(256, 64), x = c.getContext('2d'), r = rng(3);
  x.fillStyle = '#efe6d2'; x.fillRect(0, 0, 256, 64);
  for (let y = 0; y < 64; y++) { x.fillStyle = `rgba(120,100,70,${0.05 + r() * 0.12})`; x.fillRect(0, y, 256, 0.6); }
  return c;
}

function book(w, h, d, texIndex) {
  // boards and a page block (uv ranges inside one shared book sheet)
  const cover = roundedBox(w, h, d, 0.0012, { n: 3, uvRect: [[0, 0, 0.02, 1], [0, 0, 0.02, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 0.02], [0, 0, 1, 0.02]] });
  return cover;
}

// ------------------------------------------------------------------ labels
function tinLabel() {
  const c = canvas(1024, 256), x = c.getContext('2d');
  x.fillStyle = '#efe4c8'; x.fillRect(0, 0, 1024, 256);
  x.fillStyle = '#9b2f22'; x.fillRect(0, 18, 1024, 26); x.fillRect(0, 212, 1024, 26);
  for (const ox of [0, 512]) {
    x.fillStyle = '#2c3b2a'; x.font = 'italic 700 58px Georgia, serif'; x.textAlign = 'center';
    x.fillText('Haricot beans', ox + 256, 120);
    x.font = '26px Georgia, serif'; x.fillStyle = '#5b4a33';
    x.fillText('in tomato sauce  ·  400 g', ox + 256, 168);
    x.strokeStyle = '#2c3b2a'; x.lineWidth = 2; x.strokeRect(ox + 40, 64, 432, 128);
  }
  return c;
}
function matchLabel() {
  const c = canvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#d7c39a'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#25497a'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#f0e6cc'; x.fillRect(14, 14, 228, 228);
  x.fillStyle = '#c23a28'; x.beginPath(); x.arc(128, 110, 54, 0, PI * 2); x.fill();
  x.fillStyle = '#25497a'; x.font = '700 30px Georgia, serif'; x.textAlign = 'center'; x.fillText('SAFETY', 128, 200); x.font = '20px Georgia, serif'; x.fillText('MATCHES', 128, 226);
  x.fillStyle = '#f0e6cc'; x.font = 'italic 700 46px Georgia, serif'; x.fillText('40', 128, 126);
  return c;
}
function tapeTex() {
  const c = canvas(1024, 64), x = c.getContext('2d'), r = rng(8);
  x.fillStyle = '#e8d9b0'; x.fillRect(0, 0, 1024, 64);
  for (let i = 0; i < 3000; i++) { x.fillStyle = `rgba(150,120,70,${r() * 0.08})`; x.fillRect(r() * 1024, r() * 64, 2, 1); }
  x.fillStyle = 'rgba(40,40,46,0.85)'; x.font = '600 30px "Segoe Print", "Bradley Hand", cursive'; x.textAlign = 'center';
  x.fillText('START', 300, 44); x.fillText('FINISH', 724, 44);
  x.strokeStyle = 'rgba(40,40,46,0.8)'; x.lineWidth = 2;
  for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(470 + i * 26, 14); x.lineTo(476 + i * 26, 50); x.stroke(); }
  // torn ends
  x.clearRect(0, 0, 8, 64); x.clearRect(1016, 0, 8, 64);
  return c;
}
function cardTex() {
  const c = canvas(512, 256), x = c.getContext('2d'), r = rng(12);
  x.fillStyle = '#9d9587'; x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '60,55,45' : '200,195,180'},${r() * 0.12})`; x.fillRect(r() * 512, r() * 256, 2, 2); }
  // the printed side shows at one torn edge: a strip of a cereal box design
  x.fillStyle = '#d8a52c'; x.fillRect(0, 236, 512, 20); x.fillStyle = '#b8332a'; x.fillRect(0, 246, 512, 10);
  x.strokeStyle = 'rgba(70,64,54,0.4)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 128); x.lineTo(512, 128); x.stroke();
  return c;
}
function butterTex() {
  const c = canvas(256, 256), x = c.getContext('2d'), r = rng(4);
  x.fillStyle = '#f2dc8c'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) { x.strokeStyle = `rgba(200,170,80,${0.2 + r() * 0.2})`; x.lineWidth = 2 + r() * 4; x.beginPath(); const y = r() * 256; x.moveTo(0, y); x.quadraticCurveTo(128, y + (r() - 0.5) * 30, 256, y + (r() - 0.5) * 20); x.stroke(); }
  return c;
}
function wallTex() {
  // the far kitchen wall: plaster above, plain tiles at worktop height, a shelf line
  const c = canvas(1024, 512), x = c.getContext('2d'), n = makeNoise(21);
  const img = x.createImageData(1024, 512);
  for (let y = 0; y < 512; y++) for (let i = 0; i < 1024; i++) {
    const k = (y * 1024 + i) * 4, v = 0.9 + 0.1 * n(i * 0.02, y * 0.02);
    img.data[k] = 214 * v; img.data[k + 1] = 204 * v; img.data[k + 2] = 186 * v; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  // tiles in the lower part
  for (let y = 380; y < 512; y += 22) for (let i = (y / 22) % 2 ? -22 : 0; i < 1024; i += 44) {
    x.fillStyle = '#e9e6dc'; x.fillRect(i + 1, y + 1, 42, 20);
    x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(i + 3, y + 3, 30, 4);
  }
  return c;
}
function skyTex() {
  // what is seen through the window: a pale morning sky, a garden wall and a tree, very bright
  const c = canvas(512, 512), x = c.getContext('2d'), r = rng(31);
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#9fc2e4'); g.addColorStop(0.55, '#dcebf4'); g.addColorStop(1, '#f4f1e6');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  x.fillStyle = 'rgba(255,255,255,0.6)';
  for (let i = 0; i < 18; i++) { x.beginPath(); x.ellipse(r() * 512, 60 + r() * 160, 40 + r() * 60, 12 + r() * 12, 0, 0, PI * 2); x.fill(); }
  // a tree and a hedge, back-lit, darker
  x.fillStyle = '#5d7a52';
  for (let i = 0; i < 70; i++) { x.beginPath(); x.arc(330 + (r() - 0.5) * 220, 170 + r() * 170, 20 + r() * 30, 0, PI * 2); x.fill(); }
  x.fillStyle = '#4d5a3e'; x.fillRect(0, 400, 512, 112);
  x.fillStyle = '#8a6e56'; x.fillRect(0, 380, 512, 24);
  return c;
}

export function buildProps() {
  const items = [];
  const add = (name, mesh, mat, opts = {}) => items.push({ name, mesh, mat, ...opts });

  // table
  const tt = paintTable();
  const tm = tableMesh();
  add('table', tm.top, { kind: 'wood', tex: tt.tex, data: tt.data, rough: 0.46, coat: 0.16, uvScale: [1, 1] }, { lightmap: 'table' });
  add('table edge', tm.edge, { kind: 'wood', tex: tt.tex, data: tt.data, rough: 0.5 }, { lightmap: 'none' });

  // books: two in the stack, two leaning as ramps
  const bookMats = [
    { kind: 'cloth', tex: clothTex('#3d5a4a', 'Moths of the Downs', 'A field guide', 2), rough: 0.85 },
    { kind: 'cloth', tex: clothTex('#8b3a2c', 'Bread', 'and how to bake it', 3), rough: 0.8 },
    { kind: 'cloth', tex: clothTex('#2f3e5c', 'Tides', 'a year on the shore', 4), rough: 0.8 },
    { kind: 'cloth', tex: clothTex('#7a6a3c', 'Knots', 'useful and ornamental', 5), rough: 0.85 },
  ];
  const pages = { kind: 'paper', tex: pagesTex(), rough: 0.9 };
  const bookAt = (len, wide, th, matrix, mat) => {
    const boards = transform(roundedBox(len, th, wide, 0.0015, { n: 3 }), matrix);
    const block = transform(roundedBox(len - 0.006, th - 0.004, wide - 0.004, 0.0004, { n: 2 }), M(matrix, T(0.002, 0, 0)));
    add('book', boards, mat); add('pages', block, pages);
  };
  const bh = BOOKS.h / 2;
  bookAt(BOOKS.len + 0.006, BOOKS.wide + 0.006, bh, M(T(BOOKS.x, bh / 2, BOOKS.z), RY(0.03)), bookMats[0]);
  bookAt(BOOKS.len - 0.004, BOOKS.wide - 0.01, bh, M(T(BOOKS.x + 0.004, bh * 1.5, BOOKS.z - 0.004), RY(-0.04)), bookMats[1]);
  for (const [r, mat] of [[RAMP_UP, bookMats[2]], [RAMP_DOWN, bookMats[3]]]) {
    const len = Math.hypot(r.x1 - r.x0, r.h1 - r.h0) + 0.004, ang = Math.atan2(r.h1 - r.h0, Math.abs(r.x1 - r.x0)) * Math.sign(r.x1 - r.x0);
    const th = 0.012;
    // centre of the board, pushed down by half its thickness along its normal
    const cxm = (r.x0 + r.x1) / 2, cym = (r.h0 + r.h1) / 2;
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    bookAt(len, r.b * 2 + 0.004, th, M(T(cxm - nx * th / 2, cym - ny * th / 2, r.z), RZ(ang)), mat);
  }

  // colander on two tins (holes cut in the shader)
  const cp = [];
  const CR = COLANDER.r, CH = 0.1;
  for (let i = 0; i <= 18; i++) { const t = i / 18, a = t * PI / 2; cp.push([CR * Math.cos(a) * (1 - 0.15 * t), CH * Math.sin(a)]); }
  const bowl = lathe([[CR + 0.008, 0], [CR + 0.008, 0.002], [CR + 0.001, 0.002], ...cp, [0, CH]], { seg: 72 });
  const footRing = lathe([[0.05, CH - 0.004], [0.052, CH + 0.012], [0.049, CH + 0.013], [0.047, CH - 0.002]], { seg: 48 });
  const colY = COLANDER.tinH + 0.001;
  const handles = [-1, 1].map((s) => transform(roundedBox(0.03, 0.006, 0.05, 0.0025, { n: 3 }), T(COLANDER.x + s * (CR + 0.018), colY + 0.003, COLANDER.z)));
  const enamel = { kind: 'ceramic', color: [0.92, 0.9, 0.84], rough: 0.18, coat: 1, rim: [0.17, 0.28, 0.5] };
  add('colander', transform(merge([bowl, footRing]), T(COLANDER.x, colY, COLANDER.z)), { ...enamel, holes: 1 }, { holes: true });
  add('colander handles', merge(handles), { kind: 'ceramic', color: [0.17, 0.28, 0.5], rough: 0.2, coat: 1 });
  const lab = tinLabel();
  for (const s of [-1, 1]) {
    const tz = COLANDER.z + s * COLANDER.tinDz, th = COLANDER.tinH;
    const body = lathe([[COLANDER.tinR, 0.004], [COLANDER.tinR, th - 0.004]], { seg: 48, a0: s > 0 ? 0.6 : 3.8 });
    for (let k = 0; k < body.uv.length; k += 2) body.uv[k + 1] = 1 - body.uv[k + 1];
    add('tin label', transform(body, T(COLANDER.x, 0, tz)), { kind: 'paper', tex: lab, rough: 0.7 });
    const rims = lathe([[0.0, 0], [COLANDER.tinR - 0.001, 0], [COLANDER.tinR + 0.0012, 0.001], [COLANDER.tinR + 0.0012, 0.004], [COLANDER.tinR + 0.0003, 0.0045], [COLANDER.tinR + 0.0003, 0.0045],
      [COLANDER.tinR + 0.0003, th - 0.0045], [COLANDER.tinR + 0.0012, th - 0.004], [COLANDER.tinR + 0.0012, th - 0.001], [COLANDER.tinR - 0.002, th], [COLANDER.tinR - 0.003, th - 0.002], [0, th - 0.002]], { seg: 48 });
    add('tin', transform(rims, T(COLANDER.x, 0, tz)), { kind: 'metal', color: [0.78, 0.78, 0.77], rough: 0.25 });
  }

  // pots for the slalom
  for (const p of POTS) {
    if (p.kind === 'mill') {
      const prof = [[0.0, 0], [p.r, 0], [p.r + 0.001, 0.004], [p.r - 0.002, 0.01], [p.r - 0.006, 0.05], [p.r - 0.004, 0.09], [p.r + 0.001, 0.105], [p.r - 0.001, 0.112], [p.r - 0.006, 0.12], [p.r - 0.004, 0.14], [p.r - 0.01, 0.152], [0.007, 0.156], [0.004, 0.164], [0, 0.166]];
      add('mill', transform(lathe(prof, { seg: 40 }), T(p.x, 0, p.z)), { kind: 'wood', tex: tt.tex, data: tt.data, rough: 0.35, coat: 0.6, uvScale: [0.08, 0.3], tint: [0.62, 0.42, 0.3] });
    } else {
      const top = p.h;
      const prof = [[0, 0], [p.r - 0.002, 0], [p.r, 0.003], [p.r + 0.0012, 0.02], [p.r, top * 0.55], [p.r - 0.004, top * 0.78], [p.r - 0.005, top * 0.86], [p.r - 0.002, top * 0.92], [p.r - 0.006, top * 0.98], [p.r * 0.5, top], [0, top]];
      const col = p.kind === 'salt' ? [0.93, 0.92, 0.88] : p.kind === 'pepper' ? [0.12, 0.2, 0.32] : [0.55, 0.68, 0.58];
      add(p.kind, transform(lathe(prof, { seg: 40 }), T(p.x, 0, p.z)), { kind: 'ceramic', color: col, rough: 0.12, coat: 1, dots: p.kind === 'pepper' ? 1 : 0 });
    }
  }

  // card ramp on a matchbox
  const jlen = Math.hypot(JUMP.z0 - JUMP.z1, JUMP.h1 - JUMP.h0) + 0.006, jang = Math.atan2(JUMP.h1 - JUMP.h0, JUMP.z0 - JUMP.z1);
  const cardMat = { kind: 'paper', tex: cardTex(), rough: 0.85 };
  const cth = 0.0016;
  add('card', transform(roundedBox(JUMP.b * 2 + 0.004, cth, jlen, 0.0005, { n: 2, uvRect: [0, 0, 1, 1] }), M(T(JUMP.x, (JUMP.h0 + JUMP.h1) / 2 - cth / 2, (JUMP.z0 + JUMP.z1) / 2), RX(jang))), cardMat);
  const mb = matchLabel();
  add('matchbox', transform(roundedBox(0.053, 0.03, 0.036, 0.001, { n: 2, uvRect: [[0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]] }), M(T(JUMP.x, 0.015, JUMP.box), RY(PI / 2), RZ(PI / 2))), { kind: 'paper', tex: mb, rough: 0.75 });

  // butter dish (rim walls and a floor) and the butter
  const dishMat = { kind: 'ceramic', color: [0.95, 0.94, 0.9], rough: 0.1, coat: 1 };
  const dw = DISH.wall;
  const dishParts = [
    transform(roundedBox(DISH.a * 2, DISH.floor, DISH.b * 2, 0.003, { n: 3 }), T(DISH.x, DISH.floor / 2, DISH.z)),
    transform(roundedBox(DISH.a * 2, DISH.rim, dw, 0.0035, { n: 3 }), T(DISH.x, DISH.rim / 2, DISH.z + DISH.b - dw / 2)),
    transform(roundedBox(DISH.a * 2, DISH.rim, dw, 0.0035, { n: 3 }), T(DISH.x, DISH.rim / 2, DISH.z - DISH.b + dw / 2)),
    transform(roundedBox(dw, DISH.rim, DISH.b * 2 - 0.002, 0.0035, { n: 3 }), T(DISH.x + DISH.a - dw / 2, DISH.rim / 2, DISH.z)),
    transform(roundedBox(dw, DISH.rim, DISH.b * 2 - 0.002, 0.0035, { n: 3 }), T(DISH.x - DISH.a + dw / 2, DISH.rim / 2, DISH.z)),
  ];
  add('dish', merge(dishParts), dishMat);
  add('butter', transform(roundedBox(BUTTER.a * 2, BUTTER.h - DISH.floor, BUTTER.b * 2, 0.003, { n: 4, uvRect: [0, 0, 1, 1] }), T(BUTTER.x, DISH.floor + (BUTTER.h - DISH.floor) / 2, BUTTER.z)), { kind: 'butter', tex: butterTex(), rough: 0.35, sss: 1 });

  // the see-saw: a bread board on a rolling pin; the board moves, so it is drawn with its own pose
  const SS = SEESAW;
  add('see-saw board', transform(roundedBox(SS.a * 2, SS.th, SS.b * 2, 0.0022, { n: 3 }), T(-SS.d, SS.th / 2, 0)),
    { kind: 'wood', tex: tt.tex, data: tt.data, rough: 0.5, uvScale: [0.25, 0.25], tint: [1.1, 0.98, 0.84] },
    { pose: () => M(T(SS.x, SS.pin, SS.z), RZ(SS.tilt)) });
  const pr = SS.pin / 2;
  const pinProf = [[0, -0.16], [0.006, -0.16], [0.0065, -0.125], [0.005, -0.118], [pr - 0.001, -0.112], [pr, -0.108], [pr, 0.108], [pr - 0.001, 0.112], [0.005, 0.118], [0.0065, 0.125], [0.006, 0.16], [0, 0.16]];
  add('rolling pin', transform(lathe(pinProf, { seg: 32 }), M(T(SS.x, pr, SS.z), RX(PI / 2))), { kind: 'wood', tex: tt.tex, data: tt.data, rough: 0.4, coat: 0.3, uvScale: [0.06, 0.25], tint: [1.15, 1.02, 0.86] });

  // sugar bowl on its side and a teaspoon
  const sbProf = [[0, 0], [0.025, 0], [0.027, 0.003], [0.036, 0.02], [0.04, 0.04], [0.041, 0.048], [0.0395, 0.0485], [0.035, 0.022], [0.026, 0.008], [0, 0.0075]];
  add('sugar bowl', transform(lathe(sbProf, { seg: 48 }), M(T(SUGAR.x + 0.115, 0.04, SUGAR.z + 0.13), RY(-2.1), RZ(PI / 2 + 0.08), T(0, -0.04, 0))), { kind: 'ceramic', color: [0.32, 0.47, 0.62], rough: 0.12, coat: 1 });
  const spoonBowl = transform(lathe([[0, 0], [0.008, 0.001], [0.0115, 0.004], [0.012, 0.0045], [0, 0.0005]], { seg: 24, sx: 1.5 }), M(T(0, 0.0008, 0), RX(PI)));
  const handle = transform(roundedBox(0.085, 0.0018, 0.006, 0.0008, { n: 2 }), T(-0.058, 0.0035, 0));
  add('spoon', transform(merge([transform(spoonBowl, T(0, 0.005, 0)), handle]), M(T(SUGAR.x + 0.05, 0, SUGAR.z - 0.19), RY(0.9))), { kind: 'metal', color: [0.82, 0.8, 0.77], rough: 0.12 });

  // masking tape across the line at the start
  const sp = linePoint(0), sd = lineDir(0);
  const ang = Math.atan2(sd[1], sd[0]);
  add('tape', transform(roundedBox(0.026, 0.0006, 0.2, 0.0002, { n: 2, uvRect: [[0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]] }), M(T(sp[0], 0.0003, sp[1]), RY(-ang))), { kind: 'paper', tex: tapeTex(), rough: 0.7, tapeUV: 1 });

  // things further off, for life in the background: a teapot, a mug, a jar of jam, a bread board
  const teapot = lathe([[0, 0], [0.06, 0], [0.064, 0.004], [0.075, 0.03], [0.078, 0.06], [0.07, 0.095], [0.05, 0.115], [0.03, 0.12], [0.032, 0.125], [0.012, 0.13], [0.012, 0.14], [0, 0.142]], { seg: 48 });
  const spout = tube([[0.07, 0.04, 0], [0.095, 0.07, 0], [0.11, 0.105, 0], [0.118, 0.115, 0]], (t) => 0.014 - t * 0.008, { seg: 12 });
  const thandle = tube([[-0.068, 0.095, 0], [-0.1, 0.09, 0], [-0.105, 0.06, 0], [-0.075, 0.035, 0]], 0.006, { seg: 10 });
  add('teapot', transform(merge([teapot, spout, thandle]), M(T(0.25, 0, 0.72), RY(2.4))), { kind: 'ceramic', color: [0.55, 0.18, 0.13], rough: 0.08, coat: 1 });
  const mugP = [[0, 0.003], [0.034, 0], [0.036, 0.002], [0.037, 0.09], [0.034, 0.091], [0.033, 0.006], [0, 0.007]];
  add('mug', transform(merge([lathe(mugP, { seg: 40 }), transform(tube([[0.035, 0.07, 0], [0.058, 0.066, 0], [0.06, 0.035, 0], [0.035, 0.025, 0]], 0.005, { seg: 8 }), RY(0))]), M(T(-0.45, 0, 0.66), RY(-0.6))), { kind: 'ceramic', color: [0.88, 0.86, 0.8], rough: 0.1, coat: 1, band: 1 });
  add('tea', transform(lathe([[0, 0.075], [0.0335, 0.075]], { seg: 32 }), T(-0.45, 0, 0.66)), { kind: 'ceramic', color: [0.34, 0.18, 0.08], rough: 0.03, coat: 1 }, { tea: true });
  add('board', transform(roundedBox(0.36, 0.018, 0.24, 0.006, { n: 4 }), M(T(-0.2, 0.009, 0.74), RY(0.08))), { kind: 'wood', tex: tt.tex, data: tt.data, rough: 0.5, uvScale: [0.3, 0.3], tint: [1.08, 1.0, 0.92] });

  // the room beyond the table: far wall with a window, side walls, floor, all well out of focus
  const room = { kind: 'paint', tex: wallTex(), rough: 0.9 };
  const wall = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  const quad = (m, a, b, c, d, n, uvs) => { const base = m.pos.length / 3; for (const [p, uv] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [d, uvs[3]]]) { m.pos.push(...p); m.nrm.push(...n); m.uv.push(...uv); m.uv2.push(0.999, 0.999); } m.idx.push(base, base + 1, base + 2, base, base + 2, base + 3); };
  const WZ = 1.45, WY0 = -0.9, WY1 = 1.6;
  // far wall around the window opening (window x -0.9..0.9, y 0.3..1.5)
  const W = WINDOW;
  const strip = (x0, x1, y0, y1) => quad(wall, [x0, y0, WZ], [x0, y1, WZ], [x1, y1, WZ], [x1, y0, WZ], [0, 0, -1], [[(x0 + 3) / 6, (y0 - WY0) / 2.5], [(x0 + 3) / 6, (y1 - WY0) / 2.5], [(x1 + 3) / 6, (y1 - WY0) / 2.5], [(x1 + 3) / 6, (y0 - WY0) / 2.5]]);
  strip(-3, W.x0, WY0, WY1); strip(W.x1, 3, WY0, WY1); strip(W.x0, W.x1, WY0, W.y0); strip(W.x0, W.x1, W.y1, WY1);
  // side walls, front wall and floor
  quad(wall, [-3, WY0, -2.4], [-3, WY1, -2.4], [-3, WY1, WZ], [-3, WY0, WZ], [1, 0, 0], [[0, 0], [0, 1], [1, 1], [1, 0]]);
  quad(wall, [3, WY0, WZ], [3, WY1, WZ], [3, WY1, -2.4], [3, WY0, -2.4], [-1, 0, 0], [[0, 0], [0, 1], [1, 1], [1, 0]]);
  quad(wall, [3, WY0, -2.4], [3, WY1, -2.4], [-3, WY1, -2.4], [-3, WY0, -2.4], [0, 0, 1], [[0, 0], [0, 1], [1, 1], [1, 0]]);
  add('walls', wall, room, { lightmap: 'none', far: true });
  const floor = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  quad(floor, [-3, WY0, -2.4], [-3, WY0, WZ], [3, WY0, WZ], [3, WY0, -2.4], [0, 1, 0], [[0, 0], [0, 1], [1, 1], [1, 0]]);
  add('floor', floor, { kind: 'paint', color: [0.28, 0.2, 0.14], rough: 0.8 }, { lightmap: 'none', far: true });
  // the window: sky behind, frame and glazing bars in front, a sill with a plant
  const sky = { pos: [], nrm: [], uv: [], uv2: [], idx: [] };
  quad(sky, [W.x0 - 0.3, W.y0 - 0.2, WZ + 0.4], [W.x0 - 0.3, W.y1 + 0.3, WZ + 0.4], [W.x1 + 0.3, W.y1 + 0.3, WZ + 0.4], [W.x1 + 0.3, W.y0 - 0.2, WZ + 0.4], [0, 0, -1], [[0, 0], [0, 1], [1, 1], [1, 0]]);
  add('sky', sky, { kind: 'glow', tex: skyTex(), strength: 5.5 }, { lightmap: 'none', far: true, noShadow: true });
  const bars = [];
  const fw = W.frame, mw = W.bar;
  bars.push(transform(roundedBox(W.x1 - W.x0 + fw * 2, fw, 0.06, 0.004), T(0, W.y0 - fw / 2, WZ)), transform(roundedBox(W.x1 - W.x0 + fw * 2, fw, 0.06, 0.004), T(0, W.y1 + fw / 2, WZ)));
  bars.push(transform(roundedBox(fw, W.y1 - W.y0, 0.06, 0.004), T(W.x0 - fw / 2, (W.y0 + W.y1) / 2, WZ)), transform(roundedBox(fw, W.y1 - W.y0, 0.06, 0.004), T(W.x1 + fw / 2, (W.y0 + W.y1) / 2, WZ)));
  for (const x of W.cols) bars.push(transform(roundedBox(mw, W.y1 - W.y0, 0.035, 0.003), T(x, (W.y0 + W.y1) / 2, WZ + 0.01)));
  for (const y of W.rows) bars.push(transform(roundedBox(W.x1 - W.x0, mw, 0.035, 0.003), T(0, y, WZ + 0.01)));
  bars.push(transform(roundedBox(W.x1 - W.x0 + 0.24, 0.03, 0.2, 0.006), T(0, W.y0 - fw - 0.015, WZ - 0.06)));
  add('window frame', merge(bars), { kind: 'paint', color: [0.93, 0.92, 0.88], rough: 0.5 }, { lightmap: 'none', far: true });
  const pot = lathe([[0, 0], [0.05, 0], [0.065, 0.11], [0.068, 0.115], [0, 0.115]], { seg: 32 });
  add('plant pot', transform(pot, T(0.55, W.y0 - fw, WZ - 0.08)), { kind: 'ceramic', color: [0.68, 0.36, 0.22], rough: 0.6 }, { lightmap: 'none', far: true });
  const leaves = [];
  const lr = rng(40);
  for (let i = 0; i < 22; i++) {
    const a = lr() * PI * 2, h = 0.15 + lr() * 0.25, pts = [];
    for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([0.55 + Math.cos(a) * t * 0.12, W.y0 - fw + 0.11 + t * h, WZ - 0.08 + Math.sin(a) * t * 0.12]); }
    leaves.push(tube(pts, (t) => 0.004 + Math.sin(t * PI) * 0.012, { seg: 6 }));
  }
  add('plant', merge(leaves), { kind: 'paint', color: [0.16, 0.3, 0.12], rough: 0.6 }, { lightmap: 'none', far: true, noShadow: true });
  return items;
}

// The window in the far wall, which the morning sun shines through (also used by the light).
export const WINDOW = { z: 1.45, x0: -1.4, x1: 1.2, y0: 0.32, y1: 1.5, frame: 0.07, bar: 0.035, cols: [-0.52, 0.36], rows: [0.95] };

// Sugar granules, spilled in a fan from the bowl over the far bend.
export function sugarGrains(count) {
  const r = rng(99), out = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    let x, z;
    // denser near the bowl, thinning out across the bend
    for (;;) {
      const a = r() * PI * 2, d = Math.sqrt(r());
      x = SUGAR.x + Math.cos(a) * SUGAR.rx * d * 1.15; z = SUGAR.z + Math.sin(a) * SUGAR.rz * d * 1.1;
      const toBowl = Math.hypot(x - (SUGAR.x + 0.09), z - (SUGAR.z + 0.12));
      if (r() < Math.exp(-toBowl * 6) + 0.25) break;
    }
    out[i * 4] = x; out[i * 4 + 1] = z; out[i * 4 + 2] = r() * PI * 2; out[i * 4 + 3] = 0.6 + r() * 0.7;
  }
  // a little heap where the bowl spilt
  return out;
}
