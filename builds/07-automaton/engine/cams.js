// engine/cams.js
// Solved cam mechanisms for automata: cam outlines, flat-faced followers, a pin wheel driving a
// lantern pinion, and a ratchet freewheel. Pure maths, no drawing, so any renderer can use it.
//
// A cam is a closed outline in its own plane (x right, y up), turning about its origin.
// A flat-faced follower above it rests on the highest point of the turned outline, so its lift is
// the outline's support function in the up direction: lift(theta) = max over points of rotated y.
// That is exact for any outline, convex or not where the flat foot bridges hollows, which is what a
// real flat foot does. The contact point is the point that gives the max.
//
//   const snail = camOutline('snail', { r0: 1.6, r1: 3.4 });
//   const { lift, contact } = followFlat(snail, theta);
//
// Angles are in radians; positive theta turns the cam anticlockwise seen from +z.

const TAU = Math.PI * 2;
export const CAM_POINTS = 256;      // points round each outline (more = smoother lift, more cost)

// Outlines: arrays of [x, y] in the cam's own plane, centre of rotation at the origin.
export function camOutline(kind, o = {}) {
  const pts = [];
  for (let i = 0; i < CAM_POINTS; i++) {
    const a = (i / CAM_POINTS) * TAU;
    let r;
    if (kind === 'eccentric') {
      // a round disc of radius R whose centre sits e from the shaft
      const R = o.R ?? 2.2, e = o.e ?? 0.8;
      // polar radius of an offset circle in direction a
      r = e * Math.cos(a) + Math.sqrt(R * R - e * e * Math.sin(a) * Math.sin(a));
    } else if (kind === 'snail') {
      // a slow rise all the way round, then a sudden drop at a = 0 (the step)
      const r0 = o.r0 ?? 1.6, r1 = o.r1 ?? 3.4;
      r = r0 + (r1 - r0) * (a / TAU);
    } else if (kind === 'heart') {
      // constant speed up and down: radius linear in angle, mirrored (the classic heart shape)
      const r0 = o.r0 ?? 1.6, r1 = o.r1 ?? 3.2;
      const u = a < Math.PI ? a / Math.PI : (TAU - a) / Math.PI;
      r = r0 + (r1 - r0) * u;
    } else if (kind === 'lobe') {
      // a round base with one smooth bump (dwell, rise, dwell): fires once a turn
      const r0 = o.r0 ?? 1.4, h = o.h ?? 0.9, w = o.w ?? 0.6, at = o.at ?? 0;
      let d = Math.atan2(Math.sin(a - at), Math.cos(a - at));
      r = r0 + h * Math.exp(-(d * d) / (2 * w * w / 4));
    } else throw new Error('unknown cam ' + kind);
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

// Lift of a flat foot above the shaft (y) and the contact point, at cam angle theta.
// dir: the direction the follower moves in the cam's plane (default straight up).
export function followFlat(outline, theta, dir = [0, 1]) {
  const c = Math.cos(theta), s = Math.sin(theta);
  let best = -1e9, bx = 0, by = 0;
  for (const [x, y] of outline) {
    const rx = c * x - s * y, ry = s * x + c * y;
    const h = rx * dir[0] + ry * dir[1];
    if (h > best) { best = h; bx = rx; by = ry; }
  }
  return { lift: best, contact: [bx, by] };
}

// Height of a roller's centre (radius rho) resting on the outline, at cam angle theta. Unlike a flat
// foot, a roller drops into hollows and off steps: a snail cam needs one, or its follower just rolls
// over the step's tip (a flat foot rides the outline's convex hull).
export function followRoller(outline, theta, rho = 0.35, dir = [0, 1]) {
  const c = Math.cos(theta), s = Math.sin(theta), px = -dir[1], py = dir[0];
  let best = -1e9;
  for (const [x, y] of outline) {
    const rx = c * x - s * y, ry = s * x + c * y;
    const side = rx * px + ry * py; if (Math.abs(side) >= rho) continue;
    const h = rx * dir[0] + ry * dir[1] + Math.sqrt(rho * rho - side * side);
    if (h > best) best = h;
  }
  return { lift: best };
}

// A table of lifts round one turn, for fast lookups (linear between entries).
// roller: 0 for a flat foot, else the roller's radius.
export function liftTable(outline, n = 720, dir = [0, 1], roller = 0) {
  const t = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) t[i] = roller ? followRoller(outline, (i / n) * TAU, roller, dir).lift : followFlat(outline, (i / n) * TAU, dir).lift;
  return (theta) => {
    let u = (theta / TAU) % 1; if (u < 0) u += 1;
    const f = u * n, i = Math.floor(f), k = f - i;
    return t[i] * (1 - k) + t[i + 1] * k;
  };
}

// Pin wheel (pins parallel to the shaft, round its rim) driving a lantern pinion (a cage of staves)
// whose axis is at right angles. The pinion turns pins/staves times as fast as the wheel.
// Returns the pinion angle for a wheel angle, and where each pin and stave is (for drawing).
export function pinWheel({ pins = 12, staves = 6 } = {}) {
  const ratio = pins / staves;
  return {
    ratio,
    pinion(theta) { return -theta * ratio; },
    pinAngles(theta) { return Array.from({ length: pins }, (_, i) => theta + (i / pins) * TAU); },
    staveAngles(phi) { return Array.from({ length: staves }, (_, i) => phi + (i / staves) * TAU + Math.PI / staves); },
  };
}

// A ratchet freewheel: the driven side follows the driver forwards; backwards it stays put and the
// pawl rides over the teeth. step() takes the driver's new angle and returns the driven angle, the
// pawl's lift (0 seated, 1 on a tooth tip) and whether it just clicked into a tooth.
export function ratchet({ teeth = 16 } = {}) {
  const pitch = TAU / teeth;
  let driven = 0, driver = 0, slip = 0;     // slip: how far the driver has run backwards from the pawl
  return {
    teeth,
    reset(a) { driven = a; driver = a; slip = 0; },
    step(a) {
      const d = a - driver; driver = a;
      let clicked = false;
      if (d >= 0) {
        // forwards: take up any slack first, then carry the driven side
        const take = Math.min(d, slip);
        slip -= take;
        driven += d - take;
      } else {
        const before = Math.floor(slip / pitch);
        slip -= d;                                 // d < 0, slip grows
        if (Math.floor(slip / pitch) !== before) clicked = true;
      }
      const ph = (slip % pitch) / pitch;           // 0 just seated, rising to 1 at the next tip
      return { driven, pawl: slip > 0 ? ph : 0, clicked };
    },
    get driven() { return driven; },
  };
}

// A bell crank: a lever that turns vertical motion into horizontal. arm lengths a (input) and b
// (output); returns the output's horizontal travel for an input lift dy about its rest position.
export function bellCrank(dy, a, b) {
  const ang = Math.asin(Math.max(-1, Math.min(1, dy / a)));
  return { angle: ang, dx: b * Math.sin(ang) };
}
