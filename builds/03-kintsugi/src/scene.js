// src/scene.js
// The still things around the bowl, as meshes in the bowl's vertex layout (13 floats):
// the walnut board, the grey paper sweep behind, and the low bench at the back that holds the
// last three bowls. All sizes in metres; the board's top is y = 0.
import { STRIDE } from '../engine/bowl.js';

export const BOARD = { x: 0.30, z: 0.26, thick: 0.028 };          // half width, half depth, thickness
export const FLOOR_Y = -BOARD.thick;
export const BENCH = { z: -0.56, depth: 0.15, top: 0.052, x: 0.56, thick: 0.024 };
export const SHELF_X = [-0.2, 0.0, 0.2];                             // where the three kept bowls stand

function pusher() {
  const v = [], idx = [];
  const vert = (p, n) => { v.push(p[0], p[1], p[2], n[0], n[1], n[2], 0, 0, 0, 0, 2, 0, 0); return v.length / STRIDE - 1; };
  const quad = (a, b, c, d, n) => { const i = [a, b, c, d].map((p) => vert(p, n)); idx.push(i[0], i[1], i[2], i[0], i[2], i[3]); };
  return { v, idx, vert, quad };
}

// a box with slightly softened look (normals per face); x0..x1, y0..y1, z0..z1
function box(m, x0, x1, y0, y1, z0, z1, skipBottom = true) {
  m.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]);
  m.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  m.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
  m.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
  m.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
  if (!skipBottom) m.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
}

export function boardMesh() {
  const m = pusher();
  // a small bevel on the top edges catches a line of light, as a real board does
  const b = 0.0025, { x, z, thick } = BOARD;
  box(m, -x + b, x - b, -thick, 0, -z + b, z - b);
  const s = Math.SQRT1_2;
  m.quad([-x + b, 0, z - b], [-x, -b, z], [x, -b, z], [x - b, 0, z - b], [0, s, s]);
  m.quad([x - b, 0, -z + b], [x, -b, -z], [-x, -b, -z], [-x + b, 0, -z + b], [0, s, -s]);
  m.quad([x - b, 0, z - b], [x, -b, z], [x, -b, -z], [x - b, 0, -z + b], [s, s, 0]);
  m.quad([-x + b, 0, -z + b], [-x, -b, -z], [-x, -b, z], [-x + b, 0, z - b], [-s, s, 0]);
  box(m, -x, x, -thick, -b, -z, z);
  return m;
}

export function sweepMesh() {
  // grey paper: a floor that curves up into a wall, no corner for the eye to find
  const m = pusher();
  const X = 2.2, zFront = 1.2, zBend = -0.62, R = 0.4, top = 1.6;
  const prof = [[FLOOR_Y, zFront, 0, 1], [FLOOR_Y, zBend, 0, 1]];   // y, z, normal z, normal y
  for (let k = 1; k <= 12; k++) {
    const a = (k / 12) * Math.PI / 2;
    prof.push([FLOOR_Y + R - R * Math.cos(a), zBend - R * Math.sin(a), Math.sin(a), Math.cos(a)]);
  }
  prof.push([top, zBend - R, 1, 0]);
  for (let k = 0; k < prof.length - 1; k++) {
    const [y0, z0] = prof[k], [y1, z1] = prof[k + 1];
    const n0 = [0, prof[k][3], prof[k][2]], n1 = [0, prof[k + 1][3], prof[k + 1][2]];
    const a = m.vert([-X, y0, z0], n0), b = m.vert([X, y0, z0], n0), c = m.vert([X, y1, z1], n1), d = m.vert([-X, y1, z1], n1);
    m.idx.push(a, d, c, a, c, b);
  }
  return m;
}

export function benchMesh() {
  const m = pusher();
  const { z, depth, top, x, thick } = BENCH;
  box(m, -x, x, top - thick, top, z - depth / 2, z + depth / 2);
  for (const lx of [-x + 0.03, x - 0.05]) box(m, lx, lx + 0.02, FLOOR_Y, top - thick, z - depth / 2 + 0.02, z + depth / 2 - 0.02);
  return m;
}
