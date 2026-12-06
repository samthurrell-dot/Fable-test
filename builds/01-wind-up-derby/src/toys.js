// src/toys.js
// The four tin toys: shape (built in code from pressed and folded sheet), print (painted plate by
// plate on one sheet per toy), and the physics body (contact spheres where wheels, feet and shell
// meet the world). Units are metres; x is forward, y up; the body origin is its centre of mass.

import { lathe, roundedBox, tube, slab, merge, transform, T, S, RX, RY, RZ, M } from '../engine/mesh.js';
import { createSheet, path, letter } from './tinprint.js';

const PI = Math.PI;

// Replace a mesh's uv with a flat projection onto two axes (the print as it lay on the flat sheet
// before the press stamped it into shape).
function planar(mesh, ax, ay, a0, a1, b0, b1, rect, flipA = false) {
  for (let k = 0; k < mesh.pos.length / 3; k++) {
    let u = (mesh.pos[k * 3 + ax] - a0) / (a1 - a0), v = (mesh.pos[k * 3 + ay] - b0) / (b1 - b0);
    if (flipA) u = 1 - u;
    u = Math.min(1, Math.max(0, u)); v = Math.min(1, Math.max(0, v));
    mesh.uv[k * 2] = rect[0] + (rect[2] - rect[0]) * u;
    mesh.uv[k * 2 + 1] = rect[1] + (rect[3] - rect[1]) * v;
  }
  return mesh;
}

// Pressed tin wheel, axis along z, radius r, width w.
function wheelMesh(r, w, rect) {
  const h = w / 2;
  const prof = [[0, -h * 1.05], [r * 0.35, -h * 1.05], [r * 0.55, -h * 0.85], [r * 0.6, -h * 0.85], [r * 0.82, -h * 0.95], [r * 0.95, -h * 0.9],
    [r, -h * 0.55], [r * 1.02, 0], [r, h * 0.55], [r * 0.95, h * 0.9], [r * 0.82, h * 0.95], [r * 0.6, h * 0.85], [r * 0.55, h * 0.85], [r * 0.35, h * 1.05], [0, h * 1.05]];
  const m = lathe(prof, { seg: 36 });
  planar(m, 0, 2, -r * 1.05, r * 1.05, -r * 1.05, r * 1.05, rect);
  return transform(m, RX(PI / 2));
}

// Butterfly key on a stem, turning about +x, base at the origin.
function keyMesh(rect, size = 1) {
  const stem = tube([[0, 0, 0], [0.007 * size, 0, 0], [0.011 * size, 0, 0]], 0.0012 * size, { seg: 8, uvRect: rect });
  const lobe = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * PI * 2;
    const r = 0.0034 + 0.0036 * Math.abs(Math.sin(a)) ** 1.5;
    lobe.push([Math.cos(a) * r * 0.8, Math.sin(a) * r * 1.3]);
  }
  const wing = slab(lobe.reverse(), 0.0009, { uvRect: rect });
  const w = transform(wing, M(S(size, size, size), T(0.0135, 0, 0)));
  const collar = transform(lathe([[0, 0], [0.0024, 0], [0.0026, 0.0012], [0.0018, 0.002], [0, 0.002]], { seg: 16, uvRect: rect }), M(T(0.001, 0, 0), RZ(-PI / 2), S(size, size, size)));
  return merge([stem, w, collar]);
}

// A unit rod along +x (length 1, radius 1) for limbs posed each frame.
export const ROD = lathe([[0, 0], [1, 0], [1, 0], [1, 1], [1, 1], [0, 1]], { seg: 10 });
for (let k = 0; k < ROD.pos.length; k += 3) { const x = ROD.pos[k], y = ROD.pos[k + 1]; ROD.pos[k] = y; ROD.pos[k + 1] = -x; const nx = ROD.nrm[k], ny = ROD.nrm[k + 1]; ROD.nrm[k] = ny; ROD.nrm[k + 1] = -nx; }

// ---------------------------------------------------------------- beetle car
function beetle() {
  const sheet = createSheet(7);
  const R = { shell: [0, 0, 0.5, 0.5], head: [0.5, 0, 0.75, 0.25], wheel: [0.75, 0, 1, 0.25], key: [0.5, 0.25, 0.625, 0.375], tin: [0.625, 0.25, 0.75, 0.375], plate: [0.75, 0.25, 1, 0.5] };
  const SX = 1.36, RAD = 0.0265;
  // shell: a dome pressed from one sheet, with a rolled lip
  const shellProf = [[RAD - 0.0004, -0.0012], [RAD + 0.0007, -0.0006], [RAD + 0.0009, 0.0006], [RAD + 0.0002, 0.0016], [RAD + 0.0002, 0.0016],
    [RAD - 0.0002, 0.006], [RAD - 0.0018, 0.012], [RAD - 0.0048, 0.0178], [RAD - 0.0092, 0.0228], [RAD - 0.0148, 0.0262], [RAD - 0.0208, 0.0282], [0, 0.029]];
  const shell = planar(lathe(shellProf, { seg: 56, sx: SX }), 0, 2, -RAD * SX * 1.03, RAD * SX * 1.03, -RAD * 1.03, RAD * 1.03, R.shell);
  const head = planar(lathe([[0.0118, 0], [0.0117, 0.002], [0.0108, 0.0055], [0.0086, 0.0085], [0.0052, 0.0106], [0, 0.0114]], { seg: 32, sz: 1.05 }), 0, 2, -0.0122, 0.0122, -0.0125, 0.0125, R.head);
  const headM = transform(head, M(T(0.0322, 0.0045, 0), RZ(-PI / 2 + 0.25)));
  const plate = transform(roundedBox(0.069, 0.0022, 0.047, 0.0008, { n: 3, uvRect: R.plate }), T(0, -0.0018, 0));
  const tabs = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) tabs.push(transform(roundedBox(0.006, 0.0042, 0.0012, 0.0003, { n: 2, uvRect: R.tin }), M(T(sx * 0.014, -0.0028, sz * (RAD - 0.0002)), RX(sz * 0.35))));
  const ant = [];
  for (const sz of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([0.036 + t * 0.012, 0.012 + Math.sin(t * PI * 0.7) * 0.011, sz * (0.004 + t * 0.008)]); }
    ant.push(tube(pts, 0.0006, { seg: 6, uvRect: R.tin }));
    const tip = pts[pts.length - 1];
    ant.push(transform(lathe([[0, -0.0018], [0.0015, -0.0012], [0.0018, 0], [0.0015, 0.0012], [0, 0.0018]], { seg: 10, uvRect: [0.52, 0.02, 0.53, 0.03] }), T(...tip)));
  }
  const body = merge([shell, headM, plate, ...tabs, ...ant]);

  // the print
  sheet.part(R.shell, 74, 55, (p) => {
    const cx = 37, cy = 27.5, rx = 36.5, ry = 27;
    p.coat((c) => { path.ellipse(c, cx, cy, rx, ry); c.fill(); });
    p.plate('green', '#1f6e4a', (c) => { path.ellipse(c, cx, cy, rx - 0.4, ry - 0.4); c.fill(); });
    p.dots('blue', '#0e3b4a', (c) => { c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, PI * 2); c.ellipse(cx, cy, rx - 9, ry - 7, 0, 0, PI * 2, true); }, 0.55, 0.32);
    // spots on the wing cases
    const spots = [[18, 14, 4.2], [18, 41, 4.2], [30, 9, 3.2], [30, 46, 3.2], [48, 15, 3.6], [48, 40, 3.6], [8, 27.5, 3]];
    p.plate('yellow', '#f0b928', (c) => { for (const [x, y, r] of spots) { path.ellipse(c, x, y, r, r * 0.9); c.fill(); } });
    // racing roundel on the back
    p.plate('white', '#f3eee2', (c) => { path.ellipse(c, 36, 27.5, 8.2, 8.2); c.fill(); });
    p.plate('red', '#c4322a', (c) => {
      c.fillRect(56, 25.6, 18, 3.8);
      for (const [x, y, r] of spots) { path.ellipse(c, x + 0.6, y, r * 0.42, r * 0.38); c.fill(); }
      letter(c, '7', 36, 27.8, 12, { rot: PI / 2 });
    });
    p.key('#17201f', (c) => {
      c.lineWidth = 0.7;
      // the wing-case seam, the pronotum line, rings round the spots and the roundel
      c.beginPath(); c.moveTo(1, 27.5); c.lineTo(28, 27.5); c.moveTo(44, 27.5); c.lineTo(57, 27.5); c.stroke();
      c.beginPath(); c.ellipse(64, 27.5, 9, 24, 0, PI * 0.55, PI * 1.45); c.stroke();
      for (const [x, y, r] of spots) { path.ellipse(c, x, y, r, r * 0.9); c.stroke(); }
      path.ellipse(c, 36, 27.5, 8.2, 8.2); c.lineWidth = 0.9; c.stroke();
      c.lineWidth = 1.6; path.ellipse(c, cx, cy, rx - 1.2, ry - 1.2); c.stroke();
      letter(c, 'SCARAB', 20, 27.5, 3.1, { rot: PI / 2, weight: 700 });
    });
    p.emboss((c) => {
      c.beginPath(); c.moveTo(1, 27.5); c.lineTo(28, 27.5); c.moveTo(44, 27.5); c.lineTo(57, 27.5); c.stroke();
      c.beginPath(); c.ellipse(64, 27.5, 9, 24, 0, PI * 0.55, PI * 1.45); c.stroke();
      path.ellipse(c, 36, 27.5, 8.2, 8.2); c.stroke();
      c.lineWidth = 1.4; path.ellipse(c, cx, cy, rx - 1.2, ry - 1.2); c.stroke();
    }, 0.9);
    p.wear((c) => { c.lineWidth = 1.1; c.globalAlpha = 0.9; path.ellipse(c, cx, cy, rx + 0.2, ry + 0.2); c.stroke(); });
    p.scratches(18, 0.25);
    p.wear((c) => { for (let i = 0; i < 70; i++) { const a = p.rand() * PI * 2, d = 0.94 + p.rand() * 0.06; c.globalAlpha = p.rand(); c.fillRect(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 0.6 + p.rand() * 2.5, 0.5 + p.rand()); } });
  });
  sheet.part(R.head, 24, 25, (p) => {
    p.coat((c) => c.fillRect(0, 0, 24, 25));
    p.plate('key', '#1a1d1f', (c) => c.fillRect(0, 0, 24, 25));
    p.plate('white', '#f3eee2', (c) => { path.ellipse(c, 15, 6.5, 3.6, 3.2); c.fill(); path.ellipse(c, 15, 18.5, 3.6, 3.2); c.fill(); });
    p.plate('red', '#c4322a', (c) => { path.ellipse(c, 16.5, 6.8, 1.7, 1.7); c.fill(); path.ellipse(c, 16.5, 18.2, 1.7, 1.7); c.fill(); });
    p.plate('yellow', '#f0b928', (c) => { c.fillRect(1, 11.4, 9, 2.2); });
    p.scuffEdges(0.06, 40);
  });
  paintWheel(sheet, R.wheel, '#c4322a', '#f0b928', 6);
  paintKey(sheet, R.key);
  sheet.part(R.tin, 10, 10, (p) => { p.scratches(6, 0.6); });
  sheet.part(R.plate, 70, 48, (p) => { p.scratches(10, 0.4); });

  const WR = 0.0086;
  const wheels = [[0.0225, 0.0282, true], [0.0225, -0.0282, true], [-0.0225, 0.0282, false], [-0.0225, -0.0282, false]].map(([x, z, front]) => ({ at: [x, 0, z], r: WR, front, mesh: wheelMesh(WR, 0.0052, R.wheel), flip: z < 0 }));
  const key = { at: [-0.0335, 0.0175, 0], dir: [-1, 0.28, 0], mesh: keyMesh(R.key) };
  const m = 0.055;
  return {
    id: 'beetle', name: 'Scarab', label: 'the beetle car', number: 7, colour: '#1f6e4a', sheet, body, wheels, key, gait: 'wheels',
    phys: {
      mass: m, inertia: [m * (0.03 ** 2 + 0.054 ** 2) / 12, m * (0.071 ** 2 + 0.054 ** 2) / 12, m * (0.071 ** 2 + 0.03 ** 2) / 12],
      points: [
        ...wheels.map((w) => ({ p: w.at, r: WR, kind: 'wheel', drive: !w.front, steer: w.front, grip: 1.1, roll: 0.018 })),
        { p: [0, 0.028, 0], r: 0.004, kind: 'hull' }, { p: [0, 0.009, 0.026], r: 0.004, kind: 'hull' }, { p: [0, 0.009, -0.026], r: 0.004, kind: 'hull' },
        { p: [0.034, 0.005, 0], r: 0.005, kind: 'hull' }, { p: [-0.034, 0.005, 0], r: 0.005, kind: 'hull' }, { p: [-0.024, 0.02, 0], r: 0.006, kind: 'hull' }, { p: [0.022, 0.02, 0], r: 0.006, kind: 'hull' },
      ],
      spheres: [{ p: [0.017, 0.008, 0], r: 0.023 }, { p: [-0.017, 0.008, 0], r: 0.023 }],
    },
    stats: { force: 0.27, top: 0.62, runSeconds: 7.5 },
    sugarRoll: 0.3,     // wide wheels: ploughs through the sugar
    traits: { good: 'Grips: ploughs straight through the sugar', bad: 'Not the quickest up the books', speed: 2, spring: 3, grip: 4 },
    ground: -WR,
  };
}

function paintWheel(sheet, rect, a, b, spokes, hub = '#f3eee2') {
  sheet.part(rect, 20, 20, (p) => {
    p.coat((c) => { path.ellipse(c, 10, 10, 9.2, 9.2); c.fill(); });
    p.plate('red', a, (c) => { path.ellipse(c, 10, 10, 8.6, 8.6); c.fill(); });
    p.plate('yellow', b, (c) => {
      for (let i = 0; i < spokes; i++) { const an = (i / spokes) * PI * 2; c.save(); c.translate(10, 10); c.rotate(an); c.fillRect(1.5, -0.7, 5.8, 1.4); c.restore(); }
      path.ellipse(c, 10, 10, 2.6, 2.6); c.fill();
    });
    p.key('#17201f', (c) => { c.lineWidth = 0.6; path.ellipse(c, 10, 10, 7.6, 7.6); c.stroke(); path.ellipse(c, 10, 10, 1.1, 1.1); c.fill(); });
    p.emboss((c) => { c.lineWidth = 0.8; path.ellipse(c, 10, 10, 7.6, 7.6); c.stroke(); path.ellipse(c, 10, 10, 2.6, 2.6); c.stroke(); });
    // the tread is always bare
    p.wear((c) => { c.lineWidth = 1.6; path.ellipse(c, 10, 10, 9.6, 9.6); c.stroke(); c.globalAlpha = 0.6; c.lineWidth = 1.2; path.ellipse(c, 10, 10, 8.4, 8.4); c.stroke(); });
    p.scratches(4, 0.3);
  });
}

function paintKey(sheet, rect) {
  sheet.part(rect, 10, 10, (p) => {
    p.lacquer('#c99a3c', (c) => c.fillRect(0, 0, 10, 10));
    p.scratches(8, 0.5);
    p.wear((c) => { c.globalAlpha = 0.5; c.fillRect(0, 0, 10, 1.2); c.fillRect(0, 8.8, 10, 1.2); });
  });
}

// ---------------------------------------------------------------- hopping bird
function bird() {
  const sheet = createSheet(11);
  const R = { body: [0, 0, 0.5, 0.5], head: [0.5, 0, 0.75, 0.25], wing: [0.5, 0.25, 0.75, 0.5], tail: [0.75, 0, 1, 0.25], beak: [0.75, 0.25, 0.875, 0.375], key: [0.875, 0.25, 1, 0.375], tin: [0.75, 0.375, 0.875, 0.5], foot: [0.875, 0.375, 1, 0.5] };
  const Y = -0.022;   // ground at 0 in the drawing below, shifted so the origin is the centre of mass
  const bodyProf = [[0, 0], [0.006, 0.0008], [0.0118, 0.004], [0.0158, 0.0095], [0.0178, 0.017], [0.0182, 0.025], [0.0172, 0.033], [0.0145, 0.041], [0.0102, 0.0475], [0.0048, 0.0515], [0, 0.0525]];
  const bodyL = lathe(bodyProf, { seg: 40, sz: 0.92 });
  // lathe axis y -> x (tail at -x), tilted nose-up a little
  let body = transform(bodyL, M(T(-0.024, 0.03 + Y, 0), RZ(-PI / 2 + 0.22)));
  body = planar(body, 0, 1, -0.034, 0.03, 0.005 + Y, 0.055 + Y, R.body);
  const head = planar(transform(lathe([[0, -0.0118], [0.006, -0.0102], [0.0103, -0.006], [0.0118, 0], [0.0103, 0.006], [0.006, 0.0102], [0, 0.0118]], { seg: 32 }), T(0.0215, 0.0465 + Y, 0)), 0, 1, 0.0095, 0.0335, 0.0345 + Y, 0.0585 + Y, R.head);
  const beak = transform(lathe([[0.0036, 0], [0.0032, 0.003], [0.0018, 0.0072], [0, 0.0098]], { seg: 16, uvRect: R.beak }), M(T(0.0315, 0.0458 + Y, 0), RZ(-PI / 2 - 0.12)));
  // tail: a flat fan, turned up
  const fan = [];
  for (let i = 0; i <= 12; i++) { const a = -0.55 + (i / 12) * 1.1; fan.push([-Math.cos(a) * 0.026, Math.sin(a) * 0.026 * (1 + 0.08 * Math.cos(i * PI))]); }
  fan.push([0, 0.004], [0, -0.004]);
  const tail = transform(slab(fan.reverse(), 0.0007, { uvRect: R.tail }), M(T(-0.019, 0.034 + Y, 0), RZ(-0.5), RX(PI / 2)));
  // wings on each side
  const wingShape = [[0.012, 0.004], [0.006, 0.0095], [-0.004, 0.0105], [-0.016, 0.007], [-0.026, 0.0015], [-0.018, -0.001], [-0.006, -0.0045], [0.006, -0.004]];
  const wings = [-1, 1].map((sz) => transform(slab(sz > 0 ? wingShape : wingShape.slice().reverse().map(([x, y]) => [x, y]), 0.0008, { uvRect: R.wing }), M(T(-0.004, 0.031 + Y, sz * 0.0178), RY(sz * 0.12), RZ(-0.2))));
  // wire legs and flat feet
  const legs = [], feet = [];
  for (const sz of [-1, 1]) {
    legs.push(tube([[0.002, 0.016 + Y, sz * 0.007], [0.004, 0.009 + Y, sz * 0.0075], [0.001, 0.0035 + Y, sz * 0.008], [0.002, 0.0012 + Y, sz * 0.008]], 0.0008, { seg: 6, uvRect: R.tin }));
    const toe = [[0.009, 0], [0.006, 0.0018], [0.002, 0.0012], [-0.004, 0.0012], [-0.006, 0], [-0.004, -0.0012], [0.002, -0.0012], [0.006, -0.0018]];
    feet.push(transform(slab(toe, 0.0008, { uvRect: R.foot }), M(T(0.0035, 0.0004 + Y, sz * 0.0085), RX(-PI / 2), S(1.35, 1.6, 1))));
  }
  const bodyAll = merge([body, head, beak, tail, ...wings, ...legs, ...feet]);

  sheet.part(R.body, 64, 50, (p) => {
    // x 0..64 runs tail to beak, y 0..50 runs ground up; the canvas y goes down, so flip by drawing at 50 - y
    p.coat((c) => c.fillRect(0, 0, 64, 50));
    p.plate('yellow', '#e7c766', (c) => c.fillRect(0, 0, 64, 50));
    p.plate('red', '#c9452c', (c) => { c.beginPath(); c.ellipse(46, 18, 20, 16, -0.3, 0, PI * 2); c.fill(); });
    p.plate('green', '#5b5232', (c) => { c.beginPath(); c.moveTo(0, 50); c.lineTo(64, 50); c.lineTo(64, 37); c.bezierCurveTo(50, 37, 40, 30, 26, 27); c.bezierCurveTo(16, 25, 6, 28, 0, 30); c.closePath(); c.fill(); });
    p.dots('blue', '#3a2a1c', (c) => { c.beginPath(); c.rect(0, 30, 64, 20); }, 0.5, 0.3);
    p.dots('red', '#a8352a', (c) => { c.beginPath(); c.rect(30, 0, 34, 14); }, 0.6, 0.28);
    p.key('#2a1c14', (c) => {
      c.lineWidth = 0.6;
      for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) { const x = 6 + i * 6 + (r % 2) * 3, y = 32 + r * 4; c.beginPath(); c.arc(x, y, 2.6, 0.15 * PI, 0.85 * PI); c.stroke(); }
      c.beginPath(); c.moveTo(30, 26); c.bezierCurveTo(40, 30, 52, 36, 64, 37); c.stroke();
    });
    p.emboss((c) => { c.beginPath(); c.moveTo(30, 26); c.bezierCurveTo(40, 30, 52, 36, 64, 37); c.stroke(); for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(12 + i * 8, 38, 3, 0.15 * PI, 0.85 * PI); c.stroke(); } }, 0.8);
    p.scuffEdges(0.05, 30, 'lr');
    p.scratches(12, 0.2);
  });
  sheet.part(R.head, 24, 24, (p) => {
    p.coat((c) => c.fillRect(0, 0, 24, 24));
    p.plate('green', '#5b5232', (c) => c.fillRect(0, 0, 24, 24));
    p.plate('red', '#c9452c', (c) => { c.beginPath(); c.ellipse(18, 18, 9, 7, 0, 0, PI * 2); c.fill(); });
    p.plate('white', '#f3eee2', (c) => { path.ellipse(c, 15.5, 9.5, 3.2, 3.2); c.fill(); });
    p.key('#121414', (c) => { path.ellipse(c, 16.2, 9.6, 1.9, 1.9); c.fill(); c.lineWidth = 0.5; path.ellipse(c, 15.5, 9.5, 3.2, 3.2); c.stroke(); });
    p.plate('white', '#ffffff', (c) => { path.ellipse(c, 16.9, 9, 0.6, 0.6); c.fill(); });
    p.emboss((c) => { path.ellipse(c, 15.5, 9.5, 3.2, 3.2); c.stroke(); }, 0.7);
  });
  sheet.part(R.wing, 40, 16, (p) => {
    p.coat((c) => c.fillRect(0, 0, 40, 16));
    p.lacquer('#2e6a74', (c) => c.fillRect(0, 0, 40, 16));
    p.key('#13282b', (c) => { c.lineWidth = 0.6; for (let i = 0; i < 7; i++) { c.beginPath(); c.moveTo(6 + i * 4.6, 1); c.quadraticCurveTo(4 + i * 4.6, 8, 8 + i * 4.6, 15); c.stroke(); } });
    p.plate('yellow', '#e7c766', (c) => { c.fillRect(30, 0, 10, 16); });
    p.emboss((c) => { for (let i = 0; i < 7; i++) { c.beginPath(); c.moveTo(6 + i * 4.6, 1); c.quadraticCurveTo(4 + i * 4.6, 8, 8 + i * 4.6, 15); c.stroke(); } }, 0.7);
    p.scuffEdges(0.08, 30);
  });
  sheet.part(R.tail, 30, 30, (p) => {
    p.coat((c) => c.fillRect(0, 0, 30, 30));
    p.plate('green', '#5b5232', (c) => c.fillRect(0, 0, 30, 30));
    p.plate('yellow', '#e7c766', (c) => { for (let i = 0; i < 6; i++) c.fillRect(0, 2 + i * 5, 30, 1.4); });
    p.key('#2a1c14', (c) => { c.lineWidth = 0.5; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(30, 15); c.lineTo(0, i * 3.75); c.stroke(); } });
    p.emboss((c) => { for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(30, 15); c.lineTo(0, i * 3.75); c.stroke(); } }, 0.6);
    p.scuffEdges(0.06, 30, 'l');
  });
  sheet.part(R.beak, 10, 10, (p) => { p.coat((c) => c.fillRect(0, 0, 10, 10)); p.plate('yellow', '#efb52c', (c) => c.fillRect(0, 0, 10, 10)); p.plate('red', '#d06a2a', (c) => c.fillRect(0, 0, 10, 3)); p.scuffEdges(0.1, 10, 't'); });
  sheet.part(R.foot, 10, 10, (p) => { p.coat((c) => c.fillRect(0, 0, 10, 10)); p.plate('red', '#cf5a2a', (c) => c.fillRect(0, 0, 10, 10)); p.scuffEdges(0.2, 30); });
  sheet.part(R.tin, 10, 10, (p) => p.scratches(6, 0.6));
  paintKey(sheet, R.key);

  const key = { at: [-0.006, 0.026 + Y, 0.0185], dir: [0, 0.15, 1], mesh: keyMesh(R.key, 0.9) };
  const m = 0.04;
  return {
    id: 'bird', name: 'Hopper', label: 'the hopping bird', number: 3, colour: '#c9452c', sheet, body: bodyAll, wheels: [], key, gait: 'hop',
    phys: {
      mass: m, inertia: [m * (0.05 ** 2 + 0.04 ** 2) / 12, m * (0.06 ** 2 + 0.04 ** 2) / 12, m * (0.06 ** 2 + 0.05 ** 2) / 12],
      points: [
        { p: [0.0125, 0.0045 + Y, 0.0085], r: 0.0045, kind: 'foot', mu: 0.8 }, { p: [0.0125, 0.0045 + Y, -0.0085], r: 0.0045, kind: 'foot', mu: 0.8 },
        { p: [-0.006, 0.0045 + Y, 0.0085], r: 0.0045, kind: 'foot', mu: 0.8 }, { p: [-0.006, 0.0045 + Y, -0.0085], r: 0.0045, kind: 'foot', mu: 0.8 },
        { p: [-0.042, 0.045 + Y, 0], r: 0.004, kind: 'hull' }, { p: [0.04, 0.045 + Y, 0], r: 0.003, kind: 'hull' },
        { p: [0.02, 0.058 + Y, 0], r: 0.004, kind: 'hull' }, { p: [-0.004, 0.03 + Y, 0.018], r: 0.005, kind: 'hull' }, { p: [-0.004, 0.03 + Y, -0.018], r: 0.005, kind: 'hull' },
        { p: [-0.02, 0.016 + Y, 0], r: 0.006, kind: 'hull' },
      ],
      spheres: [{ p: [0.008, 0.032 + Y, 0], r: 0.02 }, { p: [-0.016, 0.03 + Y, 0], r: 0.018 }],
    },
    stats: { force: 0.0, top: 0.55, runSeconds: 7, hop: { up: 0.46, fwd: 0.94, period: 0.096 } }, upright: 9,
    traits: { good: 'Hops up the books faster than anyone', bad: 'Wanders, and the sugar slows it', speed: 2, spring: 3, grip: 3 },
    ground: Y,
  };
}

// ---------------------------------------------------------------- rocket on wheels
function rocket() {
  const sheet = createSheet(23);
  const R = { body: [0, 0, 1, 0.5], fin: [0, 0.5, 0.25, 0.75], flame: [0.25, 0.5, 0.5, 0.75], wheel: [0.5, 0.5, 0.75, 0.75], key: [0.75, 0.5, 0.875, 0.625], tin: [0.875, 0.5, 1, 0.625], port: [0.75, 0.625, 1, 0.875] };
  const AX = 0.0125;
  const prof = [[0.0072, 0], [0.0098, 0.0006], [0.0112, 0.002], [0.0118, 0.002], [0.0122, 0.004], [0.0125, 0.008], [0.0125, 0.046], [0.0121, 0.052], [0.0109, 0.058], [0.0089, 0.064], [0.0062, 0.0692], [0.0031, 0.0726], [0, 0.0738]];
  const bodyL = lathe(prof, { seg: 48, uvRect: R.body, a0: -PI / 2 });
  const body = transform(bodyL, M(T(-0.037, AX, 0), RZ(-PI / 2)));
  // fins: two sides and one on top, swept back
  const finShape = [[0, 0], [0.018, 0], [0.012, 0.004], [-0.004, 0.0165], [-0.009, 0.017], [-0.006, 0.01]];
  const fins = [
    transform(slab(finShape, 0.0009, { uvRect: R.fin }), M(T(-0.034, AX + 0.0118, 0))),
    transform(slab(finShape, 0.0009, { uvRect: R.fin }), M(T(-0.034, AX, 0.0118), RX(PI / 2 + 0.35))),
    transform(slab(finShape, 0.0009, { uvRect: R.fin }), M(T(-0.034, AX, -0.0118), RX(-PI / 2 - 0.35))),
  ];
  // a tin flame at the tail
  const flameShape = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16, a = t * PI * 2; const r = 0.0065 + 0.0035 * Math.sin(a * 3) ** 2; flameShape.push([-Math.abs(Math.cos(a)) * r * 1.9 * (Math.cos(a) < 0 ? 1 : 0.15), Math.sin(a) * 0.0075]); }
  const flame = transform(slab(flameShape, 0.0007, { uvRect: R.flame }), M(T(-0.037, AX, 0)));
  // round porthole frame
  const port = transform(lathe([[0.0058, 0], [0.0062, 0.0006], [0.0058, 0.0011], [0.0046, 0.0011], [0.0044, 0.0004], [0, 0.0002]], { seg: 28 }), M(T(0.006, AX, 0.0122), RX(PI / 2)));
  planar(port, 0, 1, 0.0, 0.012, AX - 0.006, AX + 0.006, R.port);
  const port2 = transform(port, M(S(1, 1, -1)));
  const axle = tube([[-0.024, 0.0, -0.016], [-0.024, 0.0, 0.016]], 0.0009, { seg: 6, uvRect: R.tin });
  const strut = merge([transform(roundedBox(0.008, 0.009, 0.004, 0.001, { n: 2, uvRect: R.tin }), T(0.025, 0.004, 0)), transform(roundedBox(0.006, 0.006, 0.03, 0.001, { n: 2, uvRect: R.tin }), T(-0.024, 0.004, 0))]);
  const bodyAll = merge([body, ...fins, flame, port, port2, axle, strut]);

  sheet.part(R.body, 100, 50, (p) => {
    // u (0..100) round the body starting from underneath; v (0..50) tail to nose
    // seen from +z the side is u = 25, from -z u = 75; the top is u = 50
    p.coat((c) => c.fillRect(0, 0, 100, 50));
    p.plate('blue', '#26457a', (c) => c.fillRect(0, 0, 100, 50));
    p.plate('white', '#f3eee2', (c) => { c.fillRect(0, 30, 100, 20); });
    p.plate('red', '#c4322a', (c) => { c.fillRect(0, 36, 100, 14); c.fillRect(0, 4, 100, 3.5); c.fillRect(0, 26, 100, 2.4); });
    p.dots('yellow', '#f0b928', (c) => { c.beginPath(); c.rect(0, 9, 100, 15); }, 0.6, 0.18);
    p.plate('yellow', '#f0b928', (c) => {
      for (let i = 0; i < 26; i++) { const x = p.rand() * 100, y = 9 + p.rand() * 15; path.star(c, x, y, 0.8 + p.rand() * 1.2); c.fill(); }
      c.fillRect(0, 28.4, 100, 1.3);
    });
    p.key('#121a2a', (c) => {
      c.lineWidth = 0.5; c.beginPath(); c.moveTo(0, 30); c.lineTo(100, 30); c.moveTo(0, 36); c.lineTo(100, 36); c.moveTo(0, 7.5); c.lineTo(100, 7.5); c.stroke();
      for (const u of [25, 75]) letter(c, 'COMET', u, 17, 5.2, { rot: u < 50 ? -PI / 2 : PI / 2, sx: 1.25, weight: 800 });
      for (let i = 0; i < 20; i++) { c.fillRect(i * 5, 1.1, 0.6, 0.9); }
    });
    p.plate('white', '#f3eee2', (c) => { for (const u of [25, 75]) letter(c, 'COMET', u - 0.4, 17, 5.2, { rot: u < 50 ? -PI / 2 : PI / 2, sx: 1.25, weight: 800, stroke: 0.25 }); });
    p.emboss((c) => { c.beginPath(); c.moveTo(0, 30); c.lineTo(100, 30); c.moveTo(0, 36); c.lineTo(100, 36); c.moveTo(0, 7.5); c.lineTo(100, 7.5); c.stroke(); for (let i = 0; i < 20; i++) { path.ellipse(c, i * 5 + 0.3, 1.5, 0.45, 0.45); c.fill(); } }, 0.7);
    p.wear((c) => { c.globalAlpha = 0.8; c.fillRect(0, 49, 100, 1); c.globalAlpha = 0.6; c.fillRect(0, 0, 100, 1.2); c.fillRect(46, 0, 8, 50); });
    p.scuffEdges(0.03, 30, 'tb');
    p.scratches(20, 0.15);
  });
  sheet.part(R.fin, 30, 20, (p) => {
    p.coat((c) => c.fillRect(0, 0, 30, 20));
    p.plate('red', '#c4322a', (c) => c.fillRect(0, 0, 30, 20));
    p.plate('yellow', '#f0b928', (c) => { c.beginPath(); c.moveTo(14, 2); c.lineTo(8, 10); c.lineTo(13, 10); c.lineTo(9, 18); c.lineTo(20, 8); c.lineTo(15, 8); c.lineTo(19, 2); c.closePath(); c.fill(); });
    p.key('#121a2a', (c) => { c.lineWidth = 0.6; c.strokeRect(1, 1, 28, 18); });
    p.emboss((c) => { c.strokeRect(1.4, 1.4, 27.2, 17.2); }, 0.7);
    p.scuffEdges(0.06, 40);
  });
  sheet.part(R.flame, 30, 20, (p) => {
    p.coat((c) => c.fillRect(0, 0, 30, 20));
    p.plate('yellow', '#f4c63a', (c) => c.fillRect(0, 0, 30, 20));
    p.plate('red', '#dd4a22', (c) => { for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(0, 2 + i * 4); c.quadraticCurveTo(10, i * 4 + 4, 20, 10); c.lineTo(0, 4 + i * 4); c.fill(); } });
    p.scuffEdges(0.08, 30);
  });
  sheet.part(R.port, 20, 20, (p) => {
    p.coat((c) => c.fillRect(0, 0, 20, 20));
    p.lacquer('#c99a3c', (c) => c.fillRect(0, 0, 20, 20));
    p.plate('blue', '#9cc3d8', (c) => { path.ellipse(c, 10, 10, 7.4, 7.4); c.fill(); });
    p.plate('white', '#f3eee2', (c) => { path.ellipse(c, 10.5, 9, 4, 4.4); c.fill(); });
    p.plate('red', '#c4322a', (c) => { c.beginPath(); c.arc(10.5, 9, 4.4, PI * 1.05, PI * 1.95); c.fill(); });
    p.key('#121a2a', (c) => { path.ellipse(c, 9.2, 9.4, 0.6, 0.6); c.fill(); path.ellipse(c, 11.8, 9.4, 0.6, 0.6); c.fill(); c.lineWidth = 0.5; c.beginPath(); c.arc(10.5, 10.6, 1.6, 0.2, PI - 0.2); c.stroke(); });
  });
  paintWheel(sheet, R.wheel, '#26457a', '#f3eee2', 8);
  paintKey(sheet, R.key);
  sheet.part(R.tin, 10, 10, (p) => p.scratches(6, 0.6));

  const WR = 0.0082;
  const wheels = [[0.025, 0, true, 0.0042], [-0.024, 0.0172, false, 0.005], [-0.024, -0.0172, false, 0.005]].map(([x, z, front, w]) => ({ at: [x, 0, z], r: WR, front, mesh: wheelMesh(WR, w, R.wheel), flip: z < 0 }));
  const key = { at: [-0.012, AX + 0.004, 0.0122], dir: [0, 0.25, 1], mesh: keyMesh(R.key, 0.85) };
  const m = 0.05;
  return {
    id: 'rocket', name: 'Comet', label: 'the rocket on wheels', number: 5, colour: '#26457a', sheet, body: bodyAll, wheels, key, gait: 'wheels', sparks: true,
    phys: {
      mass: m, inertia: [m * (0.03 ** 2 + 0.03 ** 2) / 12, m * (0.075 ** 2 + 0.03 ** 2) / 12, m * (0.075 ** 2 + 0.03 ** 2) / 12],
      points: [
        ...wheels.map((w) => ({ p: w.at, r: WR, kind: 'wheel', drive: !w.front, steer: w.front, grip: 1.0, roll: 0.016 })),
        { p: [0.037, AX, 0], r: 0.003, kind: 'hull' }, { p: [-0.036, AX, 0], r: 0.007, kind: 'hull' }, { p: [-0.04, AX + 0.028, 0], r: 0.002, kind: 'hull' },
        { p: [-0.04, AX - 0.006, 0.027], r: 0.002, kind: 'hull' }, { p: [-0.04, AX - 0.006, -0.027], r: 0.002, kind: 'hull' }, { p: [0, AX + 0.012, 0], r: 0.002, kind: 'hull' },
        { p: [0, AX, 0.012], r: 0.002, kind: 'hull' }, { p: [0, AX, -0.012], r: 0.002, kind: 'hull' },
      ],
      spheres: [{ p: [0.016, AX, 0], r: 0.015 }, { p: [-0.012, AX, 0], r: 0.017 }, { p: [-0.033, AX + 0.004, 0], r: 0.017 }],
    },
    stats: { force: 0.28, top: 0.68, runSeconds: 5.2 },
    traits: { good: 'Fastest flat out', bad: 'Short spring: wind it often', speed: 4, spring: 1, grip: 2 },
    ground: -WR,
  };
}

// ---------------------------------------------------------------- duck on a trike
function duck() {
  const sheet = createSheet(31);
  const R = { body: [0, 0, 0.5, 0.5], head: [0.5, 0, 0.75, 0.25], cap: [0.75, 0, 1, 0.125], bill: [0.75, 0.125, 0.875, 0.25], frame: [0.875, 0.125, 1, 0.25], wheel: [0.5, 0.25, 0.75, 0.5], small: [0.75, 0.25, 1, 0.5], key: [0, 0.5, 0.125, 0.625], wing: [0.125, 0.5, 0.375, 0.75], foot: [0.375, 0.5, 0.5, 0.625], tin: [0.5, 0.5, 0.625, 0.625] };
  const FR = 0.0118, RR = 0.0082, FX = 0.028, RX0 = -0.022, FY = FR - RR;
  const bodyProf = [[0, 0], [0.006, 0.0008], [0.0115, 0.0045], [0.0145, 0.0105], [0.0152, 0.018], [0.0148, 0.025], [0.0128, 0.032], [0.0092, 0.0375], [0.0045, 0.041], [0, 0.042]];
  const duckBody = planar(transform(lathe(bodyProf, { seg: 40, sz: 0.85 }), M(T(-0.026, 0.028, 0), RZ(-PI / 2 + 0.12))), 0, 1, -0.028, 0.018, 0.012, 0.046, R.body);
  const head = planar(transform(lathe([[0, -0.011], [0.0056, -0.0095], [0.0095, -0.0056], [0.011, 0], [0.0095, 0.0056], [0.0056, 0.0095], [0, 0.011]], { seg: 32 }), T(0.012, 0.052, 0)), 0, 1, 0.001, 0.023, 0.041, 0.063, R.head);
  const billShape = [[0, -0.0035], [0.007, -0.0042], [0.0105, -0.002], [0.0108, 0.0015], [0.007, 0.0035], [0, 0.0032]];
  const bill = transform(slab(billShape, 0.0025, { uvRect: R.bill }), M(T(0.0205, 0.0495, 0), RX(PI / 2), RZ(-0.15)));
  const cap = transform(lathe([[0.0076, 0], [0.0078, 0.0006], [0.0072, 0.0058], [0.0066, 0.0064], [0, 0.0066]], { seg: 28, uvRect: R.cap }), M(T(0.0115, 0.06, 0), RZ(0.22)));
  const brim = transform(lathe([[0.0105, 0], [0.0108, 0.0006], [0, 0.0006]], { seg: 28, uvRect: R.cap }), M(T(0.0118, 0.0598, 0), RZ(0.22)));
  const wingShape = [[0.004, 0.004], [-0.004, 0.0062], [-0.014, 0.0045], [-0.02, 0.0005], [-0.012, -0.004], [0.0, -0.004], [0.014, 0.0015], [0.0185, 0.0035], [0.016, 0.0055]];
  const wings = [-1, 1].map((sz) => transform(slab(sz > 0 ? wingShape : wingShape.slice().reverse(), 0.0008, { uvRect: R.wing }), M(T(0.0, 0.034, sz * 0.0138), RY(sz * -0.18), RZ(-0.28))));
  // trike frame: red tube from the rear axle up to the head stem and down the fork
  const frame = merge([
    tube([[RX0, 0.001, 0], [-0.012, 0.012, 0], [0.004, 0.017, 0], [0.022, 0.026, 0]], 0.0013, { seg: 8, uvRect: R.frame }),
    tube([[0.0215, 0.033, 0], [0.0235, 0.026, 0], [FX, FY + 0.001, 0.0045]], 0.001, { seg: 6, uvRect: R.frame }),
    tube([[0.0235, 0.026, 0], [FX, FY + 0.001, -0.0045]], 0.001, { seg: 6, uvRect: R.frame }),
    tube([[0.0205, 0.034, -0.016], [0.022, 0.035, -0.008], [0.0215, 0.034, 0], [0.022, 0.035, 0.008], [0.0205, 0.034, 0.016]], 0.0009, { seg: 6, uvRect: R.frame }),
    tube([[RX0, 0.0, -0.022], [RX0, 0.0, 0.022]], 0.0010, { seg: 6, uvRect: R.tin }),
    transform(roundedBox(0.016, 0.0022, 0.012, 0.001, { n: 2, uvRect: R.frame }), T(-0.008, 0.0145, 0)),
  ]);
  const bodyAll = merge([duckBody, head, bill, cap, brim, ...wings, frame]);

  sheet.part(R.body, 50, 40, (p) => {
    p.coat((c) => c.fillRect(0, 0, 50, 40));
    p.dots('yellow', '#e9c24a', (c) => { c.beginPath(); c.rect(0, 0, 50, 16); }, 0.55, 0.3);
    p.plate('blue', '#2b4f8c', (c) => { c.beginPath(); c.moveTo(30, 40); c.lineTo(50, 40); c.lineTo(50, 18); c.quadraticCurveTo(44, 28, 32, 30); c.closePath(); c.fill(); });
    p.plate('white', '#f3eee2', (c) => { for (let i = 0; i < 3; i++) c.fillRect(36 + i * 4, 26 - i * 2, 1.2, 10); });
    p.plate('red', '#c4322a', (c) => { path.ellipse(c, 24, 20, 4, 4); c.fill(); });
    p.plate('white', '#f3eee2', (c) => letter(c, '2', 24, 20.2, 5.5));
    p.key('#1b2230', (c) => { c.lineWidth = 0.5; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(8 + i * 3, 25, 4, 1.2, 2.2); c.stroke(); } });
    p.emboss((c) => { c.beginPath(); c.moveTo(30, 40); c.quadraticCurveTo(44, 28, 50, 18); c.stroke(); path.ellipse(c, 24, 20, 4, 4); c.stroke(); }, 0.8);
    p.scuffEdges(0.05, 40, 'lrb');
    p.scratches(14, 0.2);
  });
  sheet.part(R.head, 22, 22, (p) => {
    p.coat((c) => c.fillRect(0, 0, 22, 22));
    p.dots('yellow', '#e9c24a', (c) => { c.beginPath(); c.rect(0, 0, 22, 8); }, 0.5, 0.25);
    p.plate('white', '#ffffff', (c) => { path.ellipse(c, 15.5, 12, 2.6, 3.1); c.fill(); });
    p.key('#121414', (c) => { path.ellipse(c, 16.4, 12.4, 1.5, 1.8); c.fill(); c.lineWidth = 0.4; path.ellipse(c, 15.5, 12, 2.6, 3.1); c.stroke(); c.beginPath(); c.arc(15, 15.6, 2.4, -2.4, -0.7); c.stroke(); });
    p.plate('red', '#e3907a', (c) => { path.ellipse(c, 17, 7.5, 2.2, 1.4); c.fill(); });
  });
  sheet.part(R.cap, 30, 15, (p) => {
    p.coat((c) => c.fillRect(0, 0, 30, 15));
    p.plate('blue', '#2b4f8c', (c) => c.fillRect(0, 0, 30, 15));
    p.plate('red', '#c4322a', (c) => c.fillRect(0, 4, 30, 2.4));
    p.plate('white', '#f3eee2', (c) => { path.ellipse(c, 15, 10, 1.5, 1.5); c.fill(); });
    p.scuffEdges(0.1, 20, 'tb');
  });
  sheet.part(R.bill, 10, 10, (p) => { p.coat((c) => c.fillRect(0, 0, 10, 10)); p.plate('yellow', '#f0a12a', (c) => c.fillRect(0, 0, 10, 10)); p.plate('red', '#d86a2a', (c) => c.fillRect(0, 4.4, 10, 1)); p.scuffEdges(0.1, 16); });
  sheet.part(R.frame, 10, 10, (p) => { p.lacquer('#b3302a', (c) => c.fillRect(0, 0, 10, 10)); p.scratches(10, 0.5); p.scuffEdges(0.1, 10); });
  sheet.part(R.wing, 30, 15, (p) => {
    p.coat((c) => c.fillRect(0, 0, 30, 15));
    p.dots('yellow', '#e9c24a', (c) => { c.beginPath(); c.rect(0, 0, 30, 15); }, 0.5, 0.22);
    p.key('#1b2230', (c) => { c.lineWidth = 0.45; for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(4 + i * 4, 2); c.quadraticCurveTo(2 + i * 4, 8, 6 + i * 4, 13); c.stroke(); } });
    p.emboss((c) => { for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(4 + i * 4, 2); c.quadraticCurveTo(2 + i * 4, 8, 6 + i * 4, 13); c.stroke(); } }, 0.6);
    p.scuffEdges(0.08, 30);
  });
  sheet.part(R.foot, 10, 10, (p) => { p.coat((c) => c.fillRect(0, 0, 10, 10)); p.plate('yellow', '#f0a12a', (c) => c.fillRect(0, 0, 10, 10)); p.scuffEdges(0.2, 30); });
  sheet.part(R.tin, 10, 10, (p) => p.scratches(6, 0.6));
  paintWheel(sheet, R.wheel, '#f0b928', '#c4322a', 10);
  paintWheel(sheet, R.small, '#c4322a', '#f3eee2', 6);
  paintKey(sheet, R.key);

  const wheels = [
    { at: [FX, FY, 0], r: FR, front: true, mesh: wheelMesh(FR, 0.0048, R.wheel), flip: false, pedals: true },
    { at: [RX0, 0, 0.0215], r: RR, front: false, mesh: wheelMesh(RR, 0.004, R.small), flip: false },
    { at: [RX0, 0, -0.0215], r: RR, front: false, mesh: wheelMesh(RR, 0.004, R.small), flip: true },
  ];
  // legs: thigh and shin posed each frame from hip to pedal, and a webbed foot on the pedal
  const footShape = [[0.006, 0], [0.004, 0.0035], [0.001, 0.0022], [-0.002, 0.0022], [-0.003, 0], [-0.002, -0.0022], [0.001, -0.0022], [0.004, -0.0035]];
  const legs = { hip: [-0.002, 0.024, 0.0085], thigh: 0.016, shin: 0.0165, crank: 0.0062, foot: transform(slab(footShape, 0.0008, { uvRect: R.foot }), RX(-PI / 2)), rodRect: R.frame };
  const key = { at: [-0.026, 0.024, 0], dir: [-1, 0.5, 0], mesh: keyMesh(R.key, 0.9) };
  const m = 0.06;
  return {
    id: 'duck', name: 'Dabbler', label: 'the duck on a trike', number: 2, colour: '#e9c24a', sheet, body: bodyAll, wheels, key, legs, gait: 'wheels',
    phys: {
      mass: m, inertia: [m * (0.06 ** 2 + 0.045 ** 2) / 12, m * (0.065 ** 2 + 0.045 ** 2) / 12, m * (0.065 ** 2 + 0.06 ** 2) / 12],
      points: [
        { p: [FX, FY, 0], r: FR, kind: 'wheel', drive: true, steer: true, grip: 1.0, roll: 0.02 },
        { p: [RX0, 0, 0.0215], r: RR, kind: 'wheel', grip: 1.0, roll: 0.02 }, { p: [RX0, 0, -0.0215], r: RR, kind: 'wheel', grip: 1.0, roll: 0.02 },
        { p: [0.012, 0.066, 0], r: 0.004, kind: 'hull' }, { p: [-0.004, 0.032, 0.017], r: 0.005, kind: 'hull' }, { p: [-0.004, 0.032, -0.017], r: 0.005, kind: 'hull' },
        { p: [-0.04, 0.03, 0], r: 0.005, kind: 'hull' }, { p: [0.034, 0.048, 0], r: 0.004, kind: 'hull' }, { p: [0.02, 0.034, 0.018], r: 0.003, kind: 'hull' }, { p: [0.02, 0.034, -0.018], r: 0.003, kind: 'hull' },
      ],
      spheres: [{ p: [0.016, 0.02, 0], r: 0.016 }, { p: [-0.012, 0.024, 0], r: 0.02 }, { p: [0.012, 0.05, 0], r: 0.012 }],
    },
    stats: { force: 0.3, top: 0.6, runSeconds: 10 },
    traits: { good: 'Biggest spring: goes furthest on one wind', bad: 'Not quick', speed: 1, spring: 4, grip: 3 },
    ground: -RR,
  };
}

export function buildToys() {
  const list = [beetle(), bird(), rocket(), duck()];
  for (const t of list) t.print = t.sheet.finish();
  return list;
}
