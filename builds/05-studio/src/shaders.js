// src/shaders.js
// GLSL for the studio. Two halves:
//  - the BAKE: a small path tracer run once per light-atlas texel over the room's primitives
//    (boxes, spheres, cylinders, open tubes), two bounces, next-event estimation for the lamp,
//    the LED strips and the monitor; the window lets in the dusk sky. Two outputs: the light
//    from everything but the monitor, and the monitor's light alone (so it can flicker on live).
//  - the LIVE pass: the room drawn unlit with the baked light, plus what has to move: the
//    monitor's picture, the view outside, sway, dust, glass, bloom.

export const RANGE = 6.0;   // baked light is stored as sqrt(value / RANGE) in 8 bits

const COMMON = /* glsl */ `
const float PI = 3.14159265;
uint hashU(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
// the dusk outside: sky, hills, lake (the same in the bake and on screen)
vec3 duskSky(vec3 d) {
  float y = d.y;
  vec3 zen = vec3(0.10, 0.13, 0.30), mid = vec3(0.42, 0.30, 0.46), hor = vec3(1.15, 0.52, 0.26);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.16, y));
  c = mix(c, zen, smoothstep(0.12, 0.6, y));
  // the glow where the sun went down, to the right
  vec3 sunDir = normalize(vec3(0.42, 0.0, -1.0));
  float g = pow(max(dot(normalize(d.xz), normalize(sunDir.xz)), 0.0), 18.0);
  c += vec3(1.3, 0.55, 0.2) * g * exp(-max(y, 0.0) * 9.0);
  return c;
}
`;

// ---------------------------------------------------------------- the bake
export const BAKE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 3) in vec2 aLm;
out vec3 vPos; out vec3 vNrm;
void main() {
  vPos = aPos; vNrm = aNrm;
  gl_Position = vec4(aLm * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

export const BAKE_FS = /* glsl */ `#version 300 es
#define BAKE_MODE 0
#define TP 9
precision highp float;
precision highp int;
in vec3 vPos; in vec3 vNrm;
layout(std140) uniform Prims { vec4 uP[640]; };
uniform int uN, uBounces;
uniform uint uSeed;
uniform vec3 uBulbPos, uBulbI;
uniform vec3 uLedA0, uLedB0, uLedN0, uLedA1, uLedB1, uLedN1, uLedI;
uniform vec3 uMonC, uMonX, uMonY, uMonN, uMonL;
uniform vec2 uMonSize;
uniform float uSky, uGlow;
layout(location = 0) out vec4 oBase;
layout(location = 1) out vec4 oMon;
${COMMON}
vec3 rs3;
float rnd() { rs3 += vec3(0.6180339, 0.4142135, 0.7320508); vec3 p = fract(rs3 * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec4 PR(int i, int k) { return uP[i * 5 + k]; }

// closest hit; returns t (1e9 if none), the normal facing the ray, and the primitive
float trace(vec3 ro, vec3 rd, float tmax, out vec3 nOut, out int idOut, bool any) {
  float best = tmax; idOut = -1; nOut = vec3(0);
  for (int i = 0; i < uN; i++) {
    vec4 a = PR(i, 0), b = PR(i, 1);
    int type = int(a.x + 0.5);
#if TP == 1
    best = min(best, abs(a.x) + 1.0); idOut = i; continue;
#endif
    vec3 X = PR(i, 2).xyz, Y = PR(i, 3).xyz, Z = cross(X, Y);
    vec3 d = ro - a.yzw;
    vec3 o = vec3(dot(d, X), dot(d, Y), dot(d, Z)), r = vec3(dot(rd, X), dot(rd, Y), dot(rd, Z));
    float t = 1e9; vec3 nl = vec3(0);
#if TP >= 2
    if (type == 0) {
      vec3 inv = 1.0 / r, t0 = (-b.xyz - o) * inv, t1 = (b.xyz - o) * inv;
      vec3 tmn = min(t0, t1), tmx = max(t0, t1);
      float tn = max(max(tmn.x, tmn.y), tmn.z), tf = min(min(tmx.x, tmx.y), tmx.z);
      if (tn <= tf && tf > 1e-4) {
        if (tn > 1e-4) { t = tn; nl = tn == tmn.x ? vec3(-sign(r.x), 0, 0) : tn == tmn.y ? vec3(0, -sign(r.y), 0) : vec3(0, 0, -sign(r.z)); }
        else { t = tf; nl = tf == tmx.x ? vec3(sign(r.x), 0, 0) : tf == tmx.y ? vec3(0, sign(r.y), 0) : vec3(0, 0, sign(r.z)); }
      }
    }
#endif
#if TP >= 3
    else if (type == 1) {
      float bb = dot(o, r), c = dot(o, o) - b.x * b.x, h = bb * bb - c;
      if (h > 0.0) { h = sqrt(h); float t0 = -bb - h; if (t0 < 1e-4) t0 = -bb + h; if (t0 > 1e-4) { t = t0; nl = (o + r * t) / b.x; } }
    }
#endif
#if TP >= 4
    else {
      // cylinder along local y; type 3 is an open tube (no caps, both sides)
      float A = r.x * r.x + r.z * r.z, B = o.x * r.x + o.z * r.z, C = o.x * o.x + o.z * o.z - b.x * b.x;
      float h = B * B - A * C;
      if (h > 0.0 && A > 1e-9) {
        h = sqrt(h);
        for (int s = 0; s < 2; s++) {
          float tc = (-B + (s == 0 ? -h : h)) / A;
          if (tc > 1e-4 && abs(o.y + r.y * tc) < b.y) { t = tc; vec3 q = o + r * tc; nl = vec3(q.x, 0, q.z) / b.x; break; }
        }
      }
      if (type == 2 && abs(r.y) > 1e-9) {
        for (int s = 0; s < 2; s++) {
          float yy = s == 0 ? -b.y : b.y, tc = (yy - o.y) / r.y;
          vec3 q = o + r * tc;
          if (tc > 1e-4 && tc < t && q.x * q.x + q.z * q.z < b.x * b.x) { t = tc; nl = vec3(0, sign(yy), 0); }
        }
      }
    }
#endif
    if (t < best) {
      // see-through primitives (foliage) stop only some rays
#if TP >= 5
      if (b.w < 1.0 && hash12(vec2(float(i) * 7.13 + rs3.x, rs3.y * 0.137 + t * 31.7)) > b.w) continue;
#endif
      best = t; idOut = i;
#if TP >= 5
      vec3 nw = X * nl.x + Y * nl.y + Z * nl.z;
      nOut = dot(nw, rd) > 0.0 ? -nw : nw;
      if (any) return best;
#endif
    }
  }
  return best;
}
bool visible(vec3 p, vec3 q) {
  vec3 d = q - p; float L = length(d); vec3 n; int id;
  return trace(p, d / L, L - 2e-3, n, id, true) >= L - 2e-3;
}
vec3 cosineDir(vec3 n) {
  float u = rnd(), v = rnd(), r = sqrt(u), a = 2.0 * PI * v;
  vec3 t = abs(n.y) < 0.9 ? normalize(cross(n, vec3(0, 1, 0))) : normalize(cross(n, vec3(1, 0, 0)));
  vec3 bt = cross(n, t);
  return normalize(t * r * cos(a) + bt * r * sin(a) + n * sqrt(max(0.0, 1.0 - u)));
}
// direct light at p (normal n), as irradiance / pi; the monitor's share goes to mon
vec3 direct(vec3 p, vec3 n, out vec3 mon) {
  vec3 e = vec3(0); mon = vec3(0);
  vec3 po = p + n * 2e-3;
  // the bulb inside the shade (a small sphere: jitter the point for soft shadows)
  {
    vec3 q = uBulbPos + (vec3(rnd(), rnd(), rnd()) - 0.5) * 0.08;
    vec3 d = q - po; float L2 = dot(d, d); vec3 l = d * inversesqrt(L2);
    float c = dot(n, l);
    if (c > 0.0 && visible(po, q)) e += uBulbI * c / (L2 * PI);
  }
  // the two LED strips (lines of small emitters facing their normal)
  for (int s = 0; s < uBounces - 1; s++) {
    vec3 A = s == 0 ? uLedA0 : uLedA1, B = s == 0 ? uLedB0 : uLedB1, N = s == 0 ? uLedN0 : uLedN1;
    vec3 q = mix(A, B, rnd()) + N * 0.004;
    vec3 d = q - po; float L2 = dot(d, d); vec3 l = d * inversesqrt(L2);
    float c = dot(n, l), ce = dot(N, -l);
    if (c > 0.0 && ce > 0.0 && visible(po, q)) e += uLedI * length(B - A) * c * ce / (L2 * PI);
  }
  // the monitor (a rectangle)
  {
    vec3 q = uMonC + uMonX * (rnd() - 0.5) * uMonSize.x + uMonY * (rnd() - 0.5) * uMonSize.y + uMonN * 0.012;
    vec3 d = q - po; float L2 = dot(d, d); vec3 l = d * inversesqrt(L2);
    float c = dot(n, l), ce = dot(uMonN, -l);
    if (c > 0.0 && ce > 0.0 && visible(po, q)) mon += uMonL * uMonSize.x * uMonSize.y * c * ce / (L2 * PI);
  }
  return e;
}
void main() {
  rs3 = vec3(gl_FragCoord.xy * vec2(1.37, 2.11), float(uSeed) * 17.3);
#if BAKE_MODE == 1
  oBase = vec4(1.0); oMon = vec4(1.0); return;
#elif BAKE_MODE == 2
  { vec3 hn; int id; float t = trace(vPos + vNrm * 2e-3, cosineDir(normalize(vNrm)), 1e9, hn, id, false); oBase = vec4(vec3(t), 1.0); oMon = vec4(1.0); return; }
#elif BAKE_MODE == 3
  { vec3 m; oBase = vec4(direct(vPos, normalize(vNrm), m), 1.0); oMon = vec4(m, 1.0); return; }
#endif
  vec3 p = vPos, n = normalize(vNrm);
  vec3 base = vec3(0), mon = vec3(0), thr = vec3(1);
  for (int bounce = 0; bounce < uBounces; bounce++) {
    vec3 m; vec3 e = direct(p, n, m);
    base += thr * e; mon += thr * m;
    if (bounce == uBounces - 1) break;
    vec3 rd = cosineDir(n);
    vec3 hn; int id;
    float t = trace(p + n * 2e-3, rd, 1e9, hn, id, false);
    if (id < 0) { base += thr * duskSky(rd) * uSky; break; }   // out of the window
    vec4 g = PR(id, 2);
    vec3 alb = PR(id, 4).rgb;
    if (g.w > 0.0) base += thr * uGlow * vec3(1.0, 0.72, 0.45);  // the lamp shade glows
    thr *= alb;
    p = p + n * 2e-3 + rd * t; n = hn;
  }
  oBase = vec4(base, 1.0);
  oMon = vec4(mon, 1.0);
}`;

// position and normal of every atlas texel (for the denoise)
export const GBUF_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNrm;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oNrm;
void main() { oPos = vec4(vPos, 1.0); oNrm = vec4(normalize(vNrm), 1.0); }`;

// ---------------------------------------------------------------- the live room
export const ROOM_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec2 aLm;
layout(location = 4) in vec3 aCol;
layout(location = 5) in float aMat;
layout(location = 6) in float aWave;
uniform mat4 uVP;
uniform float uTime, uVStrip;
uniform sampler2D uBase, uMonTex;
out vec3 vPos; out vec3 vNrm; out vec2 vUv; out vec2 vLm; out vec3 vCol; flat out int vMat;
out vec3 vVB; out vec3 vVM; out float vVL;
void main() {
  // vertex-lit parts own one atlas texel per vertex: read it here, not per pixel
  vVL = aLm.y > uVStrip ? 1.0 : 0.0;
  if (vVL > 0.5) {
    vec4 b = textureLod(uBase, aLm, 0.0), m = textureLod(uMonTex, aLm, 0.0);
    vVB = b.rgb * b.rgb * ${RANGE.toFixed(1)}; vVM = m.rgb * m.rgb * ${RANGE.toFixed(1)};
  } else { vVB = vec3(0); vVM = vec3(0); }
  vec3 p = aPos;
  if (aWave > 0.0) {
    // leaves breathe in the warm air off the radiator: slow, out of step with each other
    float ph = dot(aPos, vec3(3.1, 1.7, 2.3));
    p += aWave * vec3(sin(uTime * 0.9 + ph) * 0.012 + sin(uTime * 2.3 + ph * 2.0) * 0.004, sin(uTime * 1.3 + ph) * 0.006, cos(uTime * 0.8 + ph * 1.3) * 0.01);
  }
  vPos = p; vNrm = aNrm; vUv = aUv; vLm = aLm; vCol = aCol; vMat = int(aMat + 0.5);
  gl_Position = uVP * vec4(p, 1.0);
}`;

export const ROOM_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNrm; in vec2 vUv; in vec2 vLm; in vec3 vCol; flat in int vMat;
in vec3 vVB; in vec3 vVM; in float vVL;
uniform sampler2D uBase, uMonTex, uPrint;
uniform float uMon, uExposure, uTime, uLamp;
uniform vec3 uMonTint, uEye, uBulbPos;
uniform vec3 uMonC;
out vec4 o;
${COMMON}
vec3 decode(vec4 t) { return t.rgb * t.rgb * ${RANGE.toFixed(1)}; }
void main() {
  vec3 n = normalize(vNrm);
  vec3 V = normalize(uEye - vPos);
  if (dot(n, V) < 0.0 && vMat == 10) n = -n;
  vec3 alb = vCol;
  float gloss = 0.0, specK = 0.0;
  vec3 emit = vec3(0);
  vec2 w = vPos.xz;
  if (vMat == 2) {
    // oak floor: planks 14 cm wide running into the room, staggered ends, grain, a waxed sheen
    float px = vPos.x / 0.14, row = floor(px);
    float zz = vPos.z + hash12(vec2(row, 3.0)) * 3.0, seg = floor(zz / 1.2);
    float id = hash12(vec2(row, seg));
    alb *= 0.78 + 0.4 * id;
    alb *= 0.86 + 0.22 * fbm(vec2(px * 3.0, zz * 0.6) + id * 10.0);
    alb *= 0.92 + 0.1 * sin(vPos.z * 40.0 + fbm(vec2(px, zz * 2.0)) * 9.0);
    float seam = min(fract(px), 1.0 - fract(px)) * 0.14, end = abs(fract(zz / 1.2) - 0.5) * 1.2;
    alb *= mix(0.45, 1.0, smoothstep(0.0, 0.0025, seam)) * mix(0.5, 1.0, smoothstep(0.59, 0.597, 0.6 - end + 0.6));
    gloss = 0.35; specK = 0.06;
  } else if (vMat == 0 || vMat == 1 || vMat == 3) {
    alb *= 0.95 + 0.08 * fbm(w * 9.0 + vPos.y * 7.0);
  } else if (vMat == 4 || vMat == 12) {
    // walnut and oak: grain along x
    float g = fbm(vec2(vPos.x * 3.0, (vPos.y + vPos.z) * 60.0));
    alb *= 0.8 + 0.35 * g;
    alb *= 0.94 + 0.08 * sin((vPos.z + vPos.y) * 220.0 + g * 12.0);
    gloss = 0.5; specK = vMat == 4 ? 0.05 : 0.03;
  } else if (vMat == 6) {
    alb *= 0.85 + 0.25 * vnoise(vUv * 300.0);
  } else if (vMat == 7) {
    // a flat-woven rug: a border and a lozenge pattern
    vec2 q = (vPos.xz - vec2(-0.2, -0.97)) / vec2(1.15, 0.85);
    float border = step(0.88, max(abs(q.x), abs(q.y)));
    float loz = step(0.5, fract((abs(q.x * 3.0) + abs(q.y * 4.0)) * 1.5));
    alb *= mix(mix(vec3(1.0), vec3(0.62, 0.32, 0.22), loz * 0.55), vec3(0.28, 0.24, 0.26), border);
    alb *= 0.85 + 0.25 * vnoise(vPos.xz * 400.0);
  } else if (vMat == 9) {
    // linen shade: light comes through it
    alb *= 0.9 + 0.1 * vnoise(vUv * vec2(400.0, 80.0));
    float inside = step(0.0, dot(normalize(vPos.xz - uBulbPos.xz), -V.xz));
    emit = vec3(1.0, 0.68, 0.38) * uLamp * mix(1.4, 2.6, inside);
  } else if (vMat == 10) {
    // leaves: cut the shape out of the quad, a darker midrib
    vec2 q = vUv - vec2(0.5, 0.0);
    float half_w = 0.5 * sin(clamp(vUv.y, 0.0, 1.0) * PI) * (1.0 - 0.25 * vUv.y);
    if (vUv.x != 0.5 && abs(q.x) > half_w) discard;
    alb *= 0.85 + 0.3 * vnoise(vUv * 9.0 + vCol.rg * 9.0);
    alb *= mix(0.7, 1.0, smoothstep(0.0, 0.04, abs(q.x)));
    gloss = 0.4; specK = 0.04;
  } else if (vMat == 15) { gloss = 0.85; specK = 0.25; alb *= 0.9 + 0.2 * vnoise(vUv * 30.0); }
  else if (vMat == 17) {
    // celadon with gold seams
    float s = abs(fbm(vec2(atan(vPos.z - (-2.07), vPos.x - (-1.58)) * 2.0, vPos.y * 30.0)) - 0.5);
    float gold = 1.0 - smoothstep(0.015, 0.03, s);
    alb = mix(alb, vec3(0.9, 0.62, 0.2), gold);
    gloss = 0.8; specK = mix(0.1, 0.6, gold);
  } else if (vMat == 18 || vMat == 5) { gloss = vMat == 18 ? 0.75 : 0.45; specK = vMat == 18 ? 0.35 : 0.08; }
  else if (vMat == 19) { emit = vec3(0.04, 0.05, 0.03) * (0.5 + 0.5 * step(0.5, fract(vUv.x * 5.0))); }
  else if (vMat == 23) {
    alb = texture(uPrint, vec2(vUv.x, 1.0 - vUv.y)).rgb;
    alb = pow(alb, vec3(2.2)) * 0.9;
    gloss = 0.6; specK = 0.03;
  } else if (vMat == 25) { gloss = 0.6; specK = 0.2; }
  else if (vMat == 8 || vMat == 24) { gloss = 0.3; specK = 0.03; }

  vec3 E = vVL > 0.5 ? vVB + uMon * uMonTint * vVM : decode(texture(uBase, vLm)) + uMon * uMonTint * decode(texture(uMonTex, vLm));
  vec3 col = alb * E;
  // glossy highlights from the lamp and the monitor, scaled by how much light reaches here
  if (specK > 0.0) {
    float shininess = mix(8.0, 180.0, gloss);
    vec3 Lb = normalize(uBulbPos - vPos), Hb = normalize(Lb + V);
    vec3 Lm = normalize(uMonC - vPos), Hm = normalize(Lm + V);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
    float lum = dot(E, vec3(0.3, 0.5, 0.2));
    vec3 s = vec3(1.0, 0.7, 0.42) * uLamp * pow(max(dot(n, Hb), 0.0), shininess) * 2.0
           + uMon * uMonTint * pow(max(dot(n, Hm), 0.0), shininess) * 1.6;
    col += s * specK * (0.4 + fres * 4.0) * clamp(lum * 3.0, 0.15, 1.5);
  }
  col += emit;
  o = vec4(col * uExposure, 1.0);
}`;

// the monitor's and the laptop's pictures: a canvas texture behind glass; turning on like a tube
export const SCREEN_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aUv;
uniform mat4 uVP;
out vec2 vUv; out vec3 vPos; out vec3 vNrm;
void main() { vUv = aUv; vPos = aPos; vNrm = aNrm; gl_Position = uVP * vec4(aPos, 1.0); }`;

export const SCREEN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vPos; in vec3 vNrm;
uniform sampler2D uTex;
uniform float uOn, uOpen, uExposure, uTime, uBright;
uniform vec3 uEye;
out vec4 o;
${COMMON}
void main() {
  vec3 n = normalize(vNrm), V = normalize(uEye - vPos);
  // turning on: a bright line that opens out from the middle, then the picture settles
  float yy = abs(vUv.y - 0.5) * 2.0;
  float open = smoothstep(yy - 0.02, yy + 0.02, uOpen);
  vec3 pic = pow(texture(uTex, vec2(vUv.x, 1.0 - vUv.y)).rgb, vec3(2.2));
  float line = (1.0 - smoothstep(0.0, 0.03, abs(vUv.y - 0.5))) * (1.0 - smoothstep(0.0, 1.0, uOpen)) * step(0.001, uOn);
  vec3 c = pic * uOn * open * uBright + vec3(0.9, 0.95, 1.0) * line * 3.0;
  c *= 1.0 - 0.06 * step(0.5, fract(vUv.y * 360.0)) * uOn;
  // dark glass: a faint reflection of the room (the lamp's warm glow from the left)
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 R = reflect(-V, n);
  vec3 refl = vec3(0.02, 0.018, 0.016) + vec3(0.25, 0.15, 0.07) * pow(max(dot(R, normalize(vec3(-0.85, 0.15, 0.5))), 0.0), 6.0);
  c += refl * (0.3 + fres * 2.0);
  o = vec4(c * uExposure, 1.0);
}`;

// the view out of the window: dusk over a lake with hills, drawn on a far plane
export const OUTSIDE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
out vec3 vPos;
void main() { vPos = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`;

export const OUTSIDE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos;
uniform vec3 uEye;
uniform float uTime, uExposure, uSky;
out vec4 o;
${COMMON}
float hills(float x, float s, float h) { return h * (0.55 * fbm(vec2(x * s, 1.7 * s)) + 0.45 * sin(x * s * 1.3 + s)); }
void main() {
  vec3 d = normalize(vPos - uEye);
  // where the ray would be at the far shore: elevation angle and a horizontal coordinate
  float ax = atan(d.x, -d.z), el = d.y / length(d.xz);
  vec3 c = duskSky(vec3(d.x, max(el, 0.0), d.z));
  // a few thin clouds catching the last light, drifting
  float cl = fbm(vec2(ax * 4.0 + uTime * 0.004, el * 14.0)) * smoothstep(0.05, 0.25, el) * (1.0 - smoothstep(0.3, 0.6, el));
  c = mix(c, vec3(1.1, 0.55, 0.45) * 0.9, smoothstep(0.55, 0.8, cl) * 0.6);
  // stars coming out high up
  vec2 sg = floor(vec2(ax, el) * 300.0);
  float st = step(0.9975, hash12(sg)) * smoothstep(0.25, 0.5, el) * (0.6 + 0.4 * sin(uTime * 2.0 + hash12(sg + 3.0) * 30.0));
  c += vec3(st) * 0.8;
  // far hills, then nearer ones, darker and bluer with distance
  float h1 = 0.035 + hills(ax, 3.0, 0.025), h2 = 0.012 + hills(ax + 4.0, 6.5, 0.03);
  float water = -0.004;
  if (el < h1) c = mix(vec3(0.19, 0.16, 0.26), duskSky(vec3(d.x, 0.04, d.z)), 0.35);
  if (el < h2) c = vec3(0.075, 0.07, 0.11);
  // lights in a few houses on the far shore
  if (el < h2 && el > water) {
    vec2 g = vec2(ax * 160.0, 0.0);
    float id = hash12(vec2(floor(g.x), 1.0));
    float hy = water + 0.004 + id * 0.008;
    float dot_ = step(0.93, id) * (1.0 - smoothstep(0.0, 0.0015, length(vec2(fract(g.x) - 0.5, (el - hy) * 160.0) * vec2(0.006, 0.006 * 160.0 / 160.0))));
    c += vec3(1.6, 0.85, 0.4) * dot_ * (0.85 + 0.15 * sin(uTime * 3.0 + id * 50.0));
  }
  // the lake: the sky mirrored, broken by slow ripples
  if (el < water) {
    float depth = water - el;
    vec2 rp = vec2(ax * 40.0, 1.0 / max(depth, 0.002) * 0.4);
    float rip = fbm(rp + vec2(uTime * 0.05, uTime * 0.12)) - 0.5;
    float mel = -el + water * 2.0 + rip * depth * 0.6;
    vec3 refl = duskSky(vec3(d.x, mel, d.z));
    if (mel < h1) refl = vec3(0.12, 0.1, 0.17);
    if (mel < h2) refl = vec3(0.05, 0.05, 0.08);
    c = refl * 0.7 + vec3(0.01, 0.015, 0.03);
    c += vec3(1.2, 0.5, 0.2) * 0.3 * smoothstep(0.6, 1.0, rip + 0.5) * exp(-depth * 30.0) * pow(max(dot(normalize(d.xz), normalize(vec2(0.42, -1.0))), 0.0), 8.0);
  }
  o = vec4(c * uSky * uExposure, 1.0);
}`;

// glass in the window: a little tint and reflection, drawn blended over the view
export const GLASS_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos;
uniform vec3 uEye;
uniform float uExposure, uLamp;
out vec4 o;
void main() {
  vec3 V = normalize(uEye - vPos), n = vec3(0, 0, 1);
  float fres = 0.04 + 0.96 * pow(1.0 - abs(V.z), 5.0);
  // the room's warm lamp, seen in the glass
  vec3 R = reflect(-V, n);
  float lamp = pow(max(dot(normalize(R), normalize(vec3(-0.93, 0.0, 0.37))), 0.0), 600.0);
  vec3 c = vec3(0.05, 0.045, 0.04) + vec3(1.0, 0.7, 0.4) * lamp * uLamp * 3.0;
  o = vec4(c * uExposure, 0.1 + fres * 0.5);
}`;

// dust in the air: points that drift, bright where the light is
export const DUST_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec4 aSeed;
uniform mat4 uVP;
uniform float uTime, uPx, uMon;
uniform vec3 uBulbPos, uMonC;
out vec3 vCol;
void main() {
  vec3 p = vec3(-2.3, 0.1, -2.1) + aSeed.xyz * vec3(4.6, 2.5, 3.6);
  p += vec3(sin(uTime * 0.07 + aSeed.w * 40.0) * 0.12, mod(uTime * 0.012 * (0.5 + aSeed.w), 1.0) * 0.3 - 0.15, cos(uTime * 0.05 + aSeed.w * 30.0) * 0.1);
  // light here: the lamp's pools above and below the shade, the window, the monitor's beam
  float dl = length(p - uBulbPos), up = abs(p.y - uBulbPos.y);
  float lamp = 0.9 / (1.0 + dl * dl * 6.0) * smoothstep(0.08, 0.3, up);
  float win = smoothstep(0.8, 1.8, p.x) * smoothstep(-0.6, -2.1, p.z) * 0.3;
  vec3 dm = p - uMonC;
  float mon = uMon * 0.5 * smoothstep(0.0, -0.3, -dm.z) / (1.0 + dot(dm, dm) * 8.0);
  vCol = vec3(1.0, 0.7, 0.45) * lamp + vec3(0.55, 0.45, 0.6) * win + vec3(0.6, 0.7, 1.0) * mon;
  vec4 cp = uVP * vec4(p, 1.0);
  gl_Position = cp;
  gl_PointSize = clamp(uPx * (0.9 + aSeed.w) / cp.w, 1.0, 5.0);
}`;
export const DUST_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vCol;
uniform float uExposure;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float a = exp(-dot(q, q) * 14.0);
  o = vec4(vCol * a * 0.35 * uExposure, 0.0);
}`;

// ---------------------------------------------------------------- the finish
export const QUAD_VS = /* glsl */ `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
out vec4 o;
void main() {
  vec3 c = vec3(0);
  for (int y = -1; y <= 1; y += 2) for (int x = -1; x <= 1; x += 2) c += texture(uSrc, vUV + vec2(x, y) * uTexel).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  o = vec4(c * smoothstep(0.75, 2.0, l), 1.0);
}`;
export const DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUV).rgb * 0.25;
  c += (texture(uSrc, vUV + uTexel * vec2(-1, -1)).rgb + texture(uSrc, vUV + uTexel * vec2(1, -1)).rgb + texture(uSrc, vUV + uTexel * vec2(-1, 1)).rgb + texture(uSrc, vUV + uTexel * vec2(1, 1)).rgb) * 0.1875;
  o = vec4(c, 1.0);
}`;
export const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc, uB1, uB2, uB3;
uniform float uTime, uFade;
uniform vec2 uRes;
out vec4 o;
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x) { const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
void main() {
  vec2 c = vUV - 0.5;
  vec2 off = c * dot(c, c) * 0.004;
  vec3 col = vec3(texture(uSrc, vUV + off).r, texture(uSrc, vUV).g, texture(uSrc, vUV - off).b);
  col += texture(uB1, vUV).rgb * 0.22 + texture(uB2, vUV).rgb * 0.28 + texture(uB3, vUV).rgb * 0.38;
  col *= 1.0 - dot(c, c) * 0.7;
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  col += (hash(gl_FragCoord.xy + fract(uTime * 7.0) * 113.0) - 0.5) * 0.022;
  o = vec4(col * uFade, 1.0);
}`;
