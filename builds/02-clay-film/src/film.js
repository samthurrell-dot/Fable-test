// The script for "Clay". Every picture of the film comes from this file.
//
// The film is 14 seconds long and is shot on twos: 12 pictures a second, 168 in all.
// For each picture, pose(t) says what shape the clay is in and where each part sits.
// The renderer turns that into a distance field, marches it, and lights it with the lamp.
// Units are centimetres. The cutting mat is the plane y = 0; the camera looks along -z.
//
// Clay logic: the lump is never morphed straight from one thing to the next. It is
// squashed back into a lump first, or rolled, pinched, pulled or pressed, as a hand would.

export const FPS = 12, LENGTH = 14, PICTURES = FPS * LENGTH;
export const R = 1.35;                       // the ball we start and end with

// teapot measures, in units of the body radius (the shader uses the same numbers)
export const TEAPOT = { pivot: 0.8, tip: [1.95, 1.85], lid: 1.82, cupH: 0.8 };

// ── the director's numbers: drag any gold number here and the film follows
export const DIRECTOR = {
  palm: 0.16,       // how hard the palm comes down on the first ball
  turns: 1.15,      // turns of the snail's shell
  creep: 0.75,      // how far the snail creeps, in cm
  tip: 0.45,        // how far the pot tips to pour, in radians
  dive: 1.05,       // how steeply the whale dives, nose first
  throw: 4.8,       // how high the rocket is thrown, in cm
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => x * x * (3 - 2 * x);                    // slow out, slow in
const easeIn = (x) => x * x;                                // a push that speeds up
const easeOut = (x) => 1 - (1 - x) * (1 - x);               // a throw that slows down
const span = (t, a, b) => clamp01((t - a) / (b - a));
const mix = (a, b, k) => a + (b - a) * k;
const mixv = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
const wobble = (n, amp) => amp * Math.sin(n * 12.9898 + 4.1) * Math.sin(n * 3.7);   // hand jitter per picture

// where things are on the mat
const SNAIL_X0 = -6.0, COIL_L = 9.0, COIL_W = 0.6, COIL_S = 1.0, COIL_RIN = 0.12;
const wound = () => DIRECTOR.turns * 2 * Math.PI;         // the shell's winding, in radians
const POT = [-1.7, -0.3], POT_R = 1.18, CUP_R = 0.78;
const LAUNCH = [1.9, 0.2];

// the cup sits right under the spout tip when the pot is tipped about 26 degrees
const TILT = 0.45;
function spoutTip(a, bR, tilt) {
  const px = TEAPOT.pivot * bR, tx = TEAPOT.tip[0] * bR - px, ty = TEAPOT.tip[1] * bR;
  const c = Math.cos(-tilt), s = Math.sin(-tilt);
  return [a[0] + px + tx * c - ty * s, tx * s + ty * c, a[1]];
}
const TIP = spoutTip(POT, POT_R * 0.95, TILT);
const CUP = [TIP[0] + 0.02, POT[1]];

// the lump between two things: an ellipsoid sitting on the mat
const lump = (x, z, r, flat = 0) => ({ c: [x, r * (1 - flat), z], r: [r * (1 + flat * 0.6), r * (1 - flat), r * (1 + flat * 0.6)] });

export const SHOTS = [
  // ── shot: ball
  { name: 'ball', from: 0.0, to: 1.0, cue: [[0.7, 'squash']], pose(t, n) {
    const press = ease(span(t, 0.7, 1.0)) * DIRECTOR.palm;  // a palm comes down on it
    const l = lump(0, 0, R, press);
    return { shape: 'ball', c: l.c, r: l.r, yaw: 0.3, roll: 0, seed: n > 8 ? n : 1 };
  } },
  // ── shot: roll
  { name: 'roll', from: 1.0, to: 1.8, cue: [[1.05, 'roll'], [1.45, 'roll']], pose(t, n) {
    const k = ease(span(t, 1.0, 1.8));                     // rolled under the palm into a coil
    return { shape: 'coil', x0: mix(0, SNAIL_X0, k), z0: 0, yaw: 0, w: mix(R, COIL_W, k), s: COIL_S, rIn: COIL_RIN,
      wind: 0, length: mix(0, COIL_L, k), lift: 0, stalks: 0, wiggle: 0, roll: Math.sin(k * 9) * 1.4 + k * 4, smoosh: 0, seed: n };
  } },
  // ── shot: snail
  { name: 'snail', from: 1.8, to: 4.4, cue: [[1.85, 'roll'], [2.65, 'pinch'], [2.85, 'pinch']], pose(t, n) {
    const wind = wound() * ease(span(t, 1.8, 2.6));          // the tail end winds up into a shell
    const lift = ease(span(t, 2.6, 2.95));                  // the head is bent up
    const stalks = ease(span(t, 2.75, 3.05));               // two horns pinched out of the head
    const crawl = span(t, 3.05, 4.4) * DIRECTOR.creep;      // then it creeps, a nudge a picture
    return { shape: 'coil', x0: SNAIL_X0 + crawl, z0: 0, yaw: 0, w: COIL_W, s: COIL_S, rIn: COIL_RIN, wind, length: COIL_L,
      lift, stalks, wiggle: t > 3.05 ? Math.sin(n * 1.7) * 0.25 : 0, roll: 4, smoosh: 0, seed: t > 3.0 && n % 4 ? 30 : n };
  } },
  // ── shot: squash
  { name: 'squash', from: 4.4, to: 4.9, cue: [[4.45, 'squash']], pose(t, n) {
    const k = ease(span(t, 4.4, 4.9));                     // pressed back into a lump
    const l = lump(0.1, 0, R, 0.22);
    return { shape: 'coil', x0: SNAIL_X0 + DIRECTOR.creep, z0: 0, yaw: 0, w: COIL_W, s: COIL_S, rIn: COIL_RIN, wind: wound(), length: COIL_L,
      lift: 1 - k, stalks: 1 - k, wiggle: 0, roll: 4, smoosh: k, lump: l, seed: n };
  } },
  // ── shot: pull apart
  { name: 'pull apart', from: 4.9, to: 5.6, cue: [[5.25, 'pull']], pose(t, n) {
    const k = ease(span(t, 4.9, 5.5));                     // two hands pull; the neck thins and parts
    const from = lump(0.1, 0, R, 0.22);
    const a = lump(POT[0], POT[1], POT_R), b = lump(CUP[0], CUP[1], CUP_R);
    return { shape: 'split', a: mixv(from.c, a.c, k), ra: mixv(from.r, a.r, k), b: mixv(from.c, b.c, k), rb: mixv(from.r, b.r, k),
      k: mix(1.1, 0.0, ease(span(t, 5.1, 5.55))), seed: n };
  } },
  // ── shot: teapot
  { name: 'teapot', from: 5.6, to: 6.5, cue: [[5.7, 'press'], [5.95, 'pinch'], [6.15, 'press'], [6.3, 'press']], pose(t, n) {
    return { shape: 'tea', a: POT, yaw: 0, grow: ease(span(t, 5.6, 6.3)), b: CUP, cupGrow: ease(span(t, 5.75, 6.4)),
      tilt: 0, pour: 0, bodyR: POT_R, cupR: CUP_R, tip: TIP, seed: n };
  } },
  // ── shot: pour
  { name: 'pour', from: 6.5, to: 8.0, cue: [[6.6, 'creak'], [6.95, 'pour'], [7.55, 'creak']], pose(t, n) {
    const tilt = DIRECTOR.tip * (ease(span(t, 6.5, 6.9)) - ease(span(t, 7.5, 7.9)));
    const pour = ease(span(t, 6.85, 7.15)) * (1 - ease(span(t, 7.45, 7.75)));
    const tip = spoutTip(POT, POT_R * 0.95, tilt);
    return { shape: 'tea', a: POT, yaw: 0, grow: 1, b: CUP, cupGrow: 1, tilt, pour, bodyR: POT_R, cupR: CUP_R, tip, seed: n % 3 ? 61 : n };
  } },
  // ── shot: knead
  { name: 'knead', from: 8.0, to: 8.7, cue: [[8.05, 'squash'], [8.45, 'squash']], pose(t, n) {
    const k = ease(span(t, 8.0, 8.3));                     // both squashed back to balls...
    if (t < 8.3) return { shape: 'tea', a: POT, yaw: 0, grow: 1 - k, b: CUP, cupGrow: 1 - k, tilt: 0, pour: 0, bodyR: POT_R, cupR: CUP_R, tip: TIP, seed: n };
    const m = ease(span(t, 8.3, 8.7));                     // ...then the cup ball is pressed into the pot ball
    const a = lump(POT[0], POT[1], POT_R), b = lump(CUP[0], CUP[1], CUP_R), one = lump(POT[0] + 0.3, POT[1], R, 0.1);
    return { shape: 'split', a: mixv(a.c, one.c, m), ra: mixv(a.r, one.r, m), b: mixv(b.c, one.c, m), rb: mixv(b.r, one.r, m), k: m * 1.2, seed: n };
  } },
  // ── shot: whale
  { name: 'whale', from: 8.7, to: 10.4, cue: [[8.8, 'pull'], [9.1, 'press'], [9.95, 'dive']], pose(t, n) {
    const grow = ease(span(t, 8.7, 9.3));                  // pulled long; a tail, flukes pressed flat, fins pinched
    const swim = ease(span(t, 9.3, 9.9));
    const dive = easeIn(span(t, 9.85, 10.4));             // nose down into the mat, tail last
    const x = POT[0] + 0.3 + swim * 1.6 + dive * 2.4;
    const y = mix(R * 0.9, 1.05, grow) + Math.sin(swim * Math.PI) * 0.35 - dive * 6.0;
    return { shape: 'whale', c: [x, y, POT[1] * (1 - grow) + 0.25 * grow], yaw: 0, pitch: Math.sin(swim * Math.PI) * 0.18 - dive * DIRECTOR.dive,
      grow, flap: Math.sin(swim * Math.PI * 2) * 0.35 + dive * 0.55, length: 6.0, R: 1.05, lumpR: R * 0.95, seed: n };
  } },
  // ── shot: rocket
  { name: 'rocket', from: 10.4, to: 12.7, cue: [[10.6, 'rise'], [11.45, 'puff'], [12.6, 'land']], pose(t, n) {
    const rise = easeOut(span(t, 10.45, 11.35));           // it comes up out of the mat where the whale went in, nose first
    const fly = span(t, 11.45, 12.6);
    const puff = ease(span(t, 11.4, 11.6)) * (1 - ease(span(t, 12.3, 12.6)));
    // a throw up and over, then turned upright by hand to land on its fins
    const u = fly < 0.6 ? easeOut(fly / 0.6) * 0.6 : 0.6 + ease((fly - 0.6) / 0.4) * 0.4;
    const p0 = [LAUNCH[0], 0, LAUNCH[1]], p1 = [1.0, DIRECTOR.throw, 0.1], p2 = [0, 0, 0];
    const b = (i) => (1 - u) * (1 - u) * p0[i] + 2 * (1 - u) * u * p1[i] + u * u * p2[i];
    const dx = 2 * (1 - u) * (p1[0] - p0[0]) + 2 * u * (p2[0] - p1[0]), dy = 2 * (1 - u) * (p1[1] - p0[1]) + 2 * u * (p2[1] - p1[1]);
    const lean = Math.atan2(-dx, Math.abs(dy) + 2) * (1 - ease(span(fly, 0.55, 0.85)));
    const y = fly > 0 ? b(1) : mix(-3.3, 0, rise);
    return { shape: 'rocket', c: [fly > 0 ? b(0) : LAUNCH[0], y, fly > 0 ? b(2) : LAUNCH[1]], yaw: 0.5, pitch: lean,
      grow: 1, squash: 0, puff, launch: LAUNCH, lumpR: R, seed: fly > 0 ? n : 90 };
  } },
  // ── shot: landing
  { name: 'landing', from: 12.7, to: 14.0, cue: [[12.75, 'squash']], pose(t, n) {
    const k = ease(span(t, 12.7, 13.1));                   // it lands, and is squashed back into the ball
    if (t < 13.1) return { shape: 'rocket', c: [0, 0, 0], yaw: 0.5, pitch: 0, grow: 1 - k, squash: Math.sin(k * Math.PI) * 0.3, puff: 0,
      launch: LAUNCH, lumpR: R, seed: n };
    const settle = ease(span(t, 13.1, 13.8));              // a last press, and it is a ball again
    const l = lump(0, 0, R, 0.16 * (1 - settle));
    return { shape: 'ball', c: l.c, r: l.r, yaw: 0.3, roll: 0, seed: settle >= 1 ? 1 : n };
  } },
];

// The picture shown at time t (on twos: the clay only moves 12 times a second).
export function picture(t) { return Math.floor((((t % LENGTH) + LENGTH) % LENGTH) * FPS); }

export function pose(n) {
  const t = n / FPS;
  const shot = SHOTS.find((s) => t >= s.from && t < s.to) || SHOTS[SHOTS.length - 1];
  const p = shot.pose(t, n);
  p.shot = shot.name;
  p.flicker = 1 + wobble(n, 0.022);                        // the lamp and the shutter are never quite the same twice
  return p;
}

// Sound cues that fall inside picture n.
export function cues(n) {
  const a = n / FPS, b = (n + 1) / FPS, out = [];
  for (const s of SHOTS) for (const [ct, name] of s.cue || []) if (ct >= a && ct < b) out.push(name);
  return out;
}
