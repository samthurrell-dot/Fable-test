// src/scene.js
// The bulb, its studio and the path tracer that renders them, as one WebGL2 fragment shader.
// Units are centimetres, y is up, the floor is y = 0 and the bulb stands on its contact.
//
// Each frame adds one sample per pixel to two running sums (two render targets):
//   0: light from the soft boxes (the studio)
//   1: light from the filament at its reference colour temperature (REF_K)
// The page mixes them as studio + tint(T) * filament, so the switch and the dimmer change the
// picture at once and never throw away the samples gathered so far.
//
// Glass is a thin shell (outer and inner surfaces), plus solid glass for the stem, the pinch,
// the arbor rod and the bead. Refraction picks one wavelength for the path at its first
// refraction (dispersion), so colour fringes appear where the glass is thick.

export const BULB = {
  R: 4.75,          // globe radius (a G95 globe: 9.5 cm across)
  TH: 0.07,         // glass wall thickness
  Y0: 3.0,          // where the glass neck leaves the screw shell
  YJ: 4.6,          // where the neck meets the globe
  RN0: 1.22,        // neck radius at Y0
  RJ: 2.4,          // neck radius at YJ (on the globe)
};
BULB.YC = BULB.YJ + Math.sqrt(BULB.R * BULB.R - BULB.RJ * BULB.RJ);   // centre of the globe
export const REF_K = 2700;   // the filament layer is gathered at this colour temperature

// the filament: an arc of coiled coil between the two lead wires, held up by two hooks
const FIL_N = 8, FIL_X = 1.45, FIL_Y = 9.35, FIL_RISE = 0.5;
export function filamentPoints() {
  const pts = [];
  for (let i = 0; i <= FIL_N; i++) {
    const s = i / FIL_N, x = -FIL_X + 2 * FIL_X * s, u = x / FIL_X;
    pts.push([x, FIL_Y + FIL_RISE * (1 - u * u), 0.12 * Math.sin(Math.PI * s)]);
  }
  return pts;
}

const glslVec = (v) => `vec3(${v.map((x) => x.toFixed(4)).join(', ')})`;

// the neck's two quadric pieces for each surface (see NQ in the shader); slopes as dr/dy
function neckPieces() {
  const B = BULB, L = B.YJ - B.Y0, h = L / 2, s0 = 0.06, sJ = (B.YC - B.YJ) / B.RJ, out = [];
  for (const off of [0, B.TH]) {
    const r0 = B.RN0 - off, rJ = B.RJ - off, D1 = 2 * r0 * s0, BJ = 2 * rJ * sJ;
    const S = (BJ - D1) / (2 * h), Dd = (r0 * r0 + D1 * h - rJ * rJ + BJ * h) / (h * h);
    const C2 = (S + Dd) / 2, C1 = (S - Dd) / 2;
    out.push([B.Y0, r0 * r0, D1, C1], [B.YJ, rJ * rJ, BJ, C2]);
  }
  return out.map((v) => `vec4(${v.map((x) => x.toFixed(5)).join(', ')})`).join(', ');
}

export function sceneShader(strip = []) {
  const B = BULB, F = filamentPoints();
  // constant arrays (not arrays filled per pixel): the Windows shader compiler turns them into a
  // constant table, where a local array indexed by a loop counter is slow to build and to run
  const filConst = `const vec3 FP[${F.length}] = vec3[](${F.map(glslVec).join(', ')});`;
  const L0 = F[0], L1 = F[F.length - 1], dn = (p, d) => [p[0], p[1] + d, p[2]];
  const W = [
    [[-0.28, 4.45, 0], [-0.28, 5.3, 0], 0.032, 'M_COPPER'], [[0.28, 4.45, 0], [0.28, 5.3, 0], 0.032, 'M_COPPER'],
    [[-0.28, 5.3, 0], [-0.62, 7.2, 0], 0.03, 'M_NICKEL'], [[0.28, 5.3, 0], [0.62, 7.2, 0], 0.03, 'M_NICKEL'],
    [[-0.62, 7.2, 0], dn(L0, -0.02), 0.03, 'M_NICKEL'], [[0.62, 7.2, 0], dn(L1, -0.02), 0.03, 'M_NICKEL'],
    [[0, 8.62, 0], dn(F[2], -0.05), 0.014, 'M_MOLY'], [[0, 8.62, 0], dn(F[F.length - 3], -0.05), 0.014, 'M_MOLY'],
  ];
  const wireDecl = `const vec3 WA[NWIRE] = vec3[](${W.map((w) => glslVec(w[0])).join(', ')});
const vec3 WB[NWIRE] = vec3[](${W.map((w) => glslVec(w[1])).join(', ')});
const float WR[NWIRE] = float[](${W.map((w) => w[2].toFixed(4)).join(', ')});
const int WM[NWIRE] = int[](${W.map((w) => w[3]).join(', ')});`;
  return /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${strip.map((x) => `#define NO_${x.toUpperCase()}
`).join('')}in vec2 vUv;
uniform sampler2D uPrev0, uPrev1;
uniform int uZero;                 // always 0: loops start from it so the compiler cannot unroll them
uniform int uFrame;
uniform float uBlend;              // weight of this sample: 1/n while gathering, larger while moving
uniform vec2 uRes;
uniform vec3 uEye, uFwd, uRight, uUp;
uniform float uTanHalf, uAperture, uFocus;
uniform vec3 uLc[3], uLu[3], uLv[3], uLe[3];   // the soft boxes: centre, half sides, radiance
uniform float uLpick[3];                         // chance of sampling each one
uniform float uFilE;                             // filament radiance at REF_K
uniform vec3 uWB;                                // white balance for wavelengths
uniform int uMaxBounce;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;

#define PI 3.14159265
const float R_OUT = ${B.R.toFixed(4)}, R_IN = ${(B.R - B.TH).toFixed(4)}, TH = ${B.TH.toFixed(4)};
const float YC = ${B.YC.toFixed(4)}, YJ = ${B.YJ.toFixed(4)}, Y0 = ${B.Y0.toFixed(4)};
const float RN0 = ${B.RN0.toFixed(4)}, RJ = ${B.RJ.toFixed(4)};
const float SLOPE_J = ${((B.YC - B.YJ) / B.RJ).toFixed(4)};   // dr/dy of the globe where the neck meets it
const float FIL_R = 0.048;          // filament coil radius
const float COIL_PITCH = 0.028;     // primary coil pitch
const float IOR_A = 1.5046, IOR_B = 4200.0;   // Cauchy fit for soda-lime glass, lambda in nm
const float COVE_R = 180.0;        // radius of the studio cove (the floor's curve)
const vec3 GLASS_SIGMA = vec3(0.030, 0.010, 0.022);   // absorption per cm (a faint green)

// materials
#define M_NONE 0
#define M_FLOOR 1
#define M_GLASS 2
#define M_BRASS 3
#define M_BLACKGLASS 4
#define M_SOLDER 5
#define M_NICKEL 6
#define M_COPPER 7
#define M_MOLY 8
#define M_FIL 9
#define M_LIGHT 10

${filConst}

// ---------------------------------------------------------------- random numbers
uint rs;
uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float rnd() { rs = pcg(rs); return float(rs) / 4294967296.0; }

// ---------------------------------------------------------------- wavelengths
// CIE 1931 colour matching, multi-lobe fit (Wyman, Sloan and Shirley 2013)
float g1(float x, float m, float s1, float s2) { float t = (x - m) / (x < m ? s1 : s2); return exp(-0.5 * t * t); }
vec3 cieXYZ(float l) {
  float x = 1.056 * g1(l, 599.8, 37.9, 31.0) + 0.362 * g1(l, 442.0, 16.0, 26.7) - 0.065 * g1(l, 501.1, 20.4, 26.2);
  float y = 0.821 * g1(l, 568.8, 46.9, 40.5) + 0.286 * g1(l, 530.9, 16.3, 31.1);
  float z = 1.217 * g1(l, 437.0, 11.8, 36.0) + 0.681 * g1(l, 459.0, 26.0, 13.8);
  return vec3(x, y, z);
}
vec3 lambdaRGB(float l) {
  vec3 c = cieXYZ(l);
  return max(vec3(0.0), mat3(3.2406, -0.9689, 0.0557, -1.5372, 1.8758, -0.2040, -0.4986, 0.0415, 1.0570) * c) * uWB;
}

// ---------------------------------------------------------------- shapes
float sphereHit(vec3 ro, vec3 rd, vec3 c, float r, float tmin, out float tfar) {
  vec3 oc = ro - c; float b = dot(oc, rd), h = b * b - (dot(oc, oc) - r * r);
  tfar = -1.0;
  if (h < 0.0) return -1.0;
  h = sqrt(h); tfar = -b + h;
  float t = -b - h;
  return t > tmin ? t : (tfar > tmin ? tfar : -1.0);
}
// capsule a-b of radius r (Inigo Quilez)
float capHit(vec3 ro, vec3 rd, vec3 a, vec3 b, float r) {
  vec3 ba = b - a, oa = ro - a;
  float baba = dot(ba, ba), bard = dot(ba, rd), baoa = dot(ba, oa), rdoa = dot(rd, oa), oaoa = dot(oa, oa);
  float A = baba - bard * bard, B = baba * rdoa - baoa * bard, C = baba * oaoa - baoa * baoa - r * r * baba;
  float h = B * B - A * C;
  if (h >= 0.0) {
    float t = (-B - sqrt(h)) / A, y = baoa + t * bard;
    if (y > 0.0 && y < baba && t > 0.0) return t;
    vec3 oc = (y <= 0.0) ? oa : ro - b;
    B = dot(rd, oc); C = dot(oc, oc) - r * r; h = B * B - C;
    if (h > 0.0) { t = -B - sqrt(h); if (t > 0.0) return t; }
  }
  return -1.0;
}
vec3 capNormal(vec3 p, vec3 a, vec3 b, float r) {
  vec3 ba = b - a, pa = p - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return (pa - h * ba) / r;
}
// ellipsoid centred at c with radii r; the near and far roots
vec2 ellHit(vec3 ro, vec3 rd, vec3 c, vec3 r) {
  vec3 o = (ro - c) / r, d = rd / r;
  float a = dot(d, d), b = dot(o, d), cc = dot(o, o) - 1.0, h = b * b - a * cc;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2((-b - h) / a, (-b + h) / a);
}
// finite cylinder along y with radius r between y0 and y1 (solid, capped); near and far
vec2 cylHit(vec3 ro, vec3 rd, float r, float y0, float y1) {
  float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), c = dot(ro.xz, ro.xz) - r * r;
  float tn = -1e9, tf = 1e9;
  if (a > 1e-9) {
    float h = b * b - a * c; if (h < 0.0) return vec2(-1.0);
    h = sqrt(h); tn = (-b - h) / a; tf = (-b + h) / a;
  } else if (c > 0.0) return vec2(-1.0);
  float ty0 = (y0 - ro.y) / rd.y, ty1 = (y1 - ro.y) / rd.y;
  tn = max(tn, min(ty0, ty1)); tf = min(tf, max(ty0, ty1));
  return tn < tf ? vec2(tn, tf) : vec2(-1.0);
}

// the neck of the glass: a surface of revolution from Y0 to YJ, meeting the globe smoothly. Two
// pieces, each with radius squared quadratic in y (so a ray meets each in a quadratic: exact and
// cheap; a marched curve here made the Windows shader build take over a minute on a first visit).
// NQ[k*2 + j]: surface k (0 outer, 1 inner), piece j (0 lower, 1 upper): (y ref, A, B, C) with
// r^2 = A + B (y - yref) + C (y - yref)^2
const vec4 NQ[4] = vec4[](${neckPieces()});
const float YM = ${(0.5 * (B.Y0 + B.YJ)).toFixed(4)};
float neckHit(vec3 ro, vec3 rd, int k, float tmax) {
  float best = -1.0;
  for (int j = uZero; j < 2; j++) {
    vec4 q = NQ[k * 2 + j];
    float ya = j == 0 ? Y0 : YM, yb = j == 0 ? YM : YJ;
    float u0 = ro.y - q.x;
    float a = dot(rd.xz, rd.xz) - q.w * rd.y * rd.y;
    float b = 2.0 * dot(ro.xz, rd.xz) - q.z * rd.y - 2.0 * q.w * u0 * rd.y;
    float c = dot(ro.xz, ro.xz) - q.y - q.z * u0 - q.w * u0 * u0;
    float h = b * b - 4.0 * a * c;
    if (h < 0.0 || abs(a) < 1e-8) continue;
    h = sqrt(h);
    for (int s = uZero; s < 2; s++) {
      float t = (-b + (s == 0 ? -h : h)) / (2.0 * a);
      float y = ro.y + rd.y * t;
      if (t > 1e-4 && t < tmax && y >= ya && y <= yb && (best < 0.0 || t < best)) best = t;
    }
  }
  return best;
}
vec3 neckNormal(vec3 p, int k) {
  vec4 q = NQ[k * 2 + (p.y < YM ? 0 : 1)];
  return normalize(vec3(p.x, -0.5 * (q.z + 2.0 * q.w * (p.y - q.x)), p.z));
}

// the base: contact, black glass insulator, threaded shell with a rolled rim (signed distance)
float baseSD(vec3 p, out int mat) {
  float rho = length(p.xz), y = p.y, a = atan(p.z, p.x);
  // contact: a low rounded button of solder
  float dc = max(rho - 0.42, abs(y - 0.13) - 0.13) - 0.03;
  // insulator: a frustum of black glass
  float ri = mix(0.8, 1.1, clamp((y - 0.24) / 0.56, 0.0, 1.0));
  float di = max(rho - ri, abs(y - 0.52) - 0.28) - 0.015;
  // shell: rounded thread, faded at both ends, rim at the top
  float f = fract((y - 0.9) / 0.36 + a / (2.0 * PI));
  float th = 0.085 * (0.5 + 0.5 * cos(2.0 * PI * f)) * smoothstep(0.9, 1.05, y) * (1.0 - smoothstep(2.48, 2.62, y));
  float rs_ = 1.28 + th + 0.07 * smoothstep(2.72, 2.84, y);
  float ds = max(rho - rs_, abs(y - 1.89) - 1.11) - 0.012;
  mat = M_BRASS; float d = ds;
  if (di < d) { d = di; mat = M_BLACKGLASS; }
  if (dc < d) { d = dc; mat = M_SOLDER; }
  return d;
}
float baseHit(vec3 ro, vec3 rd, float tmax) {
  vec2 b = cylHit(ro, rd, 1.47, 0.0, 3.02);
  if (b.y < 0.0) return -1.0;
  float t = max(b.x, 0.0), t1 = min(b.y, tmax); int m;
  for (int i = uZero; i < 72; i++) {
    if (t > t1) return -1.0;
    float d = baseSD(ro + rd * t, m);
    if (d < 6e-4) return t;
    t += d * 0.55;
  }
  return -1.0;
}
vec3 baseNormal(vec3 p) {
  // four taps on a tetrahedron, in a loop so the compiler keeps one copy of baseSD
  vec3 n = vec3(0.0); int m;
  for (int i = uZero; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0);
    n += e * baseSD(p + e * 0.0015, m);
  }
  return normalize(n);
}

// the wires: lead-ins (copper inside the pinch, nickel above), molybdenum hooks
const int NWIRE = 8;
// a soft box's diffuser is brightest in the middle and falls off towards its edges
float boxFall(vec3 q, int i) {
  float u = dot(q, uLu[i]) / dot(uLu[i], uLu[i]), v = dot(q, uLv[i]) / dot(uLv[i], uLv[i]);
  return (0.3 + 0.7 * (1.0 - u * u) * (1.0 - v * v * v * v)) * 1.35;
}
${wireDecl}

// ---------------------------------------------------------------- the scene
struct Hit { float t; vec3 n; int mat; int obj; vec3 p; float aux; };
// obj: 1 outer shell, 2 inner shell, 3 stem, 4 pinch, 5 rod, 6 bead (glass); 10+ wires; 20+ filament; 30+ lights
void consider(inout Hit h, float t, vec3 n, int mat, int obj, float aux) { if (t > 0.0 && t < h.t) { h.t = t; h.n = n; h.mat = mat; h.obj = obj; h.aux = aux; } }

Hit intersect(vec3 ro, vec3 rd) {
  Hit h; h.t = 1e9; h.mat = M_NONE; h.obj = 0; h.aux = 0.0;
  // the floor is the bottom of a huge bowl (a seamless studio cove): flat under the bulb, rising
  // gently into a backdrop in every direction, so there is no horizon line
  { vec3 oc = ro - vec3(0.0, COVE_R, 0.0); float b = dot(oc, rd), hh = b * b - (dot(oc, oc) - COVE_R * COVE_R);
    if (hh > 0.0) { float t = -b + sqrt(hh); vec3 p = ro + rd * t; consider(h, t, normalize(vec3(0.0, COVE_R, 0.0) - p), M_FLOOR, 0, 0.0); } }
  // soft boxes (one-sided)
  for (int i = uZero; i < 3; i++) {
    vec3 n = normalize(cross(uLu[i], uLv[i]));
    float dn = dot(rd, n);
    if (dn < 0.0) {
      float t = dot(uLc[i] - ro, n) / dn;
      vec3 q = ro + rd * t - uLc[i];
      if (abs(dot(q, uLu[i])) < dot(uLu[i], uLu[i]) && abs(dot(q, uLv[i])) < dot(uLv[i], uLv[i])) consider(h, t, n, M_LIGHT, 30 + i, boxFall(q, i));
    }
  }
  // the bulb, behind one bounding sphere
  vec3 bc = vec3(0.0, YC * 0.5 + 1.0, 0.0);
  float bt; float bb = sphereHit(ro, rd, vec3(0.0, 7.0, 0.0), 7.2, -1e9, bt);
  if (bt > 0.0) {
    float tf;
    // globe, outer and inner (only above the junction)
    for (int k = uZero; k < 2; k++) {
      float r = k == 0 ? R_OUT : R_IN;
      vec3 oc = ro - vec3(0.0, YC, 0.0); float b = dot(oc, rd), hh = b * b - (dot(oc, oc) - r * r);
      if (hh > 0.0) {
        hh = sqrt(hh);
        for (int s = uZero; s < 2; s++) {
          float t = -b + (s == 0 ? -hh : hh);
          vec3 p = ro + rd * t;
          if (t > 1e-4 && p.y > YJ) { consider(h, t, (p - vec3(0.0, YC, 0.0)) / r, M_GLASS, 1 + k, 0.0); break; }
        }
      }
    }
#ifndef NO_NECK
    // neck, outer and inner
    for (int k = uZero; k < 2; k++) {
      float t = neckHit(ro, rd, k, h.t);
      if (t > 0.0) consider(h, t, neckNormal(ro + rd * t, k), M_GLASS, 1 + k, 0.0);
    }
#endif
    // stem tube (solid glass), pinch, arbor rod, bead
    vec2 c = cylHit(ro, rd, 0.42, Y0 - 0.05, 4.45);
    if (c.y > 1e-4) { float t = c.x > 1e-4 ? c.x : c.y; vec3 p = ro + rd * t; vec3 n = abs(p.y - 4.45) < 1e-3 ? vec3(0, 1, 0) : abs(p.y - (Y0 - 0.05)) < 1e-3 ? vec3(0, -1, 0) : vec3(p.x, 0.0, p.z) / 0.42; consider(h, t, n, M_GLASS, 3, 0.0); }
    vec3 pc = vec3(0.0, 4.88, 0.0), pr = vec3(0.64, 0.56, 0.2);
    vec2 e = ellHit(ro, rd, pc, pr);
    if (e.y > 1e-4) { float t = e.x > 1e-4 ? e.x : e.y; vec3 p = ro + rd * t; consider(h, t, normalize((p - pc) / (pr * pr)), M_GLASS, 4, 0.0); }
    float tr = capHit(ro, rd, vec3(0.0, 5.38, 0.0), vec3(0.0, 8.45, 0.0), 0.062);
    if (tr > 1e-4) consider(h, tr, capNormal(ro + rd * tr, vec3(0.0, 5.38, 0.0), vec3(0.0, 8.45, 0.0), 0.062), M_GLASS, 5, 0.0);
    float tb2; float tb = sphereHit(ro, rd, vec3(0.0, 8.62, 0.0), 0.17, 1e-4, tb2);
    if (tb > 0.0) consider(h, tb, (ro + rd * tb - vec3(0.0, 8.62, 0.0)) / 0.17, M_GLASS, 6, 0.0);
    // wires
    for (int i = uZero; i < NWIRE; i++) {
      float t = capHit(ro, rd, WA[i], WB[i], WR[i]);
      if (t > 1e-4 && t < h.t) consider(h, t, capNormal(ro + rd * t, WA[i], WB[i], WR[i]), WM[i], 10 + i, 0.0);
    }
#ifndef NO_FIL
    // filament
    for (int i = uZero; i < ${F.length - 1}; i++) {
      float t = capHit(ro, rd, FP[i], FP[i + 1], FIL_R);
      if (t > 1e-4 && t < h.t) {
        vec3 p = ro + rd * t, ax = normalize(FP[i + 1] - FP[i]);
        vec3 n = capNormal(p, FP[i], FP[i + 1], FIL_R);
        // the coil: angle round the axis against distance along it
        vec3 t1 = normalize(cross(ax, vec3(0.0, 0.0, 1.0) + 1e-3)), t2 = cross(ax, t1);
        float s = dot(p - FP[i], ax) + float(i) * length(FP[1] - FP[0]);
        float ang = atan(dot(n, t2), dot(n, t1));
        float coil = 0.5 + 0.5 * sin(ang - s * 2.0 * PI / COIL_PITCH);
        float coil2 = 0.5 + 0.5 * sin(s * 2.0 * PI / (COIL_PITCH * 9.0));
        // bumps in the normal where the wire turns, so the coil shows when it is cold too
        n = normalize(n + ax * (coil - 0.5) * 0.9);
        consider(h, t, n, M_FIL, 20 + i, mix(0.35, 1.0, coil) * mix(0.75, 1.0, coil2));
      }
    }
#endif
#ifndef NO_BASE
    // base
    float tB = baseHit(ro, rd, h.t);
    if (tB > 0.0) { vec3 p = ro + rd * tB; int m; baseSD(p, m); consider(h, tB, baseNormal(p), m, 40, 0.0); }
#endif
  }
  h.p = ro + rd * h.t;
  return h;
}

// shadow rays. glassClear: glass lets the ray through (for the filament); returns transmittance
float occlusion(vec3 ro, vec3 rd, float tmax, bool glassClear) {
  float T = 1.0;
  // the base (a plain cylinder is close enough for a shadow)
  vec2 c = cylHit(ro, rd, 1.34, 0.0, 3.0);
  if (c.y > 1e-3 && c.x < tmax) return 0.0;
  for (int i = uZero; i < 6; i++) { float t = capHit(ro, rd, WA[i], WB[i], WR[i]); if (t > 1e-3 && t < tmax) return 0.0; }
  // glass: every crossing loses a little to reflection
  float tf;
  float tg = sphereHit(ro, rd, vec3(0.0, YC, 0.0), R_OUT, 1e-3, tf);
  bool crosses = false;
  if (tg > 0.0 && tg < tmax && (ro + rd * tg).y > YJ) crosses = true;
  if (!crosses) { vec2 nb = cylHit(ro, rd, 0.5 * (RN0 + RJ) + 0.1, Y0, YJ); crosses = nb.y > 1e-3 && nb.x < tmax; }
  if (crosses) { if (!glassClear) return 0.0; T *= 0.84; }
  if (glassClear) {
    vec2 e = ellHit(ro, rd, vec3(0.0, 4.88, 0.0), vec3(0.64, 0.56, 0.2));
    if (e.y > 1e-3 && e.x < tmax) T *= 0.75;
    vec2 s = cylHit(ro, rd, 0.42, Y0 - 0.05, 4.45);
    if (s.y > 1e-3 && s.x < tmax) T *= 0.8;
  }
  return T;
}

// ---------------------------------------------------------------- materials
float fresnel(float cosi, float eta) {
  float c = abs(cosi), g2 = eta * eta - 1.0 + c * c;
  if (g2 < 0.0) return 1.0;
  float g = sqrt(g2), a = (g - c) / (g + c), b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
  return 0.5 * a * a * (1.0 + b * b);
}
vec3 cosDir(vec3 n) {
  float u = rnd(), v = rnd(), r = sqrt(u), a = 2.0 * PI * v;
  vec3 t = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0))), b = cross(n, t);
  return normalize(t * r * cos(a) + b * r * sin(a) + n * sqrt(1.0 - u));
}
// a GGX microfacet normal around n (visible normals would be better; this is enough here)
vec3 ggxN(vec3 n, float rough) {
  float a = rough * rough, u = rnd(), v = rnd();
  float ct = sqrt((1.0 - u) / (1.0 + (a * a - 1.0) * u)), st = sqrt(1.0 - ct * ct), ph = 2.0 * PI * v;
  vec3 t = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0))), b = cross(n, t);
  return normalize(t * st * cos(ph) + b * st * sin(ph) + n * ct);
}
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }

// radiance of the soft boxes straight along a ray (no shadow test: used for mirror reflections)
vec3 boxesAlong(vec3 ro, vec3 rd) {
  vec3 L = vec3(0.0); float best = 1e9;
  for (int i = uZero; i < 3; i++) {
    vec3 n = normalize(cross(uLu[i], uLv[i]));
    float dn = dot(rd, n);
    if (dn < 0.0) {
      float t = dot(uLc[i] - ro, n) / dn;
      vec3 q = ro + rd * t - uLc[i];
      if (t > 0.0 && t < best && abs(dot(q, uLu[i])) < dot(uLu[i], uLu[i]) && abs(dot(q, uLv[i])) < dot(uLv[i], uLv[i])) { best = t; L = uLe[i] * boxFall(q, i); }
    }
  }
  return L;
}

// the far studio: near black, with a soft lighter wash on the backdrop behind the bulb
vec3 studioEnv(vec3 d) {
  float wash = exp(-pow(acos(clamp(dot(d, normalize(vec3(-0.35, 0.12, -1.0))), -1.0, 1.0)) / 0.5, 2.0));
  return vec3(0.0035, 0.0034, 0.0032) * (0.5 + 0.5 * max(d.y, 0.0)) + vec3(0.050, 0.047, 0.043) * wash;
}

// ---------------------------------------------------------------- light sampling
// one soft box, chosen by uLpick; returns radiance * geometry / pdf toward it, from p with normal n
vec3 sampleBox(vec3 p, vec3 n) {
  float u = rnd(); int i = u < uLpick[0] ? 0 : u < uLpick[0] + uLpick[1] ? 1 : 2;
  float pk = uLpick[i];
  vec3 qo = uLu[i] * (rnd() * 2.0 - 1.0) + uLv[i] * (rnd() * 2.0 - 1.0);
  float fall = boxFall(qo, i);
  vec3 q = uLc[i] + qo;
  vec3 d = q - p; float L2 = dot(d, d), L = sqrt(L2); d /= L;
  vec3 ln = normalize(cross(uLu[i], uLv[i]));
  float cl = -dot(ln, d), cs = dot(n, d);
  if (cl <= 0.0 || cs <= 0.0) return vec3(0.0);
  if (occlusion(p, d, L - 1e-2, false) <= 0.0) return vec3(0.0);
  float area = 4.0 * length(uLu[i]) * length(uLv[i]);
  return uLe[i] * fall * cs * cl * area / (L2 * pk);
}
// the filament as a chain of thin glowing tubes; returns irradiance-like term (radiance 1 at REF_K)
float sampleFil(vec3 p, vec3 n) {
  int i = int(rnd() * ${(F.length - 1).toFixed(1)});
  vec3 a = FP[i], b = FP[i + 1], q = mix(a, b, rnd());
  vec3 d = q - p; float L2 = dot(d, d), L = sqrt(L2); d /= L;
  float cs = dot(n, d);
  if (cs <= 0.0) return 0.0;
  vec3 ax = b - a; float len = length(ax); ax /= len;
  float proj = 2.0 * FIL_R * len * sqrt(max(0.0, 1.0 - pow(dot(ax, d), 2.0)));   // projected area of the tube
  float T = occlusion(p, d, L - FIL_R * 1.5, true);
  return T * cs * proj * ${(F.length - 1).toFixed(1)} * 0.72 / L2;   // 0.72: mean brightness of the coil pattern
}

// ---------------------------------------------------------------- the path
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  rs = pcg(uint(px.x) * 1973u + uint(px.y) * 9277u + uint(uFrame) * 26699u) | 1u;
  // camera ray with a thin lens
  vec2 jit = vec2(rnd(), rnd()) - 0.5;
  vec2 ndc = ((gl_FragCoord.xy + jit) / uRes) * 2.0 - 1.0;
  vec3 dir = normalize(uFwd + uRight * ndc.x * uTanHalf * uRes.x / uRes.y + uUp * ndc.y * uTanHalf);
  vec3 focal = uEye + dir * (uFocus / dot(dir, uFwd));
  float la = 2.0 * PI * rnd(), lr = uAperture * sqrt(rnd());
  vec3 ro = uEye + (uRight * cos(la) + uUp * sin(la)) * lr;
  vec3 rd = normalize(focal - ro);

  vec3 studio = vec3(0.0), fil = vec3(0.0);
  vec3 thr = vec3(1.0);
  bool neeDone = false;     // the last rough vertex already sampled the lights
  bool specSince = false;   // a glass event since that vertex
  float lambda = -1.0;      // the path's wavelength, picked at its first refraction
  bool mirrorBoxes = false; // the soft boxes along this path's last glass mirror were already counted
  float filCap = uFilE * 1.2;
  for (int bounce = uZero; bounce < uMaxBounce; bounce++) {
    Hit h = intersect(ro, rd);
    if (h.mat == M_NONE) { studio += thr * studioEnv(rd); break; }
    vec3 p = h.p, n = h.n;
    bool front = dot(n, rd) < 0.0;
    vec3 nf = front ? n : -n;
    if (h.mat == M_LIGHT) {
      if ((!neeDone || specSince) && !(mirrorBoxes && lambda < 0.0)) studio += thr * uLe[h.obj - 30] * h.aux;
      break;
    }
    if (h.mat == M_FIL) {
      if (!neeDone) fil += min(thr * uFilE * h.aux, vec3(filCap));
      // a cold filament is grey tungsten: reflect a little and stop
      thr *= 0.35; ro = p + nf * 1e-3; rd = reflect(rd, ggxN(nf, 0.35));
      neeDone = false;
      if (dot(rd, nf) <= 0.0) break;
      continue;
    }
    if (h.mat != M_GLASS) mirrorBoxes = false;
    if (bounce > 0 && h.mat != M_GLASS) filCap = uFilE * 0.025;   // the filament seen after a rough bounce: cap rare bright paths
    if (h.mat == M_GLASS) {
      // which way through the glass: on the inner wall of the shell (obj 2) the outward normal faces
      // the hollow, so meeting it from the front means leaving the glass
      bool entering = front != (h.obj == 2);
      // absorption over the stretch just travelled inside the glass
      if (!entering) thr *= exp(-GLASS_SIGMA * h.t);
      float eta = 1.0;
      float ior = lambda > 0.0 ? IOR_A + IOR_B / (lambda * lambda) : 1.517;
#ifndef NO_DUST
      // faint dust and a mould seam on the outside of the globe
      if (h.obj == 1 && front && p.y > YJ) {
        vec3 q = normalize(p - vec3(0.0, YC, 0.0));
        float dust = step(0.9965, hash12(floor(vec2(atan(q.z, q.x) * 160.0, q.y * 80.0))));
        if (dust > 0.0 && hash12(floor(vec2(atan(q.z, q.x) * 160.0, q.y * 80.0)) + 7.1) < 0.35) {
          thr *= vec3(0.6, 0.58, 0.55); ro = p + nf * 1e-3; rd = cosDir(nf); neeDone = false; specSince = false;
          continue;
        }
        float seam = exp(-pow(atan(q.z, q.x) - 2.2, 2.0) * 9000.0);
        nf = normalize(nf + vec3(-q.z, 0.0, q.x) * seam * 0.25);
      }
#endif
      eta = entering ? 1.0 / ior : ior;
      float ci = -dot(rd, nf);
      float F = fresnel(ci, entering ? ior : 1.0 / ior);
      // the soft boxes seen in the glass: looked up along the mirror direction every time, so their
      // reflections are clean; a reflected path that later meets a soft box is then not counted again
      if (lambda < 0.0) studio += thr * F * boxesAlong(p + nf * 1e-3, reflect(rd, nf));
      if (rnd() < F) { rd = reflect(rd, nf); ro = p + nf * 1e-3; mirrorBoxes = true; }
      else {
        if (lambda < 0.0 && h.obj >= 3) {
          filCap = uFilE * 0.25;
          // thick glass (stem, pinch, rod, bead): pick the path's wavelength now and weight it so the spectrum averages to white
          lambda = 380.0 + 340.0 * rnd();
          thr *= lambdaRGB(lambda);
          ior = IOR_A + IOR_B / (lambda * lambda);
          eta = entering ? 1.0 / ior : ior;
        }
        vec3 t = refract(rd, nf, eta);
        if (dot(t, t) == 0.0) { rd = reflect(rd, nf); ro = p + nf * 1e-3; }
        else { rd = t; ro = p - nf * 1e-3; mirrorBoxes = false; }
      }
      specSince = true;
      continue;
    }
    if (h.mat == M_FLOOR) {
      // dark slate with a clear finish: a sharp-ish coat over a near-black, slightly mottled base
      float mott = vnoise(p.xz * 0.9) * 0.6 + vnoise(p.xz * 4.0) * 0.4;
      vec3 alb = vec3(0.075, 0.068, 0.062) * (0.8 + 0.4 * mott);
      float rough = 0.09 + 0.06 * vnoise(p.xz * 2.3);
      float F = fresnel(-dot(rd, nf), 1.5) * 1.6;
      if (rnd() < max(F, 0.08)) {
        vec3 m = ggxN(nf, rough); rd = reflect(rd, m);
        if (dot(rd, nf) <= 0.0) break;
        thr *= min(F, 1.0) / max(F, 0.08);
        ro = p + nf * 1e-3; neeDone = false; specSince = false;
        continue;
      }
      thr *= alb / (1.0 - max(F, 0.08)) * (1.0 - min(F, 1.0));
      studio += thr * sampleBox(p + nf * 1e-3, nf) / PI;
      fil += thr * uFilE * sampleFil(p + nf * 1e-3, nf) / PI;
      neeDone = true; specSince = false;
      ro = p + nf * 1e-3; rd = cosDir(nf);
      continue;
    }
    // metals and the black glass: glossy reflection only
    vec3 f0; float rough;
    if (h.mat == M_BRASS) { f0 = vec3(0.78, 0.62, 0.36); rough = 0.22 + 0.1 * vnoise(vec2(atan(p.z, p.x) * 6.0, p.y * 30.0)); }
    else if (h.mat == M_BLACKGLASS) { f0 = vec3(fresnel(-dot(rd, nf), 1.55)); rough = 0.06; }
    else if (h.mat == M_SOLDER) { f0 = vec3(0.62, 0.62, 0.6); rough = 0.3; }
    else if (h.mat == M_COPPER) { f0 = vec3(0.86, 0.5, 0.33); rough = 0.2; }
    else if (h.mat == M_MOLY) { f0 = vec3(0.55, 0.55, 0.56); rough = 0.25; }
    else { f0 = vec3(0.66, 0.64, 0.6); rough = 0.2; }
    vec3 m = ggxN(nf, rough);
    float c = max(0.0, dot(-rd, m));
    thr *= h.mat == M_BLACKGLASS ? f0 : f0 + (1.0 - f0) * pow(1.0 - c, 5.0);
    rd = reflect(rd, m); ro = p + nf * 1e-3;
    if (dot(rd, nf) <= 0.0) break;
    neeDone = false; specSince = false;
    // Russian roulette after a few bounces
    if (bounce > 4) { float q = max(thr.r, max(thr.g, thr.b)); if (rnd() > q) break; thr /= q; }
  }
  // tame the rare very bright path so it cannot leave a lasting speck
  studio = min(studio, vec3(24.0)); fil = min(fil, vec3(uFilE * 1.2));
  if (any(isnan(studio)) || any(isinf(studio))) studio = vec3(0.0);
  if (any(isnan(fil)) || any(isinf(fil))) fil = vec3(0.0);
  vec4 p0 = texelFetch(uPrev0, px, 0), p1 = texelFetch(uPrev1, px, 0);
  o0 = vec4(mix(p0.rgb, studio, uBlend), 1.0);
  o1 = vec4(mix(p1.rgb, fil, uBlend), 1.0);
}`;
}
