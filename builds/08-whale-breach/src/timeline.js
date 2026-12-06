// src/timeline.js
// @scene timeline
// The shot, as functions of time. One ten-second take at sunrise: a calm sea and a far blow, the
// whale rising out of the water at a steep angle, turning onto its back in the air, and falling
// back in a wall of spray that settles into mist and a slick of foam.
//
// Everything that moves is a pure function of t (seconds into the shot), so any moment can be
// drawn exactly (?t=), the spray can be planned once at load, and the film loops cleanly.
// Units: metres, y up, the sea at y = 0. The whale travels toward +x; the camera looks toward -z.

export const SHOT = 10.0;          // seconds in one take
export const L = 14.0;             // the whale's length, nose to fluke notch
export const G = 9.81;
export const T_EXIT = 2.0;         // the nose breaks the surface
// leaving the water: 14.5 m/s at 72 degrees (a humpback leaves at about 8 to 15 m/s)
const V0 = 14.5, PITCH0 = 72 * Math.PI / 180;
const VX = V0 * Math.cos(PITCH0), VY = V0 * Math.sin(PITCH0);
const NOSE = 0.45 * L;             // nose ahead of the centre of mass along the body
const C0 = [-6.0, -NOSE * Math.sin(PITCH0), 0.0];      // centre of mass when the nose is at the surface
export const T_IMPACT = T_EXIT + (VY + Math.sqrt(VY * VY + 2 * G * C0[1])) / G;   // centre back at the surface

const smooth = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
// a smooth curve through (time, value) keys (cubic Hermite with Catmull-Rom slopes)
function curve(keys) {
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    const n = keys.length;
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (t > keys[i + 1][0]) i++;
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    const m = (j) => { const a = keys[Math.max(0, j - 1)], b = keys[Math.min(n - 1, j + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
    const h = t1 - t0, s = (t - t0) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * h * m(i) + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * h * m(i + 1);
  };
}
const deg = Math.PI / 180;
// pitch: nose up 72 degrees as it leaves, falling back toward flat as it turns over
const pitchK = curve([[-1, 72], [0, 72], [0.6, 67], [1.35, 52], [1.95, 30], [2.3, 12], [2.9, -2], [4, -8], [8, -10]].map(([a, b]) => [a + T_EXIT, b * deg]));
// roll about its own length: it turns its belly and the long white flippers toward us
const rollK = curve([[-1, 0], [0.25, 0], [0.9, -38], [1.6, -95], [2.3, -140], [3.2, -165], [8, -175]].map(([a, b]) => [a + T_EXIT, b * deg]));
// yaw: a little toward the camera, so it is not flat side-on
const yawK = curve([[-1, 0.0], [0, 0.04], [2.3, 0.2], [8, 0.26]].map(([a, b]) => [a + T_EXIT, b]));

// The whale's pose at time t: centre of mass, orientation (pitch, roll, yaw), and how its body bends.
export function whaleAt(t) {
  const tau = t - T_EXIT, ti = T_IMPACT - T_EXIT;
  let c;
  if (tau < 0) {
    // rising straight along its body from the deep
    c = [C0[0] + VX * tau, C0[1] + VY * tau, C0[2]];
  } else if (tau < ti) {
    // in the air: a thrown body
    c = [C0[0] + VX * tau, C0[1] + VY * tau - 0.5 * G * tau * tau, C0[2]];
  } else {
    // back in the water: the speed it hit with, dying away quickly; then it hangs and sinks slowly
    const k = 2.4, s = tau - ti, e = (1 - Math.exp(-k * s)) / k;
    const vy = VY - G * ti;
    c = [C0[0] + VX * ti + VX * e, C0[1] + VY * ti - 0.5 * G * ti * ti + vy * e - 0.25 * s, C0[2]];
  }
  const pitch = pitchK(t), roll = rollK(t), yaw = yawK(t);
  // the tail drives it up (beats while it is still mostly under), then trails, then flicks on entry
  const beat = tau < 0.7 ? Math.sin((t - T_EXIT) * 7.5) * 0.55 * (1 - smooth(clamp01((tau + 0.4) / 1.1))) : 0;
  const arch = 0.35 * smooth(clamp01((tau - 0.3) / 0.8)) * (1 - smooth(clamp01((tau - ti + 0.2) / 0.6)));
  const flick = tau > ti - 0.1 ? 0.5 * Math.sin((tau - ti + 0.1) * 6) * Math.exp(-(tau - ti) * 1.6) : 0;
  // flippers: held out wide in the air, swinging
  const fin = 0.35 + 0.55 * smooth(clamp01((tau + 0.2) / 0.7)) + 0.15 * Math.sin(tau * 3.1);
  return { c, pitch, roll, yaw, bend: beat + arch + flick, fin, tau };
}

// rotation of the whale's own axes (x nose, y back, z its left side) into the world
export function whaleBasis(w) {
  const cr = Math.cos(w.roll), sr = Math.sin(w.roll), cp = Math.cos(w.pitch), sp = Math.sin(w.pitch), cy = Math.cos(w.yaw), sy = Math.sin(w.yaw);
  // R = Ry(yaw) * Rz(pitch) * Rx(roll), columns are the whale's x, y, z in world space
  const rx = (v) => [v[0], v[1] * cr - v[2] * sr, v[1] * sr + v[2] * cr];
  const rz = (v) => [v[0] * cp - v[1] * sp, v[0] * sp + v[1] * cp, v[2]];
  const ry = (v) => [v[0] * cy + v[2] * sy, v[1], -v[0] * sy + v[2] * cy];
  const R = (v) => ry(rz(rx(v)));
  return [R([1, 0, 0]), R([0, 1, 0]), R([0, 0, 1])];
}
export function toWorld(w, B, p) {
  return [w.c[0] + B[0][0] * p[0] + B[1][0] * p[1] + B[2][0] * p[2],
    w.c[1] + B[0][1] * p[0] + B[1][1] * p[1] + B[2][1] * p[2],
    w.c[2] + B[0][2] * p[0] + B[1][2] * p[1] + B[2][2] * p[2]];
}
// the whale's velocity (by difference), for the water it throws
export function whaleVelocity(t, local = [0, 0, 0]) {
  const h = 1 / 240, a = whaleAt(t - h), b = whaleAt(t + h);
  const pa = toWorld(a, whaleBasis(a), local), pb = toWorld(b, whaleBasis(b), local);
  return [(pb[0] - pa[0]) / (2 * h), (pb[1] - pa[1]) / (2 * h), (pb[2] - pa[2]) / (2 * h)];
}

// Where the body pierces the sea (the ring of boiling water), or null when it does not.
// Found along the spine: the point where the spine crosses y = 0.
export function piercing(t) {
  const w = whaleAt(t), B = whaleBasis(w);
  let prev = null;
  for (let i = 0; i <= 28; i++) {
    const x = 0.5 * L - (i / 28) * L, p = toWorld(w, B, [x, 0, 0]);
    if (prev && (prev.p[1] > 0) !== (p[1] > 0)) {
      const f = prev.p[1] / (prev.p[1] - p[1]);
      return { p: [prev.p[0] + (p[0] - prev.p[0]) * f, 0, prev.p[2] + (p[2] - prev.p[2]) * f], x: prev.x + (x - prev.x) * f };
    }
    prev = { p, x };
  }
  return null;
}

// The impact: where and how the body lands (for the splash, the ring waves and the foam).
export const IMPACT = (() => {
  const w = whaleAt(T_IMPACT), B = whaleBasis(w);
  const dir = [B[0][0], 0, B[0][2]], l = Math.hypot(dir[0], dir[2]);
  return { t: T_IMPACT, c: [w.c[0], 0, w.c[2]], dir: [dir[0] / l, 0, dir[2] / l], half: [0.42 * L, 2.4] };
})();

// The camera: starts on the low sun glow, pans to the breach as the water bulges, tilts up with
// the whale, and after the splash drifts in slowly. A little sway, as from a boat.
export function cameraAt(t) {
  const pan = smooth(clamp01((t - 0.2) / 1.9));
  const follow = smooth(clamp01((t - T_EXIT) / 1.2)) * (1 - smooth(clamp01((t - T_IMPACT + 0.1) / 1.6)));
  const push = smooth(clamp01((t - T_IMPACT) / 5));
  const eye = [-10 + 4 * push, 1.7 + 0.18 * Math.sin(t * 1.3) + 0.08 * Math.sin(t * 2.9 + 1), 52 - 8 * push];
  const at = [-30 * (1 - pan) + 0.8 * pan, 3.2 + 5.5 * follow - 0.8 * push + (1 - pan) * 0.2, -4 * (1 - pan)];
  const roll = 0.012 * Math.sin(t * 1.1 + 0.4);
  return { eye, at, roll, fov: 31 - 3 * push };
}

// The sun: low, to the left and a little behind the whale, so the spray is lit from behind and the
// whale's left side catches it, while the sun itself stays out of the frame.
export const SUN = (() => { const d = [-1.0, 0.085, -0.62], l = Math.hypot(...d); return d.map((x) => x / l); })();

// Moments the sound and the code panel follow.
export const EVENTS = [
  { t: 0.7, id: 'blow' },
  { t: T_EXIT - 0.35, id: 'rise' },
  { t: T_EXIT, id: 'breach' },
  { t: T_IMPACT, id: 'splash' },
  { t: T_IMPACT + 1.2, id: 'rain' },
];
