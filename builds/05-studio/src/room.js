// src/room.js
// The studio, described once. Every part is a simple solid (box, sphere, cylinder, open tube)
// that gives both a mesh to draw and a primitive for the light baker to trace against, so what
// casts light and shadow in the bake is exactly what you see. Units are metres; y is up, the back
// wall (with the desk and the window) is at z = -2.2 and the camera looks toward it.
//
// Each mesh face gets its own chart in one light atlas (texels per metre set by `density`), so
// the bake spends its texels where the eye is. Small fiddly parts (leaves, cables) are lit per
// vertex instead: each vertex owns one atlas texel.

// pattern ids the room shader understands (src/shaders.js, material())
export const MAT = {
  plaster: 0, wall: 1, floor: 2, ceiling: 3, walnut: 4, metal: 5, felt: 6, rug: 7, plastic: 8,
  shade: 9, leaf: 10, pot: 11, oak: 12, screen: 13, fabric: 14, tin: 15, clay: 16, celadon: 17,
  steel: 18, lcd: 19, paper: 20, concrete: 21, frame: 22, print: 23, book: 24, laptop: 25, glow: 26,
};

export const ROOM = { x0: -2.4, x1: 2.4, y0: 0, y1: 2.7, z0: -2.2, z1: 2.6 };
export const WINDOW = { x0: 0.85, x1: 2.1, y0: 0.85, y1: 2.25, z: -2.2 };
export const MONITOR = { c: [-0.35, 1.135, -1.84], w: 0.82, h: 0.35, bend: 1.6 };   // bend: radius of the curve (m)
export const LAPTOP_SCREEN = { c: [0.36, 0.9, -1.62], w: 0.3, h: 0.19, tilt: -0.28, rotY: -0.45 };
export const LAMP = { c: [-1.95, 1.5, -0.45], bulb: 0.05 };
export const LEDS = [
  { a: [-2.32, 1.855, -2.04], b: [-1.4, 1.855, -2.04], n: [0, -1, 0] },     // under the top shelf
  { a: [-0.72, 1.0, -2.06], b: [0.02, 1.0, -2.06], n: [0, 0, -1] },        // behind the monitor
];

// the work on the shelves: one object for each build in the test bed (clicking opens its card)
export const WORKS = [
  { id: '01', title: 'Wind-up derby', href: '../01-wind-up-derby/', text: 'Four tin toys race three laps round a kitchen table. Hold to wind, let go to run, and a photo finish settles it.' },
  { id: '02', title: 'Clay stop-motion film', href: '../02-clay-film/', text: 'A fourteen-second plasticine film, ray marched live in the browser, with its posing script beside it.' },
  { id: '03', title: 'Kintsugi', href: '../03-kintsugi/', text: 'A celadon tea bowl breaks where you tap it, the fall runs backwards and gold flows along every seam.' },
  { id: '04', title: 'The thermostat', href: '../04-thermostat/', text: 'A round wall thermostat with a 1980s LCD face. Turn the ring and a little world of segments lives through the year.' },
  { id: '13', title: 'A tree through the seasons', href: '../13-tree-seasons/', text: 'One tree, grown in code, through a whole year of leaves, blossom, snow and wind.' },
  { id: '15', title: 'The pop-up book', href: '../15-popup-book/', text: 'A paper pop-up book whose pages fold up into scenes as you turn them, with paper sounds and a music box.' },
  { id: '16', title: 'Bunker billionaire', href: '../16-bunker-billionaire/', text: 'A management game about a billionaire and his bunker. Choices are funny, and evil is allowed.' },
];

export function buildRoom() {
  const parts = [];      // { kind, ...geometry, col, mat, density, pick, vertexLit, prim: bool, glow }
  const add = (o) => { parts.push(Object.assign({ density: 70, prim: true, mesh: true }, o)); return o; };
  const box = (c, s, col, mat, o = {}) => add({ kind: 'box', c, s, rot: o.rot || 0, col, mat, ...o });
  const cyl = (c, r, h, col, mat, o = {}) => add({ kind: 'cyl', c, r, h, col, mat, ...o });
  const tube = (c, r, h, col, mat, o = {}) => add({ kind: 'tube', c, r, h, col, mat, ...o });
  const sph = (c, r, col, mat, o = {}) => add({ kind: 'sph', c, r, col, mat, ...o });
  const R = ROOM, W = WINDOW, T = 0.12;    // wall thickness

  // ---- the shell (thick boxes outside the room's inside faces)
  const plaster = [0.66, 0.62, 0.57], back = [0.2, 0.27, 0.29];
  box([0, -T / 2, 0.2], [R.x1 - R.x0 + 2 * T, T, R.z1 - R.z0 + 2 * T], [0.48, 0.33, 0.21], MAT.floor, { density: 64, faces: 'top' });
  box([0, R.y1 + T / 2, 0.2], [R.x1 - R.x0 + 2 * T, T, R.z1 - R.z0 + 2 * T], [0.78, 0.77, 0.75], MAT.ceiling, { density: 22, faces: 'bottom' });
  box([R.x0 - T / 2, R.y1 / 2, 0.2], [T, R.y1, R.z1 - R.z0], plaster, MAT.plaster, { density: 34, faces: '+x' });
  box([R.x1 + T / 2, R.y1 / 2, 0.2], [T, R.y1, R.z1 - R.z0], plaster, MAT.plaster, { density: 34, faces: '-x' });
  box([0, R.y1 / 2, R.z1 + T / 2], [R.x1 - R.x0, R.y1, T], plaster, MAT.plaster, { density: 14, faces: '-z' });
  // back wall in four pieces round the window
  const bz = R.z0 - T / 2;
  box([(R.x0 + W.x0) / 2, R.y1 / 2, bz], [W.x0 - R.x0, R.y1, T], back, MAT.wall, { density: 50, faces: '+z' });
  box([(W.x1 + R.x1) / 2, R.y1 / 2, bz], [R.x1 - W.x1, R.y1, T], back, MAT.wall, { density: 50, faces: '+z' });
  box([(W.x0 + W.x1) / 2, W.y0 / 2, bz], [W.x1 - W.x0, W.y0, T], back, MAT.wall, { density: 50, faces: '+z' });
  box([(W.x0 + W.x1) / 2, (W.y1 + R.y1) / 2, bz], [W.x1 - W.x0, R.y1 - W.y1, T], back, MAT.wall, { density: 50, faces: '+z' });
  // window: reveal, frame, a cross bar, a sill
  const wc = [(W.x0 + W.x1) / 2, (W.y0 + W.y1) / 2], frame = [0.82, 0.81, 0.78];
  box([W.x0 + 0.025, wc[1], R.z0 - 0.06], [0.05, W.y1 - W.y0, 0.07], frame, MAT.frame, { density: 120 });
  box([W.x1 - 0.025, wc[1], R.z0 - 0.06], [0.05, W.y1 - W.y0, 0.07], frame, MAT.frame, { density: 120 });
  box([wc[0], W.y1 - 0.025, R.z0 - 0.06], [W.x1 - W.x0, 0.05, 0.07], frame, MAT.frame, { density: 120 });
  box([wc[0], W.y0 + 0.025, R.z0 - 0.06], [W.x1 - W.x0, 0.05, 0.07], frame, MAT.frame, { density: 120 });
  box([wc[0], wc[1] + 0.18, R.z0 - 0.06], [W.x1 - W.x0, 0.035, 0.05], frame, MAT.frame, { density: 120 });
  box([wc[0], wc[1], R.z0 - 0.06], [0.035, W.y1 - W.y0, 0.05], frame, MAT.frame, { density: 120 });
  box([wc[0], W.y0 - 0.02, R.z0 + 0.06], [W.x1 - W.x0 + 0.14, 0.04, 0.2], frame, MAT.frame, { density: 140 });
  // a heavy curtain gathered at the left of the window
  box([W.x0 - 0.16, 1.3, R.z0 + 0.09], [0.26, 2.5, 0.12], [0.24, 0.2, 0.19], MAT.fabric, { density: 80 });
  // skirting
  box([0, 0.05, R.z0 + 0.008], [R.x1 - R.x0, 0.1, 0.016], [0.16, 0.2, 0.21], MAT.wall, { density: 60, faces: '+z +y' });

  // ---- acoustic panels on the back wall, either side of the desk
  for (const [x, y] of [[-1.62, 1.95], [0.55, 1.62]]) box([x, y, R.z0 + 0.035], [0.5, 0.9, 0.07], [0.09, 0.1, 0.11], MAT.felt, { density: 90 });

  // ---- the desk: walnut top on black steel legs
  const DX = -0.35, DZ = -1.72, DY = 0.74;
  box([DX, DY - 0.02, DZ], [1.75, 0.04, 0.78], [0.33, 0.2, 0.12], MAT.walnut, { density: 190 });
  for (const sx of [-1, 1]) {
    box([DX + sx * 0.8, (DY - 0.04) / 2, DZ], [0.05, DY - 0.04, 0.68], [0.035, 0.035, 0.04], MAT.metal, { density: 90 });
    box([DX + sx * 0.8, 0.015, DZ], [0.07, 0.03, 0.72], [0.035, 0.035, 0.04], MAT.metal, { density: 90 });
  }
  box([DX, DY - 0.09, DZ - 0.3], [1.55, 0.05, 0.03], [0.035, 0.035, 0.04], MAT.metal, { density: 90 });
  // desk mat, keyboard, mouse
  box([DX - 0.02, DY + 0.002, DZ + 0.12], [0.8, 0.004, 0.36], [0.07, 0.07, 0.08], MAT.felt, { density: 220 });
  box([DX - 0.06, DY + 0.014, DZ + 0.12], [0.44, 0.022, 0.14], [0.16, 0.16, 0.17], MAT.plastic, { density: 260, key: true });
  box([DX + 0.27, DY + 0.016, DZ + 0.13], [0.06, 0.03, 0.1], [0.17, 0.17, 0.18], MAT.plastic, { density: 260 });
  // monitor: curved panel on a stand
  const M = MONITOR;
  add({ kind: 'curve', c: M.c, w: M.w, h: M.h, bend: M.bend, depth: 0.03, col: [0.03, 0.03, 0.035], mat: MAT.metal, density: 150, prim: false, screen: 'monitor' });
  box([M.c[0], M.c[1], M.c[2] - 0.045], [M.w * 0.96, M.h, 0.06], [0.03, 0.03, 0.035], MAT.metal, { mesh: false });   // its shadow
  box([M.c[0], M.c[1] - 0.05, M.c[2] - 0.11], [0.12, 0.22, 0.05], [0.05, 0.05, 0.055], MAT.metal, { density: 160 });
  box([M.c[0], DY + 0.16, M.c[2] - 0.12], [0.05, 0.32, 0.04], [0.06, 0.06, 0.065], MAT.steel, { density: 160 });
  box([M.c[0], DY + 0.008, M.c[2] - 0.06], [0.28, 0.016, 0.2], [0.06, 0.06, 0.065], MAT.steel, { density: 200 });
  // laptop, open, to the right
  const LS = LAPTOP_SCREEN;
  box([LS.c[0] + 0.05, DY + 0.01, LS.c[2] + 0.12], [0.32, 0.016, 0.22], [0.5, 0.51, 0.53], MAT.laptop, { density: 240, rot: LS.rotY });
  add({ kind: 'panel', c: LS.c, w: LS.w + 0.02, h: LS.h + 0.02, tilt: LS.tilt, rot: LS.rotY, col: [0.5, 0.51, 0.53], mat: MAT.laptop, density: 240, screen: 'laptop' });
  // a mug and a small notebook
  cyl([DX + 0.5, DY + 0.05, DZ + 0.25], 0.042, 0.1, [0.78, 0.76, 0.72], MAT.plastic, { density: 300 });
  box([DX - 0.62, DY + 0.006, DZ + 0.15], [0.16, 0.012, 0.22], [0.15, 0.24, 0.3], MAT.book, { density: 260, rot: 0.2 });

  // ---- camera on an arm clamped to the desk's left back corner, looking at the chair
  const camBase = [DX - 0.72, DY, DZ - 0.3];
  cyl([camBase[0], DY + 0.03, camBase[2]], 0.025, 0.06, [0.04, 0.04, 0.045], MAT.metal, { density: 220 });
  add({ kind: 'rod', a: [camBase[0], DY + 0.05, camBase[2]], b: [camBase[0] + 0.05, DY + 0.42, camBase[2] + 0.1], r: 0.012, col: [0.05, 0.05, 0.055], mat: MAT.metal });
  add({ kind: 'rod', a: [camBase[0] + 0.05, DY + 0.42, camBase[2] + 0.1], b: [camBase[0] + 0.22, DY + 0.58, camBase[2] + 0.3], r: 0.011, col: [0.05, 0.05, 0.055], mat: MAT.metal });
  box([camBase[0] + 0.24, DY + 0.64, camBase[2] + 0.3], [0.13, 0.085, 0.07], [0.05, 0.05, 0.055], MAT.plastic, { density: 300, rot: -0.5 });
  cyl([camBase[0] + 0.29, DY + 0.64, camBase[2] + 0.37], 0.03, 0.06, [0.03, 0.03, 0.035], MAT.metal, { density: 300, axis: 'z', rot: -0.5 });

  // ---- microphone on a boom arm from the desk's right back corner
  const micBase = [DX + 0.78, DY, DZ - 0.32];
  cyl([micBase[0], DY + 0.04, micBase[2]], 0.02, 0.08, [0.04, 0.04, 0.045], MAT.metal, { density: 220 });
  const elbow = [micBase[0] - 0.02, DY + 0.5, micBase[2] + 0.05], mic = [DX + 0.32, DY + 0.36, DZ + 0.28];
  add({ kind: 'rod', a: [micBase[0], DY + 0.06, micBase[2]], b: elbow, r: 0.011, col: [0.05, 0.05, 0.055], mat: MAT.metal });
  add({ kind: 'rod', a: elbow, b: [mic[0], mic[1] + 0.1, mic[2]], r: 0.011, col: [0.05, 0.05, 0.055], mat: MAT.metal });
  cyl([mic[0], mic[1], mic[2]], 0.028, 0.17, [0.06, 0.06, 0.065], MAT.steel, { density: 320 });
  sph([mic[0], mic[1] + 0.085, mic[2]], 0.03, [0.12, 0.12, 0.13], MAT.steel, { density: 320 });

  // ---- the key light: a softbox on a stand, front right near the camera (out of the way of the
  // window), turned toward the desk (switched off)
  const SB = [1.55, 1.62, 0.45], SR = 0.72;
  cyl([SB[0], 0.8, SB[2]], 0.012, 1.6, [0.04, 0.04, 0.045], MAT.metal, { density: 80 });
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.3;
    add({ kind: 'rod', a: [SB[0], 0.32, SB[2]], b: [SB[0] + Math.cos(a) * 0.36, 0.01, SB[2] + Math.sin(a) * 0.36], r: 0.009, col: [0.04, 0.04, 0.045], mat: MAT.metal });
  }
  box(SB, [0.62, 0.62, 0.3], [0.07, 0.07, 0.075], MAT.fabric, { density: 90, rot: SR });
  box([SB[0] - 0.11 * Math.sin(SR), SB[1], SB[2] - 0.11 * Math.cos(SR)].map((v, i) => (i === 0 ? SB[0] - Math.sin(SR) * 0.155 : i === 2 ? SB[2] - Math.cos(SR) * 0.155 : v)), [0.6, 0.6, 0.01], [0.9, 0.9, 0.88], MAT.paper, { density: 90, rot: SR });

  // ---- the chair, from behind
  const CH = [DX + 0.05, 0, DZ + 0.95];
  cyl([CH[0], 0.27, CH[2]], 0.025, 0.42, [0.06, 0.06, 0.065], MAT.steel, { density: 140 });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    add({ kind: 'rod', a: [CH[0], 0.09, CH[2]], b: [CH[0] + Math.cos(a) * 0.32, 0.06, CH[2] + Math.sin(a) * 0.32], r: 0.018, col: [0.05, 0.05, 0.055], mat: MAT.metal });
    sph([CH[0] + Math.cos(a) * 0.32, 0.03, CH[2] + Math.sin(a) * 0.32], 0.03, [0.04, 0.04, 0.045], MAT.plastic, { density: 200 });
  }
  box([CH[0], 0.5, CH[2]], [0.52, 0.09, 0.5], [0.13, 0.13, 0.14], MAT.fabric, { density: 150, round: 0.03 });
  box([CH[0], 0.92, CH[2] + 0.26], [0.5, 0.66, 0.08], [0.13, 0.13, 0.14], MAT.fabric, { density: 150, round: 0.035, rot: 0, tiltX: -0.12 });
  for (const sx of [-1, 1]) box([CH[0] + sx * 0.28, 0.66, CH[2] + 0.02], [0.05, 0.04, 0.34], [0.05, 0.05, 0.055], MAT.plastic, { density: 160 });

  // ---- rug
  box([CH[0] + 0.1, 0.006, CH[2] - 0.2], [2.3, 0.012, 1.7], [0.52, 0.44, 0.36], MAT.rug, { density: 70, faces: '+y' });

  // ---- shelves on the back wall, left
  const SX0 = -2.32, SX1 = -1.32, SHY = [1.08, 1.47, 1.86], SD = 0.26;
  for (const y of SHY) box([(SX0 + SX1) / 2, y, R.z0 + SD / 2], [SX1 - SX0, 0.035, SD], [0.52, 0.37, 0.23], MAT.oak, { density: 200 });
  // a low cabinet under the shelves
  box([(SX0 + SX1) / 2, 0.32, R.z0 + 0.22], [SX1 - SX0, 0.64, 0.44], [0.62, 0.6, 0.56], MAT.plastic, { density: 90 });
  box([(SX0 + SX1) / 2, 0.645, R.z0 + 0.22], [SX1 - SX0 + 0.02, 0.025, 0.46], [0.52, 0.37, 0.23], MAT.oak, { density: 160 });

  const works = [];
  const shelf = (k) => SHY[k] + 0.0175;
  const z = R.z0 + 0.13;
  // 01 wind-up derby: a red tin car with a key
  works.push(box([-2.12, shelf(0) + 0.035, z], [0.17, 0.05, 0.08], [0.62, 0.07, 0.05], MAT.tin, { density: 420, round: 0.018, pick: '01' }));
  box([-2.12, shelf(0) + 0.068, z], [0.08, 0.035, 0.07], [0.62, 0.07, 0.05], MAT.tin, { density: 420, round: 0.012, pick: '01' });
  for (const [dx, dz] of [[-0.055, -0.042], [0.055, -0.042], [-0.055, 0.042], [0.055, 0.042]]) cyl([-2.12 + dx, shelf(0) + 0.018, z + dz], 0.018, 0.012, [0.05, 0.05, 0.05], MAT.metal, { density: 400, axis: 'z', pick: '01' });
  add({ kind: 'rod', a: [-2.12, shelf(0) + 0.085, z], b: [-2.12, shelf(0) + 0.11, z], r: 0.004, col: [0.6, 0.55, 0.4], mat: MAT.steel, pick: '01' });
  box([-2.12, shelf(0) + 0.115, z], [0.04, 0.012, 0.004], [0.6, 0.55, 0.4], MAT.steel, { density: 400, pick: '01' });
  // 02 clay film: a small plasticine figure
  sph([-1.86, shelf(0) + 0.045, z], 0.045, [0.78, 0.4, 0.13], MAT.clay, { density: 420, pick: '02' });
  sph([-1.86, shelf(0) + 0.115, z], 0.033, [0.78, 0.4, 0.13], MAT.clay, { density: 420, pick: '02' });
  sph([-1.872, shelf(0) + 0.12, z + 0.028], 0.007, [0.04, 0.04, 0.04], MAT.clay, { density: 420, pick: '02', prim: false });
  sph([-1.848, shelf(0) + 0.12, z + 0.028], 0.007, [0.04, 0.04, 0.04], MAT.clay, { density: 420, pick: '02', prim: false });
  // 03 kintsugi: a celadon bowl with gold seams
  add({ kind: 'bowl', c: [-1.58, shelf(0), z], r: 0.07, h: 0.06, col: [0.56, 0.68, 0.58], mat: MAT.celadon, density: 420, pick: '03' });
  // 04 thermostat: a round dial leaning on the wall
  cyl([-2.1, shelf(1) + 0.075, R.z0 + 0.05], 0.07, 0.03, [0.6, 0.61, 0.63], MAT.steel, { density: 420, axis: 'z', pick: '04', tiltX: -0.12 });
  cyl([-2.1, shelf(1) + 0.075, R.z0 + 0.068], 0.048, 0.006, [0.5, 0.56, 0.42], MAT.lcd, { density: 500, axis: 'z', pick: '04', tiltX: -0.12, prim: false });
  // 13 tree: a small autumn tree in a pot
  cyl([-1.82, shelf(1) + 0.035, z], 0.04, 0.07, [0.55, 0.3, 0.2], MAT.pot, { density: 400, pick: '13' });
  add({ kind: 'rod', a: [-1.82, shelf(1) + 0.07, z], b: [-1.815, shelf(1) + 0.17, z], r: 0.008, col: [0.25, 0.17, 0.1], mat: MAT.walnut, pick: '13' });
  sph([-1.82, shelf(1) + 0.2, z], 0.06, [0.75, 0.36, 0.08], MAT.leaf, { density: 400, pick: '13' });
  sph([-1.78, shelf(1) + 0.17, z + 0.02], 0.04, [0.82, 0.5, 0.1], MAT.leaf, { density: 400, pick: '13' });
  // 15 pop-up book: an open book with a paper house standing up
  box([-1.52, shelf(1) + 0.006, z], [0.22, 0.012, 0.15], [0.55, 0.15, 0.12], MAT.book, { density: 420, pick: '15' });
  box([-1.575, shelf(1) + 0.014, z], [0.105, 0.004, 0.14], [0.88, 0.86, 0.8], MAT.paper, { density: 420, pick: '15', rot: 0, tiltZ: 0.06 });
  box([-1.465, shelf(1) + 0.014, z], [0.105, 0.004, 0.14], [0.88, 0.86, 0.8], MAT.paper, { density: 420, pick: '15', tiltZ: -0.06 });
  add({ kind: 'prism', c: [-1.52, shelf(1) + 0.016, z], w: 0.08, h: 0.075, d: 0.05, col: [0.9, 0.88, 0.82], mat: MAT.paper, density: 420, pick: '15' });
  // 16 bunker: a squat concrete block with a round hatch
  box([-2.06, shelf(2) + 0.04, z], [0.18, 0.08, 0.12], [0.5, 0.5, 0.48], MAT.concrete, { density: 400, round: 0.015, pick: '16' });
  cyl([-2.06, shelf(2) + 0.085, z], 0.03, 0.012, [0.3, 0.32, 0.3], MAT.steel, { density: 400, pick: '16' });
  // books and a small plant on the top shelf
  const bookCols = [[0.5, 0.12, 0.1], [0.14, 0.24, 0.36], [0.78, 0.7, 0.52], [0.2, 0.32, 0.22], [0.12, 0.12, 0.13]];
  let bx = -1.78;
  bookCols.forEach((c, i) => { const h = 0.17 + ((i * 37) % 5) * 0.012, w = 0.026 + (i % 2) * 0.008; box([bx, shelf(2) + h / 2, z], [w, h, 0.15], c, MAT.book, { density: 300 }); bx += w + 0.004; });
  box([bx + 0.04, shelf(2) + 0.07, z], [0.025, 0.15, 0.14], [0.6, 0.5, 0.3], MAT.book, { density: 300, tiltZ: -0.38 });
  cyl([-1.47, shelf(2) + 0.04, z], 0.045, 0.08, [0.85, 0.84, 0.8], MAT.plastic, { density: 380 });
  add({ kind: 'plant', c: [-1.47, shelf(2) + 0.08, z], size: 0.16, trail: true, col: [0.14, 0.3, 0.1], mat: MAT.leaf, vertexLit: true, prim: false });
  sph([-1.47, shelf(2) + 0.12, z], 0.08, [0.14, 0.3, 0.1], MAT.leaf, { mesh: false, alpha: 0.5 });
  // things on the cabinet: a record player shape and a speaker
  box([-2.05, 0.7, R.z0 + 0.22], [0.36, 0.09, 0.3], [0.2, 0.14, 0.09], MAT.walnut, { density: 220 });
  cyl([-2.08, 0.75, R.z0 + 0.22], 0.12, 0.008, [0.03, 0.03, 0.03], MAT.plastic, { density: 300 });
  box([-1.55, 0.79, R.z0 + 0.2], [0.17, 0.27, 0.18], [0.12, 0.1, 0.09], MAT.walnut, { density: 220 });
  cyl([-1.55, 0.82, R.z0 + 0.292], 0.05, 0.006, [0.05, 0.05, 0.05], MAT.felt, { density: 300, axis: 'z' });

  // ---- framed prints above the desk (pictures of two builds)
  box([-0.35, 1.86, R.z0 + 0.015], [0.62, 0.42, 0.03], [0.05, 0.05, 0.05], MAT.frame, { density: 200, framed: 'a' });
  box([-0.35, 1.86, R.z0 + 0.0315], [0.54, 0.34, 0.002], [1, 1, 1], MAT.print, { density: 260, faces: '+z', print: 0, prim: false });

  // ---- the floor lamp, left: a linen drum shade on a brass pole
  const L = LAMP;
  cyl([L.c[0], 0.012, L.c[2]], 0.16, 0.024, [0.06, 0.05, 0.04], MAT.metal, { density: 220 });
  cyl([L.c[0], 0.75, L.c[2]], 0.012, 1.5, [0.55, 0.42, 0.22], MAT.steel, { density: 140 });
  tube([L.c[0], L.c[1], L.c[2]], 0.2, 0.3, [0.86, 0.79, 0.66], MAT.shade, { density: 160, glow: 1 });

  // ---- the tall plant by the window, in a terracotta pot
  const P = [1.92, 0, -1.62];
  cyl([P[0], 0.2, P[2]], 0.17, 0.4, [0.55, 0.3, 0.2], MAT.pot, { density: 160 });
  add({ kind: 'plant', c: [P[0], 0.36, P[2]], size: 1.25, col: [0.12, 0.26, 0.09], mat: MAT.leaf, vertexLit: true, prim: false });
  sph([P[0], 1.05, P[2]], 0.42, [0.12, 0.26, 0.09], MAT.leaf, { mesh: false, alpha: 0.45 });
  sph([P[0] - 0.1, 1.5, P[2] + 0.05], 0.3, [0.12, 0.26, 0.09], MAT.leaf, { mesh: false, alpha: 0.4 });

  // ---- a cable from the desk to the floor, and a power strip
  add({ kind: 'rod', a: [DX + 0.6, DY - 0.05, DZ - 0.36], b: [DX + 0.65, 0.02, DZ - 0.3], r: 0.006, col: [0.03, 0.03, 0.03], mat: MAT.plastic, prim: false, vertexLit: true });
  box([DX + 0.5, 0.02, DZ - 0.22], [0.3, 0.035, 0.05], [0.75, 0.75, 0.72], MAT.plastic, { density: 200 });

  return { parts, works };
}
