// src/model.js
// The automaton: a plywood box open at the front, a brass crankshaft with four cams and a pin
// wheel, followers that rise through the stage, and a sea scene on top (boat, whale and spout,
// gulls, lighthouse, sliding waves). Units are centimetres; y is up, the bench top is y = 0, the
// open front faces +z. Every motion on top is computed from the crank angle by engine/cams.js.
import { mesh, roundedBox, cylinder, lathe, extrude, shapedSphere, tube, merge, transform, translate } from '../engine/meshkit.js';
import { camOutline, liftTable, followFlat, pinWheel, ratchet, bellCrank } from '../engine/cams.js';

// ---- matrices (column-major)
export const M = {
  id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  t: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
  rx: (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
  ry: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
  rz: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
  mul: (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; },
};
const chain = (...ms) => ms.reduce((a, b) => M.mul(a, b));

// ---- materials (the shader switches on these)
export const MAT = { BENCH: 0, PLY: 1, LIME: 2, BRASS: 3, PAINT: 4, STRING: 5, WALL: 6, STEEL: 7, GLASS: 8, PENCIL: 9, LENS: 10, GLUE: 11 };

// ---- the layout
export const SHAFT_Y = 6.0;               // height of the crankshaft above the bench
const BOX = { x0: -16, x1: 16, z0: -9, z1: 9, top: 15.0, t: 0.9 };
const STAGE = BOX.top + 0.9;              // top of the stage board
export const CAMS = {
  // rod: length of the follower's dowel above its foot, so its top meets the figure it drives
  boat: { x: -10.5, kind: 'eccentric', o: { R: 2.2, e: 0.8 }, phase: 0.0, rod: 9.75 },
  whale: { x: -4.0, kind: 'snail', o: { r0: 1.6, r1: 3.6 }, phase: 0.0, rod: 9.4, roller: 0.35, mirror: true },   // a roller, so it drops off the step; mirrored so the shaft's turn climbs the spiral
  spout: { x: -2.6, kind: 'lobe', o: { r0: 1.5, h: 1.1, w: 0.7, at: 0.45 }, phase: 0.0, rod: 9.2 },
  gulls: { x: 3.0, kind: 'heart', o: { r0: 1.6, r1: 3.0 }, phase: 1.3, rod: 11.3 },
  waves: { x: 6.5, kind: 'eccentric', o: { R: 1.8, e: 0.6 }, phase: 2.1, rod: 4.2 },
};
const CAM_T = 1.0;                         // cam thickness (along the shaft)
const PIN = { x: 9.2, R: 3.6, pinR: 3.2, pins: 12, staves: 6 };
export const LANTERN = { x: PIN.x + 0.4 + 0.6 + PIN.pinR * 6 / 12, z: 0, r: PIN.pinR * 6 / 12 };
const CRANK = { x: 17.4, arm: 3.6 };
const LIGHTHOUSE = { x: LANTERN.x, z: 0 };

for (const k in CAMS) { const c = CAMS[k]; c.outline = camOutline(c.kind, c.o); if (c.mirror) c.outline = c.outline.map(([x, y]) => [-x, y]); c.lift = liftTable(c.outline, 1440, [0, 1], c.roller || 0); }
const gear = pinWheel({ pins: PIN.pins, staves: PIN.staves });

// a cam's own frame: its outline lies in local xy and is extruded along local z; local z is the
// shaft (world +x), local y is world up, local x is world -z.
const camFrame = (x, theta) => chain(M.t(x, SHAFT_Y, 0), M.ry(Math.PI / 2), M.rz(theta));

// ---- parts
// part: { id, name, info, mesh, mat, color, ply (axis 0/1/2 of the ply layers or -1), pencil,
//         explode [x,y,z], moving (bool), pose(state) -> matrix, wall (fades) }
export function buildModel() {
  const parts = [];
  const add = (p) => { p.id = parts.length; parts.push(Object.assign({ mat: MAT.LIME, color: [0.8, 0.72, 0.58], ply: -1, explode: [0, 0, 0], moving: false, pose: null, base: M.id(), pencil: 0, info: '' }, p)); return parts[parts.length - 1]; };

  // -- bench and the room behind it
  add({ name: 'Bench', mesh: translate(roundedBox(150, 5, 130, 0.6, 2), [0, -2.5, 23]), mat: MAT.BENCH, color: [0.62, 0.45, 0.3] });
  add({ name: 'Wall', mesh: translate(roundedBox(220, 120, 2, 0.2, 1), [0, 50, -42]), mat: MAT.WALL, color: [0.74, 0.71, 0.66] });
  add({ name: 'Wall', mesh: translate(roundedBox(2, 120, 200, 0.2, 1), [-110, 50, 58]), mat: MAT.WALL, color: [0.72, 0.69, 0.64] });   // the corner of the room, for views from the side

  // -- the box
  const T = BOX.t, W = BOX.x1 - BOX.x0, D = BOX.z1 - BOX.z0;
  add({ name: 'Base board', info: 'Birch plywood, 9 mm. Everything stands on it.', mesh: translate(roundedBox(W, T, D, 0.12), [0, T / 2, 0]), mat: MAT.PLY, ply: 1, explode: [0, -3, 0], pencil: 1 });
  add({ name: 'Back panel', info: 'Birch plywood, glued and pinned into the sides.', mesh: translate(roundedBox(W - 2 * T, BOX.top - T, T, 0.1), [0, T + (BOX.top - T) / 2, BOX.z0 + T / 2]), mat: MAT.PLY, ply: 2, explode: [0, 0, -9], wall: true });
  const side = (s) => add({ name: s < 0 ? 'Left side' : 'Right side', info: 'Birch plywood. The crankshaft runs through a brass bush in it.',
    mesh: translate(roundedBox(T, BOX.top - T, D, 0.1), [s * (W / 2 - T / 2), T + (BOX.top - T) / 2, 0]), mat: MAT.PLY, ply: 0, explode: [s * 9, 0, 0], wall: true, pencil: s > 0 ? 2 : 0 });
  side(-1); side(1);
  // glue: thin uneven beads along the inside joints of the box
  {
    const T2 = T, x0 = BOX.x0 + T2, x1 = BOX.x1 - T2, zb = BOX.z0 + T2, y0 = T2, y1 = BOX.top;
    const bead = (a, b, seed) => {
      const path = []; for (let i = 0; i <= 24; i++) { const u = i / 24; path.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]); }
      // a little wander, as a finger leaves it
      for (const q of path) { q[0] += 0.03 * Math.sin(q[1] * 2.1 + seed); q[2] += 0.03 * Math.sin(q[0] * 1.7 + seed * 2); }
      const m = tube(path, 0.09 + 0.02 * (seed % 2), 6);
      return m;
    };
    const beads = [
      bead([x0, y0, zb], [x1, y0, zb], 1), bead([x0, y0, zb], [x0, y0, BOX.z1], 2), bead([x1, y0, zb], [x1, y0, BOX.z1], 3),
      bead([x0, y0, zb], [x0, y1, zb], 4), bead([x1, y0, zb], [x1, y1, zb], 5), bead([x0, y1, zb], [x1, y1, zb], 6),
    ];
    add({ name: 'Glue', info: 'PVA glue squeezed out of the joints and left to dry.', mesh: merge(...beads), mat: MAT.GLUE, explode: [0, -3, 0] });
  }
  add({ name: 'Stage', info: 'The top board. Followers pass through brass-lined holes in it.', mesh: translate(roundedBox(W + 1, T, D + 1, 0.14), [0, BOX.top + T / 2, 0]), mat: MAT.PLY, ply: 1, explode: [0, 7, 0] });
  add({ name: 'Front rail', info: 'Stiffens the open front.', mesh: translate(roundedBox(W - 2 * T, 1.2, T, 0.1), [0, BOX.top - 0.6, BOX.z1 - T / 2]), mat: MAT.PLY, ply: 2, explode: [0, 4, 6] });
  add({ name: 'Guide rail', info: 'Holds the followers upright so they only move up and down.', mesh: translate(roundedBox(W - 2 * T, 0.9, 2.6, 0.1), [0, 11.6, 0]), mat: MAT.PLY, ply: 1, explode: [0, 4.5, 0] });

  // -- crankshaft and bushes
  const shaftMesh = transform(cylinder(0.3, BOX.x0 - 0.4, CRANK.x + 0.6, 20), M.rz(-Math.PI / 2));
  add({ name: 'Crankshaft', info: 'A 6 mm brass rod. Every cam and the pin wheel turn with it.', mesh: shaftMesh, mat: MAT.BRASS, moving: true, explode: [0, 0, 6],
    pose: (s) => chain(M.t(0, SHAFT_Y, 0), M.rx(s.theta)) });
  for (const sx of [-1, 1]) {
    add({ name: 'Brass bush', info: 'The shaft turns in it, with a drop of oil.', mesh: transform(cylinder(0.55, -0.6, 0.6, 20, 0.08), chain(M.t(sx * (W / 2 - T / 2), SHAFT_Y, 0), M.rz(Math.PI / 2))), mat: MAT.BRASS, explode: [sx * 9, 0, 0] });
  }
  // -- crank: arm and turned handle, outside the right side
  const armOutline = [];
  for (let i = 0; i <= 16; i++) { const a = -Math.PI / 2 + (i / 16) * Math.PI; armOutline.push([Math.cos(a) * 0.9, Math.sin(a) * 0.9]); }
  for (let i = 0; i <= 16; i++) { const a = Math.PI / 2 + (i / 16) * Math.PI; armOutline.push([Math.cos(a) * 0.7 - CRANK.arm, Math.sin(a) * 0.7]); }
  // arm outline is in xy with the handle at local -x; it turns about the shaft
  const armMesh = transform(extrude(armOutline.map(([x, y]) => [x, y]), 0.9, { bev: 0.15 }), chain(M.ry(Math.PI / 2)));
  const handleMesh = transform(lathe([[0, 0], [0.45, 0], [0.62, 0.3], [0.7, 1.0], [0.6, 1.7], [0.45, 2.1], [0.5, 2.4], [0.3, 2.65], [0, 2.7]], 24), M.rz(-Math.PI / 2));
  add({ name: 'Crank', info: 'Turn it by hand. Drag it round, at any speed, either way.', mesh: merge(armMesh, transform(handleMesh, M.t(0.45, 0, CRANK.arm))), mat: MAT.LIME, color: [0.78, 0.6, 0.4], moving: true, explode: [6, 0, 0], crank: true,
    pose: (s) => chain(M.t(CRANK.x, SHAFT_Y, 0), M.rx(s.theta)) });

  // -- cams and followers
  const LABEL = {
    boat: ['Eccentric cam', 'An off-centre disc. Its follower rises and falls smoothly once a turn and rocks the boat.'],
    whale: ['Snail cam', 'Lifts its follower slowly for a whole turn, then lets it drop off the step: the whale surfaces, then dives.'],
    spout: ['Lobe cam', 'One bump a turn, timed to the top of the snail: it pushes the spout up out of the whale.'],
    gulls: ['Heart cam', 'Rises and falls at a steady speed. Its follower pulls the strings that work the gulls’ wings.'],
    waves: ['Wave cam', 'An eccentric under a bell crank, which turns its lift into a push sideways, so the waves slide.'],
  };
  let k = 0;
  for (const key in CAMS) {
    const c = CAMS[key];
    add({ name: LABEL[key][0], info: LABEL[key][1], mesh: extrude(c.outline, CAM_T, { bev: 0.12 }), mat: MAT.PLY, ply: 2, pencil: 3, camKind: key,
      moving: true, explode: [0, -1.5, 7 + k * 1.2], pose: (s) => camFrame(c.x, s.theta + c.phase) });
    // the follower: a flat foot, a dowel rod; its top carries the figure
    // a roller in a brass fork for the snail (it must drop off the step), a flat foot for the rest
    const foot = c.roller ? merge(transform(cylinder(c.roller, -0.45, 0.45, 20, 0.04), M.rz(-Math.PI / 2)),
      translate(roundedBox(1.2, 0.25, 0.5, 0.06), [0, c.roller + 0.1, 0])) : cylinder(0.95, 0, 0.32, 24, 0.06);
    const rod = cylinder(key === 'spout' ? 0.16 : 0.3, 0.3, c.rod, 16, 0.04);
    const extra = key === 'gulls' ? [transform(cylinder(0.08, -2.6, 2.6, 8), chain(M.t(0, c.rod - 0.2, 0), M.rx(Math.PI / 2)))] : [];
    add({ name: key === 'spout' ? 'Spout pusher' : 'Follower', info: c.roller ? 'A limewood dowel on a small roller. The roller drops off the snail’s step, so the whale dives.' : 'A limewood dowel on a flat foot. It rests on its cam and rises and falls with it.',
      mesh: merge(foot, rod, ...extra), mat: key === 'spout' ? MAT.BRASS : MAT.LIME, color: [0.86, 0.78, 0.62], moving: true, explode: [0, 2.5, 7 + k * 1.2], followerOf: key,
      pose: (s) => M.t(c.x, SHAFT_Y + c.lift(s.theta + c.phase), key === 'spout' ? 0.0 : 0) });
    k++;
  }
  // -- pin wheel, lantern pinion, ratchet, vertical shaft
  const pinWheelMesh = transform(cylinder(PIN.R, -0.4, 0.4, 48, 0.1), M.rz(-Math.PI / 2));
  const pinsMesh = merge(
    ...Array.from({ length: PIN.pins }, (_, i) => { const a = (i / PIN.pins) * Math.PI * 2; return transform(cylinder(0.13, 0.4, 1.6, 10, 0.03), chain(M.t(0, Math.cos(a) * PIN.pinR, Math.sin(a) * PIN.pinR), M.rz(-Math.PI / 2))); }),
  );
  add({ name: 'Pin wheel', info: 'Twelve brass pins drive a lantern pinion of six staves: the lamp turns twice for each turn of the crank.', mesh: pinWheelMesh, mat: MAT.PLY, ply: 0, pencil: 4, moving: true, explode: [0, -2, 9],
    pose: (s) => chain(M.t(PIN.x, SHAFT_Y, 0), M.rx(s.theta)) });
  add({ name: 'Pins', info: 'Brass pins pressed into the wheel. Each one pushes a stave of the lantern pinion.', mesh: pinsMesh, mat: MAT.BRASS, moving: true, explode: [0, -2, 9],
    pose: (s) => chain(M.t(PIN.x, SHAFT_Y, 0), M.rx(s.theta)) });
  const L = LANTERN;
  const lanternMesh = merge(cylinder(L.r + 0.35, 8.25, 8.55, 32, 0.06), cylinder(L.r + 0.35, 10.05, 10.35, 32, 0.06));
  const stavesMesh = merge(
    ...Array.from({ length: PIN.staves }, (_, i) => { const a = (i / PIN.staves) * Math.PI * 2 + Math.PI / PIN.staves; return translate(cylinder(0.12, 8.5, 10.1, 10), [Math.cos(a) * L.r, 0, Math.sin(a) * L.r]); }),
  );
  add({ name: 'Lantern pinion', info: 'Six brass staves between two discs, like a tiny cage. The pins on the wheel push it round.', mesh: lanternMesh, mat: MAT.PLY, ply: 1, moving: true, explode: [5, 0, 8],
    pose: (s) => chain(M.t(L.x, 0, L.z), M.ry(s.pinion)) });
  add({ name: 'Staves', info: 'The six brass staves of the lantern pinion.', mesh: stavesMesh, mat: MAT.BRASS, moving: true, explode: [5, 0, 8],
    pose: (s) => chain(M.t(L.x, 0, L.z), M.ry(s.pinion)) });
  // lower vertical shaft (turns with the pinion) and the ratchet wheel on it
  const teeth = 16, ratchetOutline = [];
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2, a1 = ((i + 0.85) / teeth) * Math.PI * 2;
    ratchetOutline.push([Math.cos(a0) * 0.95, Math.sin(a0) * 0.95], [Math.cos(a1) * 1.3, Math.sin(a1) * 1.3]);
  }
  add({ name: 'Ratchet', info: 'Lets the lamp run only one way. Turn the crank backwards and the pawl clicks over the teeth while the lamp waits.', mesh: merge(transform(extrude(ratchetOutline, 0.4, { bev: 0.04 }), chain(M.t(0, 12.2, 0), M.rx(Math.PI / 2))), cylinder(0.22, 8.0, 12.4, 12)),
    mat: MAT.BRASS, moving: true, explode: [5, 1.5, 8], pose: (s) => chain(M.t(L.x, 0, L.z), M.ry(s.pinion)) });
  // upper shaft with the pawl (turns with the lamp)
  const pawlMesh = transform(extrude([[0, -0.12], [1.25, -0.05], [1.4, 0.25], [1.15, 0.1], [0, 0.14]], 0.3, { bev: 0.03 }), chain(M.t(0, 12.6, 0), M.rx(Math.PI / 2)));
  add({ name: 'Pawl', info: 'A small brass catch on a spring. It drops into each tooth of the ratchet.', mesh: merge(cylinder(0.22, 12.4, STAGE + 7.4, 12), cylinder(0.6, 12.4, 12.8, 20, 0.05), pawlMesh), mat: MAT.BRASS, moving: true, explode: [5, 3, 8],
    pose: (s) => chain(M.t(L.x, 0, L.z), M.ry(s.lamp)), pawl: true });

  // -- the bell crank and the wave push rod (under the stage)
  add({ name: 'Bell crank', info: 'A right-angled lever. The wave cam lifts one arm; the other pushes the waves sideways.', mesh: merge(
      transform(extrude([[-0.3, -0.3], [2.6, -0.3], [2.6, 0.3], [0.3, 0.3], [0.3, 2.6], [-0.3, 2.6]], 0.5, { bev: 0.06 }), M.id()),
      transform(cylinder(0.2, -0.4, 0.4, 10), M.rx(Math.PI / 2))),
    mat: MAT.LIME, color: [0.85, 0.74, 0.56], moving: true, explode: [0, 3, 7], pose: (s) => chain(M.t(CAMS.waves.x - 2.4, 12.0, -1.6), M.rz(s.bell)) });
  add({ name: 'Push rod', info: 'Carries the bell crank’s push to the three rows of waves.', mesh: transform(cylinder(0.18, -12, 4, 12), M.rz(-Math.PI / 2)), mat: MAT.BRASS, moving: true, explode: [0, 3, 6],
    pose: (s) => M.t(CAMS.waves.x - 2.4 + s.waveX, 14.5, -1.6) });

  // -- the scene on top: waves (three rows of turned and painted profiles)
  const crest = (x, h, phase) => h + 0.55 * Math.sin(x * 0.75 + phase) + 0.18 * Math.sin(x * 1.9 + phase * 2);
  const waveRow = (z, h, phase, color, nm) => {
    const pts = [], x0 = -15.6, x1 = 7.5, n = 90;
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * (i / n); pts.push([x, crest(x, h, phase)]); }
    pts.push([x1, 0], [x0, 0]);
    const row = add({ name: nm, info: 'Limewood, painted with milk paint. Each row slides sideways, the middle one against the others.', mesh: transform(extrude(pts, 0.7, { bev: 0.12 }), M.t(0, STAGE, z)), mat: MAT.PAINT, color,
      moving: true, explode: [0, 10, z * 0.6], pose: null, wave: true });
    // white foam laid on along each crest with a loaded brush: a thin strip, a little proud of the wood
    const foam = [];
    for (let i = 1; i < n; i++) {
      const xa = x0 + (x1 - x0) * ((i - 1) / n), xb = x0 + (x1 - x0) * (i / n), xc = x0 + (x1 - x0) * ((i + 1) / n);
      if (!(crest(xb, h, phase) >= crest(xa, h, phase) && crest(xb, h, phase) >= crest(xc, h, phase))) continue;
      const top = [], bot = [], span = 1.1 + 0.3 * Math.sin(i * 1.7);
      for (let k = 0; k <= 12; k++) {
        const x = xb - span + (2 * span * k) / 12; if (x < x0 + 0.1 || x > x1 - 0.1) continue;
        const y = crest(x, h, phase), w = 0.2 * Math.sin(Math.PI * k / 12) + 0.03;
        top.push([x, y + 0.015]); bot.unshift([x, y - w]);
      }
      if (top.length > 3) foam.push(transform(extrude([...top, ...bot], 0.76, { bev: 0.05 }), M.t(0, STAGE, z)));
    }
    const fm = add({ name: 'Foam', info: 'White milk paint, dabbed on the crests.', mesh: merge(...foam), mat: MAT.PAINT, color: [0.9, 0.9, 0.86], moving: true, explode: [0, 10, z * 0.6], pose: null, wave: true });
    row.foam = fm;
    return row;
  };
  const w1 = waveRow(-4.6, 3.0, 0.0, [0.07, 0.18, 0.3], 'Waves');
  const w2 = waveRow(-1.6, 2.4, 1.7, [0.1, 0.25, 0.36], 'Waves');
  const w3 = waveRow(1.7, 1.8, 3.1, [0.16, 0.34, 0.42], 'Waves');
  w1.pose = (s) => M.t(s.waveX, 0, 0); w2.pose = (s) => M.t(-s.waveX * 0.8, 0, 0); w3.pose = (s) => M.t(s.waveX * 0.6, 0, 0);
  for (const w of [w1, w2, w3]) w.foam.pose = w.pose;

  // boat: hull (lofted), mast, sail; pivots on a post at its stern
  const hull = shapedSphere(([x, y, z]) => {
    const along = x;                           // -1 stern .. 1 bow
    const w = 0.9 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, along) , 2.2))) * (along < 0 ? 1 - 0.15 * along * along : 1);
    const yy = y > 0 ? y * 0.08 + 0.55 : y * 0.9;
    return [x * 2.6, yy + Math.pow(Math.abs(along), 2) * 0.35, z * w];
  }, 32, 16);
  const mast = cylinder(0.08, 0.5, 4.4, 10);
  const sailPts = [[0.15, 0.9], [0.15, 4.2], [2.2, 1.0]];
  const sail = transform(extrude(sailPts, 0.06, { bev: 0.02 }), M.id());
  const BOAT_PIVOT = [-13.4, STAGE + 2.4, 0];
  const boatPose = (s) => chain(M.t(BOAT_PIVOT[0], BOAT_PIVOT[1], BOAT_PIVOT[2]), M.rz(s.boatTilt), M.t(2.9, 0.35, 0));
  add({ name: 'Boat', info: 'Rocked by the eccentric cam. Its stern sits on a pivot post; the follower lifts its bow.', mesh: hull, mat: MAT.PAINT, color: [0.66, 0.2, 0.16], moving: true, explode: [0, 13, 0], pose: boatPose });
  add({ name: 'Mast', info: 'A cocktail-stick mast.', mesh: merge(mast, translate(cylinder(0.05, 0, 2.3, 8), [0, 0, 0])), mat: MAT.LIME, color: [0.8, 0.7, 0.52], moving: true, explode: [0, 13, 0], pose: boatPose });
  add({ name: 'Sail', info: 'Cotton, painted cream.', mesh: sail, mat: MAT.PAINT, color: [0.9, 0.86, 0.76], moving: true, explode: [0, 13, 0], pose: boatPose });
  add({ name: 'Pivot post', info: 'The boat rocks on a brass pin through this post.', mesh: translate(cylinder(0.32, 0, 2.6, 12, 0.05), [BOAT_PIVOT[0], STAGE, 0]), mat: MAT.LIME, color: [0.82, 0.72, 0.55], explode: [0, 9, 0] });

  // whale: a shaped body with flukes, painted slate blue-grey with a pale belly
  const whale = shapedSphere(([x, y, z]) => {
    const u = (x + 1) / 2;                                           // 0 tail .. 1 head
    const girth = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.8);
    const yy = y * 1.0 * girth - (1 - u) * (1 - u) * 0.25;
    return [x * 3.1, yy + 0.1, z * 1.05 * girth];
  }, 36, 18);
  const fluke = transform(extrude([[0, 0], [-0.8, 0.9], [-1.5, 1.15], [-1.25, 0.2], [-1.25, -0.2], [-1.5, -1.15], [-0.8, -0.9]], 0.18, { bev: 0.05 }), chain(M.t(-3.0, -0.2, 0), M.rx(Math.PI / 2), M.rz(0.25)));
  const whaleMesh = merge(whale, fluke);
  const whalePose = (s) => chain(M.t(CAMS.whale.x, s.whaleY, 0), M.rz(s.whaleTilt));
  add({ name: 'Whale', info: 'Carved limewood on the snail cam’s follower. It rises slowly and dives when the follower drops off the step.', mesh: whaleMesh, mat: MAT.PAINT, color: [0.17, 0.21, 0.27], moving: true, explode: [0, 13, 0], pose: whalePose, belly: true });
  // spout: brass wires fanning out, with painted white drops at the tips
  const spoutParts = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 1.6, path = [];
    for (let j = 0; j <= 10; j++) { const u = j / 10; path.push([Math.sin(a) * u * 1.4, u * 2.2 - u * u * Math.abs(Math.sin(a)) * 0.9, Math.cos(a * 1.7) * u * 0.25]); }
    spoutParts.push(tube(path, 0.03, 5));
    const tip = path[path.length - 1];
    spoutParts.push(translate(shapedSphere((p) => p.map((v) => v * 0.13), 8, 6), tip));
  }
  add({ name: 'Spout', info: 'Brass wire with white drops. The lobe cam pushes it out of the blowhole near the top of each rise.', mesh: merge(...spoutParts), mat: MAT.PAINT, color: [0.95, 0.95, 0.92], moving: true, explode: [0, 16, 0],
    pose: (s) => chain(M.t(CAMS.whale.x, s.whaleY, 0), M.rz(s.whaleTilt), M.t(1.4, 0.4 + s.spout * 1.0 - 1.0, 0)), spout: true });

  // gulls on wires; their wings are pulled by strings from the heart cam's follower
  const gullBody = shapedSphere(([x, y, z]) => { const u = (x + 1) / 2; const g = Math.sin(Math.PI * Math.pow(u, 0.7)); return [x * 1.2, y * 0.42 * g, z * 0.42 * g]; }, 20, 10);
  const head = translate(shapedSphere((p) => p.map((v) => v * 0.32), 12, 8), [1.05, 0.22, 0]);
  const beak = transform(lathe([[0.1, 0], [0.05, 0.35], [0, 0.42]], 8), chain(M.t(1.3, 0.2, 0), M.rz(-Math.PI / 2)));
  const wingPts = [[0, -0.5], [0.4, -0.45], [2.2, -0.2], [3.0, 0.15], [1.9, 0.3], [0.2, 0.45]];
  const wing = extrude(wingPts, 0.08, { bev: 0.03 });
  const GULLS = [{ x: 1.0, y: STAGE + 8.4, z: -3.0, yaw: 0.35 }, { x: 5.2, y: STAGE + 6.6, z: -0.6, yaw: -0.5 }];
  GULLS.forEach((g, gi) => {
    const base = (s) => chain(M.t(g.x, g.y + 0.15 * Math.sin(s.gullBob + gi), g.z), M.ry(g.yaw));
    add({ name: 'Gull', info: 'Limewood on a brass wire. Strings from the heart cam’s follower work its wings.', mesh: merge(gullBody, head), mat: MAT.PAINT, color: [0.93, 0.92, 0.88], moving: true, explode: [0, 15, 0], pose: base });
    add({ name: 'Beak', info: 'Painted yellow ochre.', mesh: beak, mat: MAT.PAINT, color: [0.85, 0.62, 0.2], moving: true, explode: [0, 15, 0], pose: base });
    for (const side of [1, -1]) {
      add({ name: 'Wing', info: 'Hinged to the body with a wire pin. When its string is pulled down, it rises.', mesh: wing, mat: MAT.PAINT, color: [0.82, 0.83, 0.82], moving: true, explode: [0, 15, side * 2],
        pose: (s) => chain(base(s), M.t(0.1, 0.12, side * 0.3), M.rx(-side * s.wing), M.ry(-side * Math.PI / 2), M.rx(-side * Math.PI / 2)) });
    }
    // a brass pulley on the wire: both wing strings run over it, down to the heart cam's follower
    g.pulley = [g.x + 0.05, g.y - 1.7, g.z];
    add({ name: 'Pulley', info: 'A turned brass pulley with two grooves. The wing strings run over it, so a pull down on the follower lifts the wings.',
      mesh: transform(lathe([[0, -0.16], [0.3, -0.16], [0.22, -0.08], [0.3, 0], [0.22, 0.08], [0.3, 0.16], [0, 0.16]], 20, { sharp: [1, 2, 3, 4, 5] }), chain(M.t(...g.pulley), M.rx(Math.PI / 2))),
      mat: MAT.BRASS, explode: [0, 13, 0] });
    add({ name: 'Gull wire', info: 'Brass wire, bent by hand.', mesh: tube([[g.x, STAGE, g.z], [g.x - 0.2, (STAGE + g.y) / 2, g.z], [g.x, g.y - 0.3, g.z]], 0.045, 6), mat: MAT.BRASS, explode: [0, 12, 0] });
  });

  // lighthouse on a rock: turned limewood, painted in bands; a lantern room with a turning lamp
  const towerProfile = [[0, 0], [1.75, 0], [1.75, 0.3], [1.6, 0.4], [1.3, 7.8], [1.55, 7.9], [1.55, 8.15], [0.95, 8.2], [0.95, 8.25]];
  add({ name: 'Lighthouse', info: 'Turned limewood, painted. The lamp inside turns on a shaft from the lantern pinion.', mesh: translate(lathe(towerProfile, 40, { sharp: [1, 3, 5, 7] }), [LIGHTHOUSE.x, STAGE + 0.9, LIGHTHOUSE.z]), mat: MAT.PAINT, color: [0.93, 0.9, 0.84], bands: true, explode: [0, 11, 0] });
  add({ name: 'Rock', info: 'A lump of limewood, painted grey with a dry brush.', mesh: translate(shapedSphere(([x, y, z]) => { const n = 1 + 0.12 * Math.sin(x * 5 + z * 3) + 0.08 * Math.sin(z * 7 - x * 2); return [x * 2.6 * n, Math.max(0, y) * 1.1 * n, z * 2.3 * n]; }, 24, 12), [LIGHTHOUSE.x, STAGE, LIGHTHOUSE.z]), mat: MAT.PAINT, color: [0.42, 0.42, 0.4], explode: [0, 9, 0] });
  const LY = STAGE + 0.9 + 8.25;
  add({ name: 'Lantern room', info: 'Brass bars and a glass ring around the lamp.', mesh: merge(
      ...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return translate(cylinder(0.05, 0, 1.6, 6), [LIGHTHOUSE.x + Math.cos(a) * 0.95, LY, LIGHTHOUSE.z + Math.sin(a) * 0.95]); }),
      translate(lathe([[0, 0], [1.25, 0], [1.25, 0.12], [0.2, 1.1], [0.1, 1.4], [0.18, 1.5], [0, 1.62]], 32, { sharp: [1, 2] }), [LIGHTHOUSE.x, LY + 1.6, LIGHTHOUSE.z])),
    mat: MAT.BRASS, explode: [0, 14, 0] });
  add({ name: 'Lamp', info: 'A brass drum with one lens. It turns twice for every turn of the crank.', mesh: merge(cylinder(0.55, 0, 1.0, 20, 0.05), transform(cylinder(0.3, 0, 0.25, 16, 0.04), chain(M.t(0.5, 0.5, 0), M.rz(-Math.PI / 2)))), mat: MAT.BRASS, moving: true, explode: [0, 14, 0],
    pose: (s) => chain(M.t(LIGHTHOUSE.x, LY + 0.3, LIGHTHOUSE.z), M.ry(s.lamp)), lamp: true });
  add({ name: 'Lens', info: 'A glass bead set in the lamp.', mesh: transform(shapedSphere((p) => [p[0] * 0.12, p[1] * 0.24, p[2] * 0.24], 12, 8), chain(M.t(0.78, 0.5, 0))), mat: MAT.LENS, color: [1.0, 0.85, 0.55], moving: true, explode: [0, 14, 0],
    pose: (s) => chain(M.t(LIGHTHOUSE.x, LY + 0.3, LIGHTHOUSE.z), M.ry(s.lamp)) });
  add({ name: 'Lantern glass', info: 'A ring of thin glass.', mesh: translate(lathe([[0.92, 0], [0.92, 1.6]], 32), [LIGHTHOUSE.x, LY, LIGHTHOUSE.z]), mat: MAT.GLASS, color: [1, 1, 1], explode: [0, 14, 0], glass: true });

  // strings from the gulls' wings down to the heart cam follower's cross bar (drawn each frame)
  // the bench things: a pencil, a steel rule, shavings
  add({ name: 'Pencil', info: 'For marking out. The lines on the parts were drawn with it.', mesh: transform(merge(cylinder(0.38, 0, 15, 6), translate(lathe([[0.38, 0], [0.1, 1.5], [0.03, 1.8], [0, 1.85]], 12), [0, 15, 0])), chain(M.t(-27, 0.38, 13), M.rx(Math.PI / 2), M.rz(1.2))), mat: MAT.PENCIL, color: [0.2, 0.36, 0.25], explode: [0, 0, 0] });
  add({ name: 'Steel rule', info: 'A 300 mm rule.', mesh: transform(roundedBox(30, 0.1, 2.6, 0.04, 1), chain(M.t(27, 0.06, 12), M.ry(-0.35))), mat: MAT.STEEL, color: [0.6, 0.6, 0.6], ruler: true, explode: [0, 0, 0] });
  const shavings = [];
  for (let i = 0; i < 5; i++) {
    const path = [], cx = -30 + i * 3.1, cz = 6 + (i % 2) * 4.0, R = 0.9 + (i % 3) * 0.3;
    for (let j = 0; j <= 40; j++) { const a = j / 40 * Math.PI * 3.2; path.push([cx + Math.cos(a) * R * (1 - j / 120), R + Math.sin(a) * R * (1 - j / 120), cz + j * 0.06]); }
    // a thin ribbon, as wide as the plane's cut, curling round
    const rib = mesh();
    path.forEach((q, j) => {
      const a = j / 40 * Math.PI * 3.2, nr = [Math.cos(a), Math.sin(a), 0];
      for (const w of [-0.32, 0.32]) rib.pos.push(q[0], q[1], q[2] + w), rib.nrm.push(...nr);
      if (j) { const b = (j - 1) * 2; rib.idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    });
    shavings.push(rib);
  }
  add({ name: 'Shavings', info: 'Curls from the block plane.', mesh: merge(...shavings), mat: MAT.LIME, color: [0.92, 0.82, 0.64], explode: [0, 0, 0], twoSided: true });

  return { parts, GULLS, LY };
}

// ---- the state of the mechanism for a crank angle (and the ratchet's memory)
const ratchetState = ratchet({ teeth: 16 });
let lastTheta = 0, whaleV = 0, lastWhale = null, whaleHigh = false;
export function resetMechanism(theta) { ratchetState.reset(gear.pinion(theta) * -1); lastTheta = theta; }
export function mechanism(theta, dt = 1 / 60) {
  const pin = gear.pinion(theta);                       // pinion angle (negative of forward)
  const r = ratchetState.step(-pin);                    // the lamp follows forwards only
  const C = CAMS;
  const boatLift = C.boat.lift(theta + C.boat.phase);   // 1.4 .. 3.0
  const whaleLift = C.whale.lift(theta + C.whale.phase); // 1.6 .. 3.6
  const spoutLift = C.spout.lift(theta + C.spout.phase); // 1.5 .. 2.6
  const gullLift = C.gulls.lift(theta + C.gulls.phase);
  const waveLift = C.waves.lift(theta + C.waves.phase);
  // whale tilt from how fast it moves (nose up as it rises, down as it drops)
  const wy = whaleLift;
  if (lastWhale !== null && dt > 0) whaleV = whaleV * 0.8 + ((wy - lastWhale) / dt) * 0.2;
  lastWhale = wy;
  // the dive: the roller has fallen off the step (counted once, when it lands)
  let dropped = false;
  if (whaleLift > C.whale.o.r1 - 0.3) whaleHigh = true;
  else if (whaleHigh && whaleLift < C.whale.o.r0 + 0.8) { whaleHigh = false; dropped = true; }
  const bc = bellCrank(waveLift - 2.0, 2.4, 2.4);
  lastTheta = theta;
  return {
    theta,
    pinion: pin,
    lamp: -r.driven,
    pawl: r.pawl, clicked: r.clicked, dropped,
    boatTilt: Math.asin(Math.max(-1, Math.min(1, (boatLift - 2.2) / 3.0))),
    whaleY: SHAFT_Y + whaleLift + 9.7,
    whaleTilt: Math.max(-0.45, Math.min(0.18, whaleV * 0.02)),
    spout: Math.max(0, Math.min(1, (spoutLift - 1.55) / 0.95)),
    wing: 0.9 - (gullLift - 1.6) / 1.4 * 1.25,
    gullBob: theta,
    bell: bc.angle,
    waveX: bc.dx * 0.55,
    lifts: { boatLift, whaleLift, spoutLift, gullLift, waveLift },
  };
}
export { followFlat, STAGE, PIN, CRANK, BOX };
