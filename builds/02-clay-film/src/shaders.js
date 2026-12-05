// src/shaders.js
// The clay and the set as signed distance fields, lit by one desk lamp.
//
// Passes:
//   SET    drawn a few times at load with jitter and added up: the mat, the desk, the tools,
//          the spare clay. Writes the lamp's light (rgb) + depth, and the room's light, apart,
//          so the moving clay can later shade only the lamp's part.
//   CLAY   once per picture (12 a second), in slices across several screen frames: marches the
//          clay where its bounding sphere is, and casts its shadow and contact dark onto the set.
//   DOF    lens blur from depth, at half size.
//   FINAL  tone, grain, flicker, vignette. Then the finished picture is held on screen.
import { TEAPOT } from './film.js';

const f = (x) => x.toFixed(4);

export const QUAD_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUV;
void main() { vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const COMMON = /* glsl */ `
precision highp float;
#define PI 3.14159265
uniform int uZero;           // always 0; loops start from it so the compiler keeps them as loops
#define ZERO uZero
uniform vec3 uEye, uFwd, uRight, uUp;
uniform float uTan, uAspect;
uniform vec2 uJitter, uRes;
uniform vec3 uLamp, uLampDir;

const vec3 ORANGE = vec3(0.62, 0.17, 0.045);
const vec3 CREAM  = vec3(0.80, 0.66, 0.44);
const vec3 TEALC  = vec3(0.025, 0.20, 0.22);
const vec3 BLACKC = vec3(0.018, 0.016, 0.015);
const vec3 BROWNC = vec3(0.24, 0.085, 0.03);
const vec3 LAMP_COL = vec3(1.0, 0.80, 0.58) * 2300.0;
const vec3 SKY = vec3(0.16, 0.19, 0.25);
const vec3 BOUNCE = vec3(0.05, 0.11, 0.08);

vec2 r2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = ZERO; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
// distance to the nearest crack line: F2 - F1 of a cell pattern
float cells(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int z = -1 + ZERO; z <= 1; z++) for (int y = -1 + ZERO; y <= 1; y++) for (int x = -1 + ZERO; x <= 1; x++) {
    vec3 g = vec3(x, y, z); vec3 o = hash33(i + g); float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}
float smax(float a, float b, float k) { float h = clamp(0.5 - 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) + k * h * (1.0 - h); }
float sdEll(vec3 p, vec3 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-5); }
float sdCap(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdRCyl(vec3 p, float r, float h, float rr) { vec2 d = vec2(length(p.xz) - r + rr, abs(p.y) - h + rr); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - rr; }
float sdBox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
// round cone from a (radius r1) to b (radius r2)
float sdRCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a; float l2 = dot(ba, ba); if (l2 < 1e-8) return length(p - a) - max(r1, r2);
  float rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1.0 / l2;
  vec3 pa = p - a; float y = dot(pa, ba), z = y - l2; vec3 xv = pa * l2 - ba * y; float x2 = dot(xv, xv), y2 = y * y * l2, z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
vec3 rayDir(vec2 uv) {
  vec2 s = (uv * 2.0 - 1.0) * vec2(uTan * uAspect, uTan);
  return normalize(uFwd + uRight * s.x + uUp * s.y);
}
float ggx(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(v + l); float a = rough * rough, a2 = a * a;
  float nh = max(dot(n, h), 0.0), nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 1e-3);
  float dd = nh * nh * (a2 - 1.0) + 1.0; float D = a2 / (PI * dd * dd);
  float k = (rough + 1.0) * (rough + 1.0) / 8.0; float G = nl / (nl * (1.0 - k) + k) * nv / (nv * (1.0 - k) + k);
  return D * G / (4.0 * nv) ;
}
// a desk lamp's pool: full light in the middle of the set, falling away towards the edges
float lampSpot(vec3 L) { float c = dot(-L, uLampDir); return smoothstep(0.80, 0.985, c) * (0.75 + 0.25 * smoothstep(0.96, 0.995, c)); }

// ---- the hand: detail that sits on the surface, in the clay's own coordinates
uniform float uSeed;   // changes when the hand touches the clay
uniform float uPic;    // changes every picture: the surface "boils" a little
// fingerprints: whorls of ridges where a fingertip pressed
float prints(vec3 q, vec3 n) {
  vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), t2 = cross(n, t1);
  float s = 0.0;
  for (int i = ZERO; i < 5; i++) {
    vec3 hc = hash33(vec3(uSeed * 1.37 + float(i) * 7.1, float(i) * 3.3, uSeed * 0.21));
    vec3 c = (hc - 0.5) * vec3(4.0, 2.6, 3.2);
    vec3 o = q - c;
    float w = exp(-dot(o, o) * 5.0);
    if (w < 0.02) continue;
    vec2 l = vec2(dot(o, t1), dot(o, t2));
    l = r2(l, hc.x * 6.28) * vec2(1.0, 1.35);
    l += 0.035 * sin(l.yx * 13.0 + hc.yz * 6.0);
    // fine ridges that break and fork, and fade towards the edge of the pad
    float br = smoothstep(0.25, 0.6, vnoise(vec3(l * 22.0, hc.x * 9.0)));
    s += w * w * br * sin(length(l) * 135.0 + hc.z * 6.28);
  }
  return s;
}
// tool marks: the wire loop drags fine parallel grooves in short strokes
float toolMarks(vec3 q) {
  vec3 h = hash33(vec3(floor(uSeed / 3.0), 2.0, 5.0));
  vec3 d = normalize(h - 0.5 + vec3(0.0, 0.0, 0.01));
  float band = smoothstep(0.62, 0.78, vnoise(q * 0.8 + h * 9.0));
  return band * (0.5 + 0.5 * sin(dot(q, d) * 48.0 + 3.0 * vnoise(q * 3.0)));
}
`;

// ------------------------------------------------------------------ the clay
const CLAY = /* glsl */ `
uniform vec4 uP[6];
uniform int uShape;
uniform vec4 uBound;   // bounding sphere of the clay this picture

const vec4 MAIN = vec4(1, 0, 0, 0), BLACKM = vec4(0, 1, 0, 0), TEALM = vec4(0, 0, 1, 0), BROWNM = vec4(0, 0, 0, 1);
float D; vec4 gM; vec3 gQ; float gCrease; float gCot;

// smooth union that also carries which clay it is and where on the clay we are
void add(float d, vec4 m, vec3 q, float k) {
  if (k <= 0.0) { if (d < D) { D = d; gM = m; gQ = q; } return; }
  float h = clamp(0.5 + 0.5 * (d - D) / k, 0.0, 1.0);
  gCrease = max(gCrease, 4.0 * h * (1.0 - h) * smoothstep(k, 0.0, abs(d - D)));
  gM = mix(m, gM, h); gQ = mix(q, gQ, h);
  D = mix(d, D, h) - k * h * (1.0 - h);
}

void sBall(vec3 p) {
  vec3 q = p - uP[0].xyz; q.xz = r2(q.xz, uP[0].w); q.xy = r2(q.xy, uP[1].w);
  add(sdEll(q, uP[1].xyz), MAIN, q, 0.0);
}

// a coil rolled from the lump; its tail winds up into a shell, its head bends up
void sCoil(vec3 p) {
  vec3 q = p - vec3(uP[0].x, 0.0, uP[0].y); q.xz = r2(q.xz, uP[0].z);
  float w = uP[1].x, s = uP[1].y, wind = uP[1].z, L = uP[1].w;
  float lift = uP[2].x, stalks = uP[2].y, wig = uP[2].z, roll = uP[2].w, rIn = uP[3].w;
  float R0 = rIn + s * wind / (2.0 * PI);
  float S = R0 * wind - s * wind * wind / (4.0 * PI);
  float B = S, E = L;
  float neck = min(1.35, max(E - B, 0.0)), K = E - neck, th = lift * 1.2;
  vec3 Kp = vec3(K, w, 0.0), H = Kp + neck * vec3(cos(th), sin(th), 0.0);
  // the foot along the mat
  {
    float len = max(K - B, 0.0);
    float h = len > 1e-4 ? clamp((q.x - B) / len, 0.0, 1.0) : 0.0;
    vec3 c = vec3(B + len * h, w, 0.0), o = q - c, ot = o;
    // a snail's foot is a little flat, but round where it runs into the shell (no step there)
    float fl = 0.18 * lift * smoothstep(0.0, 1.6, q.x - B);
    o.y /= 1.0 - fl;
    // (the marble uses the unflattened place, the same frame as the shell's, so no seam where they meet)
    add((length(o) - w) * (1.0 - fl), MAIN, vec3((B + len * h) * 0.55, r2(ot.yz, roll)), 0.0);
  }
  if (neck > 1e-3) {
    vec3 ba = H - Kp; float h = clamp(dot(q - Kp, ba) / dot(ba, ba), 0.0, 1.0); vec3 o = q - Kp - ba * h;
    add(length(o) - w, MAIN, vec3((K + neck * h) * 0.55, r2(o.yz, roll)), 0.1);
    add(length(q - H) - w * (1.0 + 0.14 * lift), MAIN, vec3(E * 0.55, r2((q - H).yz, roll)), 0.25);
  }
  if (stalks > 0.01) for (int i = ZERO; i < 2; i++) {
    float sd = i == 0 ? -1.0 : 1.0;
    vec3 base = H + vec3(0.12, 0.42 * w, sd * 0.24);
    vec3 dir = normalize(vec3(0.55 + 0.25 * wig * sd, 1.0, sd * 0.42));
    vec3 tip = base + dir * 1.0 * stalks;
    add(sdCap(q, base, tip, 0.075 + 0.02 * (1.0 - stalks)), MAIN, q * 0.8, 0.12);
    add(length(q - tip) - 0.125 * stalks, BLACKM, q * 3.0, 0.03);
  }
  // the shell: a spiral in the upright plane, outer turn first, tapering to the tail end
  if (wind > 0.01) {
    vec3 C = vec3(B, w + R0, 0.0), v = q - C;
    float rho = length(v.xy);
    float ph0 = atan(-v.x, -v.y); if (ph0 < 0.0) ph0 += 2.0 * PI;
    // the round start of the outer turn, where it rises off the foot: past this point the spiral's
    // angle wraps round, and without the cap the distance would jump there (a hairline crack)
    vec3 P0 = C - vec3(0.0, R0, 0.0);
    float best = length(q - P0) - w; vec3 bq = vec3(S * 0.55, r2(vec2(q.y - P0.y, q.z), roll));
    for (int k = ZERO; k < 3; k++) {
      float ph = ph0 + 2.0 * PI * float(k);
      if (ph > wind) break;
      float r = R0 - s * ph / (2.0 * PI);
      float fr = ph / wind;
      float wt = w * (1.0 - 0.55 * fr * fr);
      float d = length(vec2(rho - r, v.z)) - wt;
      // (r - rho: at the bottom of the shell this frame matches the foot's, so the marble runs on without a seam)
      if (d < best) { best = d; float u = S - (R0 * ph - s * ph * ph / (4.0 * PI)); bq = vec3(u * 0.55, r2(vec2(r - rho, v.z), roll)); }
    }
    float r1 = R0 - s * wind / (2.0 * PI);
    vec3 Pe = C + r1 * vec3(-sin(wind), -cos(wind), 0.0);
    float de = length(q - Pe) - w * 0.45;
    if (de < best) { best = de; bq = vec3(0.0, (q - Pe).yz); }
    // (a wide smooth join: the thumb smoothed the coil where the shell starts)
    add(best, MAIN, bq, 0.4);
  }
  gCrease = 0.0;   // one rolled coil: its joins are not bends, so no cracks there
  // pressed back into a lump
  float sm = uP[0].w;
  if (sm > 0.0) { vec3 lq = p - uP[3].xyz; D = mix(D, sdEll(lq, uP[4].xyz), sm); gQ = mix(gQ, lq, sm); gM = mix(gM, MAIN, sm); }
}

void sSplit(vec3 p) {
  vec3 qa = p - uP[0].xyz, qb = p - uP[2].xyz;
  add(sdEll(qa, uP[1].xyz), MAIN, qa, 0.0);
  // while the two halves are still one lump they share one pattern; as they part, the second
  // half's marble drifts to its own, so the colours do not jump at the first pull
  float sep = smoothstep(0.0, 2.5, length(uP[0].xyz - uP[2].xyz));
  add(sdEll(qb, uP[3].xyz), MAIN, qb + vec3(3.1, 0.0, 1.7) * sep, max(uP[0].w, 0.0));
}

#define TP_PIVOT ${f(TEAPOT.pivot)}
#define TP_TIP vec3(${f(TEAPOT.tip[0])}, ${f(TEAPOT.tip[1])}, 0.0)
#define TP_CUPH ${f(TEAPOT.cupH)}
void sTea(vec3 p) {
  float g = uP[0].w, bR = uP[2].x * 0.95, cR = uP[2].y;
  vec3 q = p - vec3(uP[0].x, 0.0, uP[0].y); q.xz = r2(q.xz, uP[0].z);
  vec2 pv = vec2(TP_PIVOT * bR, 0.0); q.xy = r2(q.xy - pv, uP[1].w) + pv;    // tipped forward over its front edge
  vec3 br = mix(vec3(uP[2].x), vec3(1.22, 0.9, 1.22) * bR, g);
  add(sdEll(q - vec3(0.0, br.y, 0.0), br), MAIN, q, 0.0);
  // a flat foot pressed onto the mat: the pot tips over the foot's front edge, so it stays on the mat
  float gf = smoothstep(0.2, 0.7, g);
  if (gf > 0.0) add(sdRCyl(q - vec3(0.0, 0.12 * bR, 0.0), TP_PIVOT * bR * gf, 0.12 * bR, 0.04 * bR), MAIN, q, 0.18 * bR);
  float gs = smoothstep(0.1, 0.65, g);
  if (gs > 0.0) {
    vec3 s0 = vec3(0.86, 0.66, 0.0) * bR, s1 = mix(s0, vec3(1.45, 1.12, 0.0) * bR, gs), s2 = mix(s0, TP_TIP * bR, gs);
    add(sdRCone(q, s0, s1, 0.36 * bR, 0.22 * bR), MAIN, q, 0.24 * bR);
    add(sdRCone(q, s1, s2, 0.22 * bR, 0.13 * bR), MAIN, q, 0.08);
    D = smax(D, -(length(q - s2) - 0.075 * bR * gs), 0.03);
  }
  float gh = smoothstep(0.3, 0.85, g);
  if (gh > 0.0) {
    vec3 hq = q - vec3(-1.16 * bR, 0.95 * bR, 0.0);
    float tor = length(vec2(length(hq.xy) - 0.48 * bR, hq.z)) - 0.13 * bR * gh;
    add(max(tor, hq.x - 0.12 * bR), MAIN, q + vec3(0.0, 0.0, 2.0), 0.12 * bR);
  }
  float gl = smoothstep(0.55, 1.0, g);
  if (gl > 0.0) {
    vec3 lq = q - vec3(0.0, br.y * 2.0 - 0.04, 0.0);
    add(sdRCyl(lq, 0.6 * bR, 0.1 * gl, 0.05 * gl), TEALM, q, 0.06);
    add(length(lq - vec3(0.0, 0.25 * gl, 0.0)) - 0.17 * bR * gl, TEALM, q, 0.06);
    D = smax(D, -(length(vec2(length(lq.xz) - 0.6 * bR, lq.y + 0.03)) - 0.03 * gl), 0.02);
  }
  // the cup: a small lump with a thumb pressed into it
  vec3 cq = p - vec3(uP[1].x, 0.0, uP[1].y); float cg = uP[1].z;
  float hgt = TP_CUPH * cR, ro = 0.98 * cR;
  float dS = length(cq - vec3(0.0, cR, 0.0)) - cR;
  float dC = sdRCyl(cq - vec3(0.0, hgt * 0.5, 0.0), ro, hgt * 0.5, 0.12);
  float y0 = 0.22 * cR, y1 = hgt + 0.6;
  float dIn = sdRCyl(cq - vec3(0.0, (y0 + y1) * 0.5, 0.0), ro - 0.17, (y1 - y0) * 0.5, 0.1);
  dC = smax(dC, -dIn, 0.05);
  add(mix(dS, dC, cg), MAIN, cq + vec3(4.0, 0.0, 1.0), 0.0);
  if (cg > 0.5) {
    vec3 hq = cq - vec3(ro + 0.12, hgt * 0.5, 0.0);
    float k = (cg - 0.5) * 2.0;
    add(max(length(vec2(length(hq.xy) - 0.2, hq.z)) - 0.06 * k, -hq.x), MAIN, cq + vec3(4.0, 0.0, 1.0), 0.05);
  }
  // tea: a thin twisted coil from the spout down into the cup, and a pool in the cup
  float pour = uP[2].z;
  if (pour > 0.0) {
    vec3 a = uP[3].xyz, b = vec3(uP[1].x, hgt - 0.08, uP[1].y);
    vec3 e = mix(a, b, pour);
    vec3 pw = p + vec3(0.025 * sin(p.y * 11.0 + uPic), 0.0, 0.025 * cos(p.y * 9.0 + uPic * 1.3));
    add(sdCap(pw, a, e, 0.07), BROWNM, p * 2.0, 0.03);
    add(sdRCyl(cq - vec3(0.0, y0 + 0.05 + 0.25 * pour, 0.0), ro - 0.16, 0.05, 0.04), BROWNM, p * 2.0, 0.02);
  }
}

void sWhale(vec3 p) {
  vec3 q = p - uP[0].xyz; q.xz = r2(q.xz, uP[0].w); q.xy = r2(q.xy, -uP[1].x);
  float g = uP[1].y, flap = uP[1].z, L = uP[1].w, Rw = uP[2].x, lR = uP[2].y;
  vec3 br = mix(vec3(lR), vec3(0.42 * L, Rw, Rw * 0.95), g);
  add(sdEll(q - vec3(0.06 * L * g, 0.0, 0.0), br), MAIN, q, 0.0);
  if (g > 0.05) {
    vec3 t0 = vec3(-0.18 * L, 0.05 * Rw, 0.0), t1 = mix(t0, vec3(-0.62 * L, 0.22 * Rw, 0.0), g);
    add(sdRCone(q, t0, t1, 0.72 * Rw, 0.16 * Rw), MAIN, q, 0.35 * Rw);
    vec3 fq = q - t1; fq.xy = r2(fq.xy, -flap * g);
    for (int i = ZERO; i < 2; i++) {
      float sd = i == 0 ? -1.0 : 1.0;
      vec3 fl = fq - vec3(-0.1 * L, 0.0, sd * 0.2 * L) * g; fl.xz = r2(fl.xz, sd * 0.55);
      add(sdEll(fl, vec3(0.12 * L, 0.075 * Rw, 0.24 * L) * g + 0.002), MAIN, q, 0.12);
      vec3 fp = q - vec3(0.13 * L, -0.55 * Rw, sd * 0.8 * Rw); fp.xy = r2(fp.xy, 0.45); fp.yz = r2(fp.yz, sd * 0.6);
      add(sdEll(fp, vec3(0.32, 0.08, 0.55) * Rw * g + 0.002), MAIN, q, 0.1);
      add(length(q - vec3(0.3 * L, 0.06 * Rw, sd * 0.75 * Rw)) - 0.09 * Rw * g, BLACKM, q * 3.0, 0.02);
    }
    // pleats scored under the chin with a tool
    float under = smoothstep(-0.42 * Rw, -0.72 * Rw, q.y) * step(-0.02 * L, q.x);
    D += 0.014 * g * under * (0.5 + 0.5 * sin(q.z * 26.0));
  }
}

uniform float uPuffSeed;
float cotton(vec3 p) {
  float puff = uP[1].w;
  if (puff < 0.01) return 1e5;
  vec3 base = vec3(uP[2].x, 0.0, uP[2].y);
  float d = 1e5;
  for (int i = ZERO; i < 6; i++) {
    vec3 h = hash33(vec3(float(i) * 3.1, 7.7, 1.3));
    float a = float(i) * 1.05 + h.x;
    vec3 c = base + vec3(cos(a) * (0.5 + 0.8 * h.y), 0.35 + 0.6 * h.z, sin(a) * (0.5 + 0.8 * h.y)) * (0.6 + 0.4 * puff);
    float r = (0.45 + 0.4 * h.x) * puff;
    float di = length(p - c) - r;
    float hh = clamp(0.5 + 0.5 * (di - d) / 0.35, 0.0, 1.0); d = mix(di, d, hh) - 0.35 * hh * (1.0 - hh);
  }
  if (d < 0.4) d += 0.09 * (vnoise(p * 5.0) - 0.5) + 0.05 * (vnoise(p * 13.0) - 0.5);
  return max(d, -p.y);
}

void sRocket(vec3 p) {
  vec3 q = p - uP[0].xyz; q.xz = r2(q.xz, uP[0].w); q.xy = r2(q.xy, -uP[1].x);
  float g = uP[1].y, sq = uP[1].z, lR = uP[2].z;
  q.y /= 1.0 - sq; q.xz /= 1.0 + sq * 0.5;
  float dl = sdEll(q - vec3(0.0, lR, 0.0), vec3(lR));
  float body = sdRCyl(q - vec3(0.0, 1.3, 0.0), 0.6, 1.02, 0.3);
  add(mix(dl, body, g) * (1.0 - sq), MAIN, q, 0.0);
  if (g > 0.02) {
    float gn = smoothstep(0.25, 0.85, g);
    add(sdRCone(q, vec3(0.0, 2.15, 0.0), vec3(0.0, mix(2.3, 3.25, gn), 0.0), 0.56 * gn + 0.01, 0.07), TEALM, q, 0.08);
    float gf = smoothstep(0.1, 0.7, g);
    for (int i = ZERO; i < 3; i++) {
      vec3 fq = q; fq.xz = r2(fq.xz, float(i) * 2.0944 + 0.5);
      fq -= vec3(0.62 + 0.2 * gf, 0.4, 0.0); fq.xy = r2(fq.xy, -0.35);
      add(sdEll(fq, vec3(0.38 * gf + 0.01, 0.55 * gf + 0.01, 0.075)), MAIN, q, 0.16);
    }
    vec3 wq = q - vec3(0.0, 1.6, 0.0);
    vec3 w2 = vec3(wq.x, wq.z - 0.58, wq.y);
    add(sdRCyl(w2, 0.24 * gn + 0.01, 0.06, 0.03), TEALM, q * 2.0, 0.03);
    D = smax(D, -(length(vec2(length(w2.xz) - 0.24 * gn, w2.y - 0.06)) - 0.02), 0.01);
  }
}

float clayMap(vec3 p) {
  D = 1e5; gM = MAIN; gQ = p; gCrease = 0.0; gCot = 0.0;
#if SHAPE == 0
  sBall(p);
#elif SHAPE == 1
  sCoil(p);
#elif SHAPE == 2
  sSplit(p);
#elif SHAPE == 3
  sTea(p);
#elif SHAPE == 4
  sWhale(p);
#else
  sRocket(p);
#endif
  // the hand: thumb dents, and the whole surface shifting a hair each picture
  if (D < 0.25) {
    for (int i = ZERO; i < 3; i++) {
      vec3 h = hash33(vec3(uSeed * 0.73, float(i) * 5.1, 2.0));
      vec3 c = (h - 0.5) * vec3(3.6, 2.6, 3.0);
      vec3 o = gQ - c;
      D += 0.045 * exp(-dot(o, o) * 3.2);
    }
    // hand-made unevenness that stays put, and a little that moves each picture (the boil)
    D += 0.022 * (vnoise(gQ * 1.1 + 17.0) - 0.5);
    D += 0.016 * (vnoise(gQ * 2.4 + uPic * 7.31) - 0.5) + 0.006 * (vnoise(gQ * 7.0 - uPic * 3.1) - 0.5);
  }
  D = max(D, -p.y);          // nothing below the mat: the whale dives into it, the rocket comes out of it
#if SHAPE == 5
  { float c = cotton(p); if (c < D) { D = c; gCot = 1.0; } }
#endif
  return D;
}
`;

// ------------------------------------------------------------------ clay shading (used for the moving clay and the spare clay on the set)
const CLAY_SHADE = /* glsl */ `
vec3 marble(vec3 q) {
  // Folded clay: the colours were rolled together, so they lie in long thin streaks that
  // bend with the warp, plus a few broad patches where a lump of one colour stayed whole.
  vec3 w = q * 0.85 + 1.5 * vec3(fbm(q * 0.55), fbm(q * 0.55 + 5.2), fbm(q * 0.55 + 9.1));
  float a = sin(w.x * 2.1 + w.y * 1.2);                     // broad patches of cream
  float st = sin(w.y * 7.5 + w.x * 2.2 + 3.0 * fbm(q * 1.3)); // thin streaks
  float b = sin(w.z * 2.4 - w.x * 1.5 + 2.0);
  vec3 col = ORANGE;
  col = mix(col, CREAM, smoothstep(0.55, 0.8, a));
  col = mix(col, CREAM, smoothstep(0.86, 0.97, st) * 0.85 * smoothstep(-0.6, 0.2, a));
  col = mix(col, TEALC, smoothstep(0.93, 0.99, sin(w.y * 6.1 - w.z * 2.6 + 1.0)) * smoothstep(0.0, 0.6, b) * 0.9);
  col = mix(col, TEALC, smoothstep(0.78, 0.92, b) * 0.92);
  // where two colours meet they smear a little rather than meet on a line
  col = mix(col, mix(ORANGE, CREAM, 0.5), smoothstep(0.48, 0.55, a) * smoothstep(0.62, 0.55, a) * 0.5);
  return col * (0.92 + 0.16 * fbm(q * 2.7));
}
// clay albedo and the detail height, with lint, dust and cracks
vec3 clayAlbedo(vec4 m, vec3 q, float crease, out float crack) {
  vec3 col = m.x * marble(q) + m.y * BLACKC + m.z * TEALC * (0.9 + 0.2 * vnoise(q * 3.0)) + m.w * BROWNC;
  col /= max(m.x + m.y + m.z + m.w, 1e-3);
  // cracks where the clay was bent hard
  // (only in the tightest part of a bend, and only in some bends: most smooth joins stay whole)
  float cr = cells(q * 7.0);
  float bend = smoothstep(0.72, 0.97, crease) * smoothstep(0.45, 0.7, vnoise(q * 1.6 + 2.0));
  crack = smoothstep(0.035 * bend, 0.0, cr) * bend * (1.0 - m.y);
  col *= 1.0 - 0.6 * crack;
  // lint: a few fibres stuck in the surface
  float fib = smoothstep(0.012, 0.0, abs(vnoise(q * 5.0 + 3.0) - 0.5)) * step(0.83, vnoise(q * 0.9 + 11.0 + floor(uSeed / 40.0)));
  col = mix(col, vec3(0.18, 0.2, 0.26), fib * 0.8);
  // dust specks and crumbs of the other colours
  float sp = hash13(floor(q * 55.0));
  col = mix(col, vec3(0.75), step(0.9993, sp) * 0.6);
  col = mix(col, TEALC, step(0.9994, hash13(floor(q * 23.0) + 4.0)) * 0.8);
  return col;
}
float clayHeight(vec3 q, vec3 n, float crease) {
  return 0.45 * prints(q, n) + 0.35 * toolMarks(q) + 0.25 * vnoise(q * 38.0);
}
vec3 bumpGrad(vec3 q, vec3 n, float crease, out float h0) {
  float h[4];
  for (int i = ZERO; i < 4; i++) { vec3 o = i == 0 ? vec3(0.0) : (i == 1 ? vec3(0.012, 0, 0) : (i == 2 ? vec3(0, 0.012, 0) : vec3(0, 0, 0.012))); h[i] = clayHeight(q + o, n, crease); }
  h0 = h[0];
  return (vec3(h[1], h[2], h[3]) - h[0]) / 0.012;
}
`;

// ------------------------------------------------------------------ the set
const SET_MAP = /* glsl */ `
uniform sampler2D uMatTex;
int gSM; vec3 gSQ;
const vec3 LT_A = vec3(4.9, 0.34, 3.9), LT_B = vec3(10.9, 0.34, 1.6);
const vec3 ST_A = vec3(-4.6, 0.27, 5.4), ST_B = vec3(-10.6, 0.27, 4.2);
const vec3 SPARE = vec3(-7.4, 0.95, -4.8);
float setMap(vec3 p) {
  float d = p.y + 0.32; gSM = 1; gSQ = p;
  float m = sdBox(p - vec3(0.0, -0.16, 0.0), vec3(22.0, 0.16, 14.0), 0.05); if (m < d) { d = m; gSM = 0; }
  float wall = p.z + 48.0; if (wall < d) { d = wall; gSM = 8; }
  // the loop tool: a turned wooden handle, a brass ferrule and a wire loop
  vec3 dir = normalize(LT_A - LT_B);
  float h = sdRCone(p, LT_B, LT_A, 0.3, 0.36); if (h < d) { d = h; gSM = 2; gSQ = p; }
  float fe = sdCap(p, LT_A, LT_A + dir * 0.6, 0.23); if (fe < d) { d = fe; gSM = 3; }
  vec3 c = LT_A + dir * 1.45; vec3 lp = p - c; vec3 side = normalize(cross(dir, vec3(0, 1, 0)));
  float ring = length(vec2(length(vec2(dot(lp, dir) * 0.75, dot(lp, side))) - 0.5, lp.y + 0.12)) - 0.035;
  ring = min(ring, sdCap(p, LT_A + dir * 0.55, c - dir * 0.62, 0.035));
  if (ring < d) { d = ring; gSM = 4; }
  // a ball stylus
  float h2 = sdRCone(p, ST_B, ST_A, 0.26, 0.28); if (h2 < d) { d = h2; gSM = 2; gSQ = p + 13.0; }
  vec3 sd2 = normalize(ST_A - ST_B);
  float st = min(sdCap(p, ST_A, ST_A + sd2 * 1.5, 0.05), length(p - ST_A - sd2 * 1.55) - 0.12);
  if (st < d) { d = st; gSM = 4; }
  // the spare lump, a rolled coil, crumbs
  float sl = max(sdEll(p - SPARE, vec3(1.8, 1.05, 1.5)), -p.y); if (sl < d) { d = sl; gSM = 5; gSQ = (p - SPARE) * 1.1 + 20.0; }
  vec3 cc = p - vec3(6.2, 0.4, -5.4);
  float ang = atan(cc.z, cc.x);
  float coil = length(vec2(length(cc.xz) - 1.6, cc.y)) - 0.4;
  coil = max(coil, -(ang + 1.2));
  coil = min(coil, sdCap(p, vec3(6.2 + 1.6 * cos(-1.2), 0.4, -5.4 + 1.6 * sin(-1.2)), vec3(9.6, 0.4, -7.3), 0.38));
  coil = max(coil, -p.y);
  if (coil < d) { d = coil; gSM = 6; gSQ = p * vec3(0.6, 1.0, 1.0) + 40.0; }
  for (int i = ZERO; i < 7; i++) {
    vec3 hh = hash33(vec3(float(i), 3.0, 9.0));
    vec3 cp = vec3((hh.x - 0.5) * 14.0, 0.06, (hh.y - 0.5) * 8.0 + 1.0);
    float cr = length(p - cp) - (0.07 + 0.08 * hh.z);
    if (cr < d) { d = cr; gSM = 7; gSQ = p * 3.0; }
  }
  // the desk lamp's foot, far back and out of focus
  float lb = sdRCyl(p - vec3(-17.0, 0.9, -24.0), 6.0, 0.9, 0.5);
  lb = min(lb, sdCap(p, vec3(-17.0, 1.5, -24.0), vec3(-16.0, 30.0, -20.0), 0.55));
  if (lb < d) { d = lb; gSM = 9; }
  return d;
}
`;

export const SET_FS = /* glsl */ `#version 300 es
${COMMON}
${CLAY_SHADE}
${SET_MAP}
in vec2 vUV;
layout(location = 0) out vec4 oDirect;
layout(location = 1) out vec4 oRoom;
vec3 setNormal(vec3 p) {
  vec3 n = vec3(0.0);
  for (int i = ZERO; i < 4; i++) { vec3 e = 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0); n += e * setMap(p + 0.003 * e); }
  return normalize(n);
}
float setShadow(vec3 ro, vec3 rd, float tmax) {
  float res = 1.0, t = 0.02;
  for (int i = ZERO; i < 40; i++) {
    float h = setMap(ro + rd * t);
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.02, 1.5);
    if (res < 0.002 || t > tmax) break;
  }
  return clamp(res, 0.0, 1.0);
}
float setAO(vec3 p, vec3 n) {
  float o = 0.0, s = 1.0;
  for (int i = 1 + ZERO; i <= 5; i++) { float h = 0.06 + 0.22 * float(i); o += (h - setMap(p + n * h)) * s; s *= 0.7; }
  return clamp(1.0 - 0.9 * o, 0.0, 1.0);
}
void main() {
  vec2 uv = vUV + uJitter / uRes;
  vec3 rd = rayDir(uv), ro = uEye;
  float t = 0.0; bool hit = false;
  for (int i = ZERO; i < 128; i++) {
    float d = setMap(ro + rd * t);
    if (d < 0.001 * t) { hit = true; break; }
    t += d * 0.9;
    if (t > 120.0) break;
  }
  if (!hit) { oDirect = vec4(0.0, 0.0, 0.0, 120.0); oRoom = vec4(0.012, 0.01, 0.009, 1.0); return; }
  vec3 p = ro + rd * t;
  int mat = gSM; vec3 sq = gSQ;
  vec3 n = setNormal(p), v = -rd;
  vec3 alb; float rough = 0.6, f0 = 0.04, wrap = 0.0;
  if (mat == 0) {
    vec2 muv = vec2((p.x + 22.0) / 44.0, (p.z + 14.0) / 28.0);
    alb = pow(texture(uMatTex, muv).rgb, vec3(2.2));
    if (p.y < -0.02) alb *= 0.6;                         // the cut edge of the mat
    rough = 0.55 + 0.2 * vnoise(p * 3.0);
  } else if (mat == 1) {
    float g = fbm(vec3(p.x * 0.08, p.z * 1.6, 0.0) + vec3(0.0, fbm(p * 0.3) * 2.0, 0.0));
    alb = mix(vec3(0.33, 0.17, 0.07), vec3(0.52, 0.31, 0.15), g);
    alb *= 0.85 + 0.3 * smoothstep(0.4, 0.6, fract(p.z * 0.9 + g * 3.0));
    rough = 0.35;
  } else if (mat == 2) {
    float g = fract(length(sq.yz - vec2(0.3)) * 6.0 + fbm(sq * 2.0));
    alb = mix(vec3(0.42, 0.24, 0.11), vec3(0.58, 0.36, 0.17), g); rough = 0.3;
  } else if (mat == 3) { alb = vec3(0.75, 0.55, 0.25); f0 = 0.9; rough = 0.32; }
  else if (mat == 4) { alb = vec3(0.6, 0.6, 0.62); f0 = 0.95; rough = 0.25; }
  else if (mat >= 5 && mat <= 7) {
    float crack;
    vec4 m = mat == 5 ? vec4(1, 0, 0, 0) : (mat == 6 ? vec4(0, 0, 0, 0) : vec4(1, 0, 0, 0));
    alb = mat == 6 ? CREAM * (0.88 + 0.24 * fbm(sq * 2.0)) : clayAlbedo(m, sq, 0.0, crack);
    float h0s; vec3 g = bumpGrad(sq, n, 0.0, h0s);
    n = normalize(n - 0.0035 * (g - dot(g, n) * n));
    rough = 0.42; wrap = 0.35;
  }
  else if (mat == 8) { alb = vec3(0.55, 0.5, 0.44); rough = 0.9; }
  else { alb = vec3(0.05, 0.05, 0.055); f0 = 0.3; rough = 0.35; }
  vec3 Ld = uLamp - p; float dist = length(Ld); vec3 L = Ld / dist;
  float atten = lampSpot(L) / (dist * dist);
  float sh = setShadow(p + n * 0.01, L, dist);
  float ndl = clamp((dot(n, L) + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 F = vec3(f0);
  vec3 direct = (alb * (1.0 - f0) * ndl + F * ggx(n, v, L, rough) * max(dot(n, L), 0.0)) * sh * atten * LAMP_COL;
  float ao = setAO(p, n);
  vec3 room = alb * mix(BOUNCE, SKY, n.y * 0.5 + 0.5) * ao + F * SKY * 0.3 * ao;
  // window light from the right, cool and weak
  vec3 W = normalize(vec3(1.0, 0.7, 0.6));
  room += alb * vec3(0.05, 0.06, 0.08) * max(dot(n, W), 0.0) * ao;
  oDirect = vec4(direct, t);
  oRoom = vec4(room, 1.0);
}`;

// ------------------------------------------------------------------ per picture: the clay, its shadow on the set
// One program per shape, so each holds only the distance field it needs (much quicker to
// compile than one program holding all six), and the clay function is called from few places.
export const clayFS = (shape) => /* glsl */ `#version 300 es
#define SHAPE ${shape}
${COMMON}
${CLAY}
${CLAY_SHADE}
in vec2 vUV;
uniform sampler2D uSetDirect, uSetRoom;
uniform float uSetN;
out vec4 oCol;
vec2 sphereHit(vec3 ro, vec3 rd, vec4 s) {
  vec3 oc = ro - s.xyz; float b = dot(oc, rd), c = dot(oc, oc) - s.w * s.w, h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h); return vec2(-b - h, -b + h);
}
void main() {
  vec4 sd = texture(uSetDirect, vUV) / uSetN;
  vec3 room = texture(uSetRoom, vUV).rgb / uSetN;
  float tSet = sd.a;
  vec3 rd = rayDir(vUV), ro = uEye;
  vec2 hs = sphereHit(ro, rd, uBound);
  // The whole pass calls the clay function from one place only, inside one loop that walks
  // through three jobs in turn: 0 march the ray to the clay, 1 feel around the point hit
  // (normal, occlusion, thinness), 2 march towards the lamp for the soft shadow. Written once,
  // the shader compiler has one copy of the clay to build instead of three.
  int phase = (hs.y > 0.0 && hs.x < tSet) ? 0 : 1;
  float t = max(hs.x, 0.0), tEnd = min(hs.y, tSet);
  bool clay = false; float tHit = -1.0;
  vec3 p = ro + rd * tSet;
  vec4 m = MAIN; vec3 q = p; float crease = 0.0, cot = 0.0, dHere = 1e5;
  vec3 nacc = vec3(0.0), n = vec3(0.0, 1.0, 0.0);
  float ao = 0.0, s = 1.0, thin = 0.0;
  int tap = 0, taps = 1, steps = 0;
  vec3 so = p, L = vec3(0.0, 1.0, 0.0); vec2 ss = vec2(-1.0); float ts = 0.0, k = 7.0, sh = 1.0;
  for (int it = ZERO; it < 170; it++) {
    vec3 sp; vec3 e = vec3(0.0); float h = 0.0;
    if (phase == 0) sp = ro + rd * t;
    else if (phase == 1) {
      sp = p;
      if (tap >= 1 && tap <= 4) { int j = tap - 1; e = 0.5773 * (2.0 * vec3(float(((j + 3) >> 1) & 1), float((j >> 1) & 1), float(j & 1)) - 1.0); sp = p + 0.0025 * e; }
      else if (tap >= 5) {
        h = tap <= 9 ? 0.05 + 0.16 * float(tap - 4) : 0.12 * float(tap - 9);
        sp = p + n * (tap <= 9 ? h : -h);
      }
    } else sp = so + L * ts;
    float dd = clayMap(sp);
    if (phase == 0) {
      steps++;
      if (dd < 0.0015) { clay = true; tHit = t; p = sp; taps = 13; phase = 1; }
      else { t += dd * 0.85; if (t > tEnd || steps >= 110) phase = 1; }
    } else if (phase == 1) {
      if (tap == 0) { m = gM; q = gQ; crease = gCrease; cot = gCot; dHere = dd; }
      else if (tap <= 4) { nacc += e * dd; if (tap == 4) n = normalize(nacc); }
      else if (tap <= 9) { ao += (h - min(dd, sp.y)) * s; s *= 0.65; }
      else thin += clamp(h + dd, 0.0, h) / h;
      tap++;
      if (tap >= taps) {
        L = normalize(uLamp - p);
        phase = 3;
        if (clay || tSet < 100.0) {
          so = p + (clay ? n * 0.03 : vec3(0.0, 0.02, 0.0));
          k = clay ? 8.0 : 7.0;
          ss = sphereHit(so, L, uBound);
          if (ss.y > 0.0) { ts = max(ss.x, 0.02); phase = 2; }
        }
      }
    } else {
      sh = min(sh, k * dd / ts);
      ts += clamp(dd, 0.03, 0.6);
      if (sh < 0.002 || ts > ss.y) phase = 3;
    }
    if (phase == 3) break;
  }
  sh = clamp(sh, 0.0, 1.0);
  ao = clamp(1.0 - 1.1 * ao, 0.0, 1.0);
  thin /= 3.0;
  vec3 Ld = uLamp - p; float dist = length(Ld);
  if (!clay) {
    float occ = 1.0;
    if (tSet < 100.0 && length(p - uBound.xyz) < uBound.w + 2.0) occ = 0.3 + 0.7 * smoothstep(0.0, 1.6, dHere);
    oCol = vec4(sd.rgb * sh * mix(1.0, occ, 0.5) + room * occ, tSet);
    return;
  }
  vec3 v = -rd;
  float atten = lampSpot(L) / (dist * dist);
  vec3 col;
  if (cot > 0.5) {
    // cotton wool: white fibres, light goes into it and out again
    float fib = vnoise(p * vec3(30.0, 9.0, 30.0)) * vnoise(p * 17.0);
    vec3 alb = vec3(0.86, 0.85, 0.82) * (0.85 + 0.3 * fib);
    float ndl = clamp((dot(n, L) + 0.7) / 1.7, 0.0, 1.0);
    col = alb * ndl * (0.35 + 0.65 * sh) * atten * LAMP_COL + alb * mix(BOUNCE, SKY, n.y * 0.5 + 0.5) * (0.4 + 0.6 * ao) * 1.4;
  } else {
    float crack;
    vec3 alb = clayAlbedo(m, q, crease, crack);
    // the hand's detail as a bump
    float h0; vec3 g = bumpGrad(q, n, crease, h0);
    vec3 nb = normalize(n - 0.006 * (g - dot(g, n) * n));
    // wax: light wraps round and comes through thin parts, reddened by the clay
    vec3 wrap = vec3(0.5, 0.32, 0.25);
    vec3 ndl = clamp((dot(nb, L) + wrap) / (1.0 + wrap), 0.0, 1.0);
    vec3 trans = alb * sqrt(alb) * thin * max(dot(-n, L) + 0.3, 0.0) * 1.6;
    float rough = 0.36 + 0.18 * crack + 0.1 * (h0 > 0.2 ? 1.0 : 0.0);
    float spec = ggx(nb, v, L, rough) * 0.035 * max(dot(nb, L), 0.0);
    col = (alb * ndl * sh + trans * (0.4 + 0.6 * sh) + spec * sh) * atten * LAMP_COL;
    col += alb * mix(BOUNCE, SKY, nb.y * 0.5 + 0.5) * ao * 1.2;
    // a soft sheen from the window side
    col += 0.02 * pow(1.0 - max(dot(nb, v), 0.0), 4.0) * SKY * ao;
  }
  oCol = vec4(col, tHit);
}`;
export const CLAY0_FS = clayFS(0), CLAY1_FS = clayFS(1), CLAY2_FS = clayFS(2), CLAY3_FS = clayFS(3), CLAY4_FS = clayFS(4), CLAY5_FS = clayFS(5);

// ------------------------------------------------------------------ lens blur and the finish
export const DOF_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uFocus, uAperture;
out vec4 o;
float coc(float z) { return clamp(uAperture * abs(z - uFocus) / max(z, 0.1), 0.0, 1.0); }
void main() {
  vec4 c0 = texture(uSrc, vUV);
  float r0 = coc(c0.a);
  vec3 acc = c0.rgb; float wsum = 1.0;
  const float GA = 2.39996;
  // each pixel turns the spiral of samples by its own random angle and shifts its radius a
  // little, so a few dozen samples read as a smooth blur (the noise is smoothed in the finish)
  // (interleaved gradient noise: neighbours get evenly spread angles, so the smoothing in
  // the finish cancels the pattern instead of leaving speckle)
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float rot = ign * 6.2832, jr = fract(ign * 7.31 + 0.5);
  // gather: a sample counts if its own blur disc reaches this pixel
  for (int i = 1; i < 48; i++) {
    float fi = float(i);
    float r = sqrt((fi - jr) / 47.0);
    vec2 off = vec2(cos(fi * GA + rot), sin(fi * GA + rot)) * r * 22.0 * uTexel;
    vec4 s = texture(uSrc, vUV + off);
    float cs = coc(s.a);
    // behind us and sharper than us: it cannot spill onto us
    float spill = s.a > c0.a ? min(cs, r0) : cs;
    float w = clamp((spill - r) * 12.0 + 0.5, 0.0, 1.0);   // (a sharp object does not smear onto what is behind it)
    acc += s.rgb * w; wsum += w;
  }
  o = vec4(acc / wsum, r0);
}`;

export const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSharp, uBlur;
uniform float uExposure, uPic;
out vec4 o;
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 filmic(vec3 x) { x = max(x - 0.004, 0.0); return (x * (6.2 * x + 0.5)) / (x * (6.2 * x + 1.7) + 0.06); }
void main() {
  vec4 s = texture(uSharp, vUV);
  // the blur is half size and noisy by design: a small tent of four taps smooths it
  vec2 bt = 1.0 / vec2(textureSize(uBlur, 0));
  vec4 b = vec4(0.0);
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.785 + 0.39; b += texture(uBlur, vUV + bt * 1.6 * vec2(cos(a), sin(a))); }
  b = (b / 8.0 + texture(uBlur, vUV) * 0.5) / 1.5;
  float k = smoothstep(0.03, 0.25, b.a);
  vec3 col = mix(s.rgb, b.rgb, k);
  vec2 c = vUV - 0.5;
  col *= uExposure * (1.0 - dot(c, c) * 0.55);
  col = filmic(col);
  col = mix(col, col * vec3(1.04, 1.0, 0.94), 0.6);
  float g = hash(gl_FragCoord.xy + uPic * 17.31) + hash(gl_FragCoord.xy * 1.3 - uPic * 9.7) - 1.0;
  col += g * 0.018 * (1.0 - col * 0.6);
  o = vec4(col, 1.0);
}`;

export const BLIT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform float uSharpen;
out vec4 o;
// The clay is one ray per pixel, so its edges step. As the picture is enlarged to the screen,
// a small edge smoother (in the manner of FXAA) blends along each edge it finds, then a light
// sharpen in flat areas keeps the clay's surface detail crisp.
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 t = 1.0 / vec2(textureSize(uSrc, 0));
  vec3 c = texture(uSrc, vUV).rgb;
  vec3 nw = texture(uSrc, vUV + t * vec2(-1.0, 1.0)).rgb, ne = texture(uSrc, vUV + t * vec2(1.0, 1.0)).rgb;
  vec3 sw = texture(uSrc, vUV + t * vec2(-1.0, -1.0)).rgb, se = texture(uSrc, vUV + t * vec2(1.0, -1.0)).rgb;
  float lc = lum(c), lnw = lum(nw), lne = lum(ne), lsw = lum(sw), lse = lum(se);
  float lmin = min(lc, min(min(lnw, lne), min(lsw, lse))), lmax = max(lc, max(max(lnw, lne), max(lsw, lse)));
  vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  float red = max((lnw + lne + lsw + lse) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -6.0, 6.0) * t;
  vec3 a = 0.5 * (texture(uSrc, vUV + dir * (1.0 / 3.0 - 0.5)).rgb + texture(uSrc, vUV + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 bb = a * 0.5 + 0.25 * (texture(uSrc, vUV - dir * 0.5).rgb + texture(uSrc, vUV + dir * 0.5).rgb);
  float lb = lum(bb);
  vec3 aa = (lb < lmin || lb > lmax) ? a : bb;
  float edge = smoothstep(0.04, 0.12, lmax - lmin);
  vec3 sharp = c + uSharpen * (4.0 * c - nw - ne - sw - se) * 0.5;
  vec3 cmin = min(c, min(min(nw, ne), min(sw, se))), cmax = max(c, max(max(nw, ne), max(sw, se)));
  o = vec4(mix(clamp(sharp, cmin, cmax), aa, edge), 1.0);
}`;
