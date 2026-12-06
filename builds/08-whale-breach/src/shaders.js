// src/shaders.js
// @scene light
// Every shader in the film. Shared pieces first: the sunrise sky (also what the sea reflects and
// the haze the distance fades into), noise, and the light on wet skin.

export const COMMON = /* glsl */ `
precision highp float;
uniform vec3 uSun;          // toward the sun
uniform vec3 uEye;
uniform float uTime;
uniform highp int uZero;          // always 0: loops start from it so the Windows compiler cannot unroll them
#define PI 3.14159265
const vec3 SUNCOL = vec3(1.0, 0.66, 0.40) * 3.4;

float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = uZero; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }

// The sunrise sky in direction d: warm at the horizon, deep blue overhead, a glow round the sun,
// a pink band opposite it, and a few thin clouds lit from below.
vec3 sky(vec3 d, bool withSun) {
  float e = max(d.y, 0.0);
  float mu = dot(d, uSun);
  vec3 zen = vec3(0.10, 0.19, 0.38), hor = vec3(1.0, 0.56, 0.33), mid = vec3(0.52, 0.47, 0.55);
  // the warm horizon is strongest toward the sun
  float toward = 0.5 + 0.5 * dot(normalize(d.xz + 1e-4), normalize(uSun.xz));
  vec3 h = mix(vec3(0.62, 0.44, 0.48), hor, pow(toward, 1.6));
  vec3 c = mix(h, mid, smoothstep(0.0, 0.12, e));
  c = mix(c, zen, smoothstep(0.08, 0.6, e));
  // the glow round the sun, and the sun
  c += vec3(1.0, 0.55, 0.25) * (pow(max(mu, 0.0), 6.0) * 0.55 + pow(max(mu, 0.0), 60.0) * 1.4);
  if (withSun) c += SUNCOL * 14.0 * smoothstep(0.99955, 0.99975, mu);
  // the belt of pink opposite the sun
  c += vec3(0.30, 0.12, 0.16) * exp(-pow((e - 0.06) / 0.05, 2.0)) * pow(max(-mu, 0.0), 1.5);
  // thin clouds, lit from below near the sun
  if (d.y > 0.015) {
    vec2 q = d.xz / (d.y + 0.08) * 1.6 + vec2(uTime * 0.004, 0.0);
    float n = fbm(q * vec2(0.6, 2.2));
    float cl = smoothstep(0.55, 0.82, n) * smoothstep(0.015, 0.06, d.y) * (1.0 - smoothstep(0.25, 0.45, d.y));
    vec3 lit = mix(vec3(0.42, 0.30, 0.40), vec3(1.25, 0.62, 0.36), pow(max(mu, 0.0), 2.0));
    c = mix(c, lit, cl * 0.75);
  }
  return c;
}
// distance haze: the far sea melts into the horizon sky
vec3 haze(vec3 col, vec3 p) {
  vec3 d = p - uEye; float dist = length(d);
  float f = 1.0 - exp(-dist / 1400.0);
  vec3 hc = sky(normalize(vec3(d.x, 0.012, d.z)), false);
  return mix(col, hc, clamp(f * 1.15, 0.0, 1.0));
}
float ggx(vec3 n, vec3 h, float r) { float a = r * r, a2 = a * a, nh = max(dot(n, h), 0.0); float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
`;

// ---------------------------------------------------------------- the sky behind everything
export const SKY_VS = /* glsl */ `#version 300 es
out vec2 vNdc;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vNdc = p * 2.0 - 1.0; gl_Position = vec4(vNdc, 0.9999, 1.0); }`;
export const SKY_FS = /* glsl */ `#version 300 es
${COMMON}
in vec2 vNdc; uniform mat4 uInvVP; out vec4 o;
void main() {
  vec4 a = uInvVP * vec4(vNdc, -1.0, 1.0), b = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(b.xyz / b.w - a.xyz / a.w);
  o = vec4(sky(d, true), 1.0);
}`;

// ---------------------------------------------------------------- the whale
export const WHALE_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNrm; layout(location = 2) in float aKind;
uniform mat4 uVP; uniform vec3 uC; uniform mat3 uR;
uniform float uBend, uFin;
uniform vec3 uHinge;
out vec3 vWorld; out vec3 vN; out vec3 vLocal; out float vKind;
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1, 0, 0, 0, c, s, 0, -s, c); }
void main() {
  vec3 p = aPos, n = aNrm;
  vLocal = aPos; vKind = aKind;
  // flippers swing about the body's length at their root
  if (aKind > 0.5 && aKind < 2.5) {
    float side = aKind < 1.5 ? 1.0 : -1.0;
    vec3 h = vec3(uHinge.xy, uHinge.z * side);
    mat3 r = rotX(-side * uFin);
    p = h + r * (p - h); n = r * n;
  }
  // the tail bends up and down: an offset that grows toward the flukes, and the slope turns it
  float s = clamp((1.5 - p.x) / 9.2, 0.0, 1.2);
  float dy = uBend * 1.6 * s * s;
  float slope = -uBend * 1.6 * 2.0 * s / 9.2;
  float ang = atan(slope);
  mat3 r = mat3(cos(ang), sin(ang), 0, -sin(ang), cos(ang), 0, 0, 0, 1);
  if (s > 0.0) { p = vec3(p.x, p.y + dy, p.z); n = r * n; }
  vec3 w = uC + uR * p;
  vWorld = w; vN = uR * n;
  gl_Position = uVP * vec4(w, 1.0);
}`;
export const WHALE_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vWorld; in vec3 vN; in vec3 vLocal; in float vKind;
uniform float uWet;
out vec4 o;
void main() {
  vec3 V = normalize(uEye - vWorld);
  vec3 n = normalize(vN);
  if (dot(n, V) < -0.2) n = -n;
  vec3 lp = vLocal;
  float kind = vKind;
  // ---- colour: dark above, white below; the flippers white; the flukes' undersides patterned
  float belly = smoothstep(-0.15, -0.75, lp.y + 0.25 * fbm(lp.xz * 0.7));
  vec3 dark = vec3(0.020, 0.022, 0.026), white = vec3(0.70, 0.71, 0.72);
  float mott = fbm(lp.xz * 1.3 + lp.y);
  vec3 col = mix(dark * (0.8 + 0.5 * mott), white * (0.82 + 0.25 * mott), belly * (1.0 - 0.45 * step(0.62, fbm(lp.xz * 0.9 + 4.0))));
  if (kind > 0.5 && kind < 2.5) {
    float topDark = smoothstep(0.4, 0.75, fbm(lp.xy * 1.6 + kind)) * 0.85;
    col = mix(white * (0.85 + 0.2 * mott), dark * 1.5, topDark * step(0.0, -dot(vN, vec3(0, 1, 0)) + 0.2) * 0.6);
  }
  if (kind > 2.5) {
    float under = step(0.0, -lp.y);
    float pat = smoothstep(0.45, 0.6, fbm(lp.xz * vec2(1.1, 0.8) + 9.0));
    col = mix(dark, mix(white, dark * 1.4, pat), under);
  }
  // ventral grooves: pleats from the chin back to the navel
  vec3 nb = n;
  if (kind < 0.5 && lp.x > -0.5 && lp.y < -0.55) {
    float g = sin(lp.z * 21.0 + 0.6 * sin(lp.x * 0.4));
    float fade = smoothstep(-0.5, 1.2, lp.x) * (1.0 - smoothstep(5.6, 6.2, lp.x)) * smoothstep(-0.55, -0.9, lp.y);
    col *= 1.0 - 0.45 * fade * smoothstep(0.55, 0.95, g);
    nb = normalize(n + fade * 0.25 * cos(lp.z * 21.0) * vec3(0.0, 0.0, 1.0));
  }
  // knobs on the head (tubercles) and barnacles on the chin and the flippers' edges
  if (kind < 0.5 && lp.x > 3.4) {
    vec2 cell = lp.xz * 2.6; vec2 id = floor(cell), f = fract(cell) - 0.5;
    float knob = step(0.55, h12(id)) * smoothstep(0.32, 0.0, length(f));
    nb = normalize(nb + vec3(f.x, 0.0, f.y) * knob * 1.4 * step(-0.2, lp.y));
    col = mix(col, vec3(0.16, 0.15, 0.14), knob * 0.5 * step(-0.2, lp.y));
  }
  float barn = smoothstep(0.72, 0.8, fbm(lp.xz * 6.0 + lp.y * 3.0)) * ((kind < 0.5 && lp.x > 4.4 && lp.y < -0.3) || (kind > 0.5 && kind < 2.5) ? 1.0 : 0.0);
  col = mix(col, vec3(0.5, 0.47, 0.42), barn * 0.7);
  // ---- light: low sun, the sky above, the dark sea below, wet skin
  vec3 Ln = uSun;
  float ndl = max(dot(nb, Ln), 0.0);
  vec3 skyUp = vec3(0.30, 0.36, 0.52), seaDown = vec3(0.05, 0.07, 0.08);
  vec3 amb = mix(seaDown, skyUp, nb.y * 0.5 + 0.5) * 0.9;
  vec3 c = col * (SUNCOL * ndl + amb);
  // wet: a sharp sheen of the sky and the sun, streaked where water runs off
  float streak = 0.6 + 0.4 * vnoise(vec2(lp.z * 9.0, lp.x * 0.8 - uTime * 2.0));
  vec3 H = normalize(V + Ln);
  float F = 0.03 + 0.97 * pow(1.0 - max(dot(nb, V), 0.0), 5.0);
  float rough = mix(0.32, 0.14, uWet * streak);
  c += SUNCOL * ggx(nb, H, rough) * F * ndl * 0.9 * uWet;
  c += sky(reflect(-V, nb), false) * F * (0.35 + 0.6 * uWet);
  // under the surface: the sea closes over it, green-blue, and darker with depth
  float depth = max(-vWorld.y, 0.0);
  vec3 water = vec3(0.012, 0.075, 0.085);
  c = mix(c, water * (0.6 + 0.6 * ndl), 1.0 - exp(-depth * 0.55));
  o = vec4(haze(c, vWorld), 1.0);
}`;

// ---------------------------------------------------------------- the sea
// A disc of rings round the camera, finer near it. Waves are a sum of Gerstner waves (water moves
// in circles, so crests are sharp and troughs broad), faded with distance before they alias.
export const WAVES = /* glsl */ `
const int NW = 8;
const vec4 WAVE[8] = vec4[](   // amplitude, wavelength, direction (radians), steepness
  vec4(0.42, 64.0, 0.25, 0.55), vec4(0.30, 41.0, 0.62, 0.6), vec4(0.18, 23.0, -0.28, 0.7), vec4(0.10, 14.0, 0.95, 0.7),
  vec4(0.06, 9.0, -0.7, 0.7), vec4(0.035, 5.6, 0.3, 0.6), vec4(0.022, 3.5, 1.4, 0.6), vec4(0.013, 2.2, -1.1, 0.5));
uniform vec4 uPierce;     // where the body breaks the surface (xz), its radius there, strength
uniform vec4 uImpact;     // impact centre (xz), seconds since impact (or -1), along-body direction angle
uniform vec2 uImpactHalf; // half length and half width of the body's landing patch
uniform vec3 uExit;       // where it left the water (xz) and seconds since

// distance outside the landing patch (an ellipse along the body), in metres
float patchDist(vec2 p) {
  vec2 d = p - uImpact.xy; float c = cos(uImpact.w), s = sin(uImpact.w);
  vec2 q = vec2(d.x * c + d.y * s, -d.x * s + d.y * c) / uImpactHalf;
  return (length(q) - 1.0) * mix(uImpactHalf.y, uImpactHalf.x, abs(q.x) / (length(q) + 1e-4));
}
// the sea surface at rest point xz: displacement and the whale's effect
vec3 seaDisp(vec2 xz, float fade) {
  vec3 d = vec3(0.0);
  for (int i = uZero; i < NW; i++) {
    vec4 w = WAVE[i];
    float k = 2.0 * PI / w.y, c = sqrt(9.81 / k), a = w.x * clamp(w.y * fade - 1.0, 0.0, 1.0);
    vec2 dir = vec2(cos(w.z), sin(w.z));
    float ph = k * dot(dir, xz) - c * k * uTime;
    d.xz += dir * (w.w / (k * float(NW))) * cos(ph) * clamp(w.y * fade - 1.0, 0.0, 1.0);
    d.y += a * sin(ph);
  }
  // a mound where the body pushes up through the surface
  if (uPierce.w > 0.0) { float r = length(xz - uPierce.xy); d.y += uPierce.w * 0.85 * exp(-pow((r - uPierce.z * 0.8) / 1.4, 2.0)); }
  // the landing: a hollow, then rings running out
  if (uImpact.z >= 0.0) {
    float t = uImpact.z, pd = patchDist(xz);
    d.y -= 1.3 * exp(-t * 2.2) * smoothstep(1.5, -1.0, pd);
    float front = 1.0 + 5.5 * t, rr = pd - front;
    d.y += 0.75 * exp(-t * 0.32) * exp(-pow(rr / (1.6 + 0.5 * t), 2.0)) * cos(rr * 1.6) * smoothstep(-2.0, 0.0, pd + 2.0);
  }
  // the hole it left behind when it came out: a ring running out from there too
  if (uExit.z > 0.0) {
    float t = uExit.z, r = length(xz - uExit.xy) - 1.5 - 4.5 * t;
    d.y += 0.35 * exp(-t * 0.5) * exp(-pow(r / (1.3 + 0.4 * t), 2.0)) * cos(r * 1.8);
  }
  return d;
}
`;
export const SEA_VS = /* glsl */ `#version 300 es
${COMMON}
${WAVES}
layout(location = 0) in vec2 aRing;   // radius, angle (a disc of rings centred under the camera)
uniform mat4 uVP;
out vec3 vWorld; out vec2 vRest; out float vFade;
void main() {
  vec2 xz = uEye.xz + aRing.x * vec2(cos(aRing.y), sin(aRing.y));
  float dist = aRing.x;
  float fade = 70.0 / max(dist, 1.0);           // wavelengths below dist / 70 fade out
  vec3 d = seaDisp(xz, fade);
  vec3 w = vec3(xz.x + d.x, d.y, xz.y + d.z);
  vWorld = w; vRest = xz; vFade = fade;
  gl_Position = uVP * vec4(w, 1.0);
}`;
export const SEA_FS = /* glsl */ `#version 300 es
${COMMON}
${WAVES}
in vec3 vWorld; in vec2 vRest; in float vFade;
uniform sampler2D uWhaleDepth;   // the depth of what is already drawn (the whale), to see it through the water
uniform vec2 uRes; uniform vec2 uNearFar;
out vec4 o;
float linDepth(float z) { float n = uNearFar.x, f = uNearFar.y; return 2.0 * n * f / (f + n - (z * 2.0 - 1.0) * (f - n)); }
void main() {
  vec3 V = normalize(uEye - vWorld);
  float dist = length(uEye - vWorld);
  // the normal from the displaced surface, plus fine ripples that fade with distance
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (n.y < 0.0) n = -n;
  float rip = clamp(1.0 - dist / 260.0, 0.0, 1.0);
  vec2 q = vRest * 0.9;
  float e = 0.05;
  float r0 = fbm(q + vec2(uTime * 0.35, uTime * 0.2)), r1 = fbm(q + vec2(e, 0.0) + vec2(uTime * 0.35, uTime * 0.2)), r2 = fbm(q + vec2(0.0, e) + vec2(uTime * 0.35, uTime * 0.2));
  n = normalize(n + vec3(r0 - r1, 0.0, r0 - r2) * 3.0 * rip);
  // ---- foam: where it landed, where it came out, and a few whitecaps
  float foam = 0.0, aer = 0.0;
  if (uImpact.z >= 0.0) {
    float t = uImpact.z, pd = patchDist(vRest);
    float extent = smoothstep(2.5 + 2.2 * t, -1.0, pd);
    float brk = fbm(vRest * 0.55 + t * 0.15) * 0.6 + fbm(vRest * 2.1 - t * 0.3) * 0.4;
    float age = exp(-t / 3.8);
    foam = max(foam, extent * smoothstep(0.62 - 0.4 * age, 0.85 - 0.35 * age, brk + 0.25 * age) * (0.35 + 0.65 * age));
    aer = max(aer, extent * exp(-t / 6.0));
    float ring = exp(-pow((pd - 1.0 - 5.5 * t) / 1.0, 2.0)) * exp(-t * 0.5);
    foam = max(foam, ring * smoothstep(0.5, 0.8, fbm(vRest * 1.7 + 3.0)));
  }
  if (uExit.z > 0.0) {
    float t = uExit.z, r = length(vRest - uExit.xy);
    float ext = smoothstep(3.0 + 1.6 * t, 0.5, r) * exp(-t / 4.5);
    foam = max(foam, ext * smoothstep(0.5, 0.75, fbm(vRest * 1.1 + t * 0.2)));
    aer = max(aer, ext);
  }
  if (uPierce.w > 0.0) {
    float r = length(vRest - uPierce.xy);
    float boil = exp(-pow((r - uPierce.z) / 1.7, 2.0)) * uPierce.w;
    foam = max(foam, boil * smoothstep(0.35, 0.65, fbm(vRest * 1.6 + uTime * 1.5)));
    aer = max(aer, boil);
  }
  foam = max(foam, smoothstep(0.86, 0.94, fbm(vRest * 0.12 + uTime * 0.05)) * smoothstep(0.1, 0.35, vWorld.y) * 0.5 * rip);
  // ---- light
  float cosV = max(dot(n, V), 0.0);
  float F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
  vec3 refl = sky(reflect(-V, n), false);
  vec3 deep = vec3(0.004, 0.026, 0.040);
  // light passing through the backs of waves toward the camera, and through aerated water
  float sss = pow(max(dot(-V, uSun) * 0.5 + 0.5, 0.0), 3.0) * clamp(vWorld.y * 1.4 + 0.3, 0.0, 1.0);
  vec3 body = deep + vec3(0.0, 0.10, 0.09) * sss * 0.9 + vec3(0.03, 0.17, 0.16) * aer * 0.6;
  vec3 c = mix(body, refl, F);
  // the sun's glitter: rougher with distance (the ripples blur together)
  float rough = mix(0.06, 0.22, clamp(dist / 900.0, 0.0, 1.0));
  vec3 H = normalize(V + uSun);
  c += SUNCOL * ggx(n, H, rough) * F * 0.55;
  // foam is rough and white, lit by the sun and the sky
  vec3 foamCol = vec3(0.85, 0.86, 0.86) * (SUNCOL * max(dot(n, uSun), 0.0) * 0.6 + vec3(0.30, 0.36, 0.50) * 0.9);
  c = mix(c, foamCol, clamp(foam, 0.0, 1.0));
  c = haze(c, vWorld);
  // see the whale through the water when it is just under the surface
  float behind = linDepth(texture(uWhaleDepth, gl_FragCoord.xy / uRes).r) - dist;
  float T = behind > 0.0 && behind < 60.0 ? exp(-behind * 0.45) * (1.0 - F) * (1.0 - foam) : 0.0;
  o = vec4(c * (1.0 - T), T);     // blended as src + dst * alpha: the whale shows through
}`;

// ---------------------------------------------------------------- spray and mist
// Each drop is planned at load (when it leaves, from where, how fast); its place at any time is a
// formula (thrown, with air drag), so the shot can be scrubbed and the spray is always the same.
export const SPRAY_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 aBirth;   // origin xyz, birth time
layout(location = 1) in vec4 aVel;     // velocity xyz, size (m)
layout(location = 2) in vec4 aMisc;    // drag, life (s), kind (0 drop, 1 mist), seed
uniform mat4 uVP; uniform float uTime; uniform vec3 uEye; uniform float uPx; uniform float uWind;
out float vAlpha; out float vKind; out vec3 vWorld; out float vSeed; out float vAge;
void main() {
  float t = uTime - aBirth.w;
  vKind = aMisc.z; vSeed = aMisc.w;
  if (t < 0.0 || t > aMisc.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }
  float k = aMisc.x;
  vec3 g = vec3(0.0, aMisc.z > 0.5 ? 0.35 : -9.81, 0.0);
  vec3 vt = aVel.xyz - g / k;
  vec3 p = aBirth.xyz + vt * (1.0 - exp(-k * t)) / k + g / k * t;
  p.x += uWind * t * t * (aMisc.z > 0.5 ? 0.25 : 0.04);
  // drops end when they fall back into the sea
  float life = t / aMisc.y;
  float alpha = aMisc.z > 0.5 ? smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.35, 1.0, life)) : (1.0 - smoothstep(0.7, 1.0, life));
  if (aMisc.z < 0.5 && p.y < -0.05 && t > 0.08) alpha = 0.0;
  float size = aVel.w * (aMisc.z > 0.5 ? (1.0 + 2.2 * sqrt(t)) : 1.0);
  vec4 clip = uVP * vec4(p, 1.0);
  gl_Position = clip;
  gl_PointSize = clamp(size * uPx / max(clip.w, 0.1), 1.0, 160.0);
  // a drop smaller than a pixel: keep its light, spread over the pixel
  vAlpha = alpha * min(1.0, size * uPx / max(clip.w, 0.1));
  vWorld = p; vAge = t;
}`;
export const SPRAY_FS = /* glsl */ `#version 300 es
${COMMON}
in float vAlpha; in float vKind; in vec3 vWorld; in float vSeed; in float vAge;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  vec3 V = normalize(uEye - vWorld);
  // water scatters light mostly forward: spray between us and the low sun glows
  float mu = dot(-V, uSun);
  float g = vKind > 0.5 ? 0.55 : 0.75;
  float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) / (4.0 * PI);
  vec3 skyC = vec3(0.32, 0.38, 0.52);
  vec3 c;
  float a;
  if (vKind > 0.5) {
    float soft = exp(-r2 * 2.6) * (0.75 + 0.5 * vnoise(q * 2.0 + vSeed * 13.0 + vAge * 0.4));
    c = SUNCOL * hg * 3.2 + skyC * 0.55;
    a = soft * vAlpha * 0.16;
  } else {
    float soft = exp(-r2 * 3.0);
    c = SUNCOL * hg * 5.0 + skyC * 0.6;
    a = soft * vAlpha * 0.55;
  }
  c = haze(c, vWorld);
  o = vec4(c * a, a);     // premultiplied
}`;

// ---------------------------------------------------------------- far life: gulls and a distant blow
export const BIRD_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;   // a bird shape: body and two wings (wing vertices have |z| > 0.1)
layout(location = 1) in vec4 aInst;  // start xyz, phase
uniform mat4 uVP; uniform float uTime;
out float vShade;
void main() {
  float t = uTime + aInst.w * 3.0;
  vec3 c = aInst.xyz + vec3(t * 9.0, sin(t * 0.7 + aInst.w * 6.0) * 1.2, cos(t * 0.31 + aInst.w) * 4.0);
  vec3 p = aPos;
  float flap = sin(t * 5.2 + aInst.w * 20.0) * (0.55 + 0.45 * sin(t * 0.5 + aInst.w * 7.0));
  if (abs(p.z) > 0.1) p.y += abs(p.z) * flap * 0.55;
  vShade = 0.5 + 0.5 * p.y;
  gl_Position = uVP * vec4(c + p * 1.1, 1.0);
}`;
export const BIRD_FS = /* glsl */ `#version 300 es
precision highp float;
in float vShade; out vec4 o;
void main() { o = vec4(vec3(0.05, 0.045, 0.05) * (0.8 + 0.4 * vShade), 1.0); }`;

// ---------------------------------------------------------------- the grade (in the post mix)
export const GRADE = {
  uniforms: 'uniform float uLift;',
  body: `vec3 c = texture(uL0, vUv).rgb;
  // a sunrise grade: shadows cooler toward teal, highlights warmer
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c * vec3(0.92, 1.0, 1.06), c * vec3(1.06, 0.99, 0.92), smoothstep(0.05, 1.2, l));
  c += vec3(0.004, 0.006, 0.008) * uLift;
  o = vec4(c, 1.0);`,
};
