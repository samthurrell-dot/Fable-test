// src/shaders.js
// GLSL for the table scene. One light model shared by everything:
//   sun       a low morning sun through a window with glazing bars (the window is worked out
//             exactly per point, so the bars cast crisp-then-soft shadows wherever they fall)
//   room      light from the window opening and the room, as a function of direction (roomEnv)
//   baked     the table carries sun visibility and room light in a light atlas; props carry room
//             light per vertex; toys carry ambient occlusion per vertex (all made at load)
//   live      toys see a cube map of the baked table, so they reflect it; toys cast shadows live

export const COMMON = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
#define PI 3.14159265
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec4 uWin;      // x0 x1 y0 y1 of the window opening
uniform vec4 uWinBars;  // col1 col2 row bar-width
uniform float uWinZ;

float barMask(float d, float w, float pen) { return smoothstep(w * 0.5 - pen, w * 0.5 + pen, abs(d)); }

// How much of the sun's disc reaches p through the window (0..1).
float windowLight(vec3 p) {
  float t = (uWinZ - p.z) / uSunDir.z;
  if (t < 0.0) return 0.0;
  vec3 q = p + uSunDir * t;
  float pen = 0.003 + t * 0.006;
  float m = smoothstep(-pen, pen, q.x - uWin.x) * smoothstep(-pen, pen, uWin.y - q.x)
          * smoothstep(-pen, pen, q.y - uWin.z) * smoothstep(-pen, pen, uWin.w - q.y);
  m *= barMask(q.x - uWinBars.x, uWinBars.w, pen) * barMask(q.x - uWinBars.y, uWinBars.w, pen) * barMask(q.y - uWinBars.z, uWinBars.w, pen);
  return m;
}

vec3 skyThroughWindow(vec3 d) {
  vec3 hi = vec3(0.62, 0.78, 1.0), lo = vec3(1.0, 0.97, 0.9);
  return mix(lo, hi, clamp(d.y * 1.3, 0.0, 1.0)) * 3.2;
}

// Light arriving from direction d at the middle of the table. rough widens the window's edges.
vec3 roomEnv(vec3 d, float rough) {
  vec3 col;
  if (d.y >= 0.0) col = mix(vec3(0.36, 0.33, 0.29), vec3(0.30, 0.29, 0.28), d.y) * 0.95;
  else col = mix(vec3(0.42, 0.29, 0.18), vec3(0.12, 0.08, 0.05), clamp(-d.y * 3.0, 0.0, 1.0)) * 0.8;
  if (d.z > 0.02) {
    vec2 q = d.xy / d.z * uWinZ + vec2(0.0, 0.03);
    float pen = 0.01 + rough * rough * 1.4;
    float m = smoothstep(-pen, pen, q.x - uWin.x) * smoothstep(-pen, pen, uWin.y - q.x)
            * smoothstep(-pen, pen, q.y - uWin.z) * smoothstep(-pen, pen, uWin.w - q.y);
    float bars = barMask(q.x - uWinBars.x, uWinBars.w, pen) * barMask(q.x - uWinBars.y, uWinBars.w, pen) * barMask(q.y - uWinBars.z, uWinBars.w, pen);
    m *= mix(1.0, bars, 1.0 - rough);
    col = mix(col, skyThroughWindow(d) * mix(1.0, 0.75, rough), m);
  }
  return col;
}

float D_GGX(float NoH, float a) { float a2 = a * a; float f = (NoH * a2 - NoH) * NoH + 1.0; return a2 / (PI * f * f + 1e-7); }
float V_Smith(float NoV, float NoL, float a) {
  float a2 = a * a;
  float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2), gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / (gv + gl + 1e-6);
}
vec3 F_Schlick(vec3 f0, float VoH) { return f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0); }
vec3 envBRDF(vec3 f0, float rough, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = rough * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  vec2 AB = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * AB.x + AB.y;
}
// specular from the sun for one layer
vec3 sunSpec(vec3 N, vec3 V, vec3 L, vec3 f0, float rough) {
  vec3 H = normalize(V + L);
  float NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 1e-3), NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  float a = max(rough * rough, 0.002);
  return D_GGX(NoH, a) * V_Smith(NoV, NoL, a) * F_Schlick(f0, VoH) * NoL;
}

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// Holes of the enamel colander, from its lathe coordinates (u round, v up the profile).
bool colanderHole(vec2 uv, vec3 wp, vec3 centre, float R) {
  if (uv.y < 0.14 || uv.y > 0.86) return false;
  float rings = 15.0;
  float k = floor(uv.y * rings), fv = fract(uv.y * rings);
  float r = length(wp.xz - centre.xz) / R;
  float n = floor(r * 46.0) + 4.0;
  float fu = fract(uv.x * n + k * 0.5);
  vec2 d = vec2((fu - 0.5) * 1.9, fv - 0.5);
  return dot(d, d) < 0.085;
}
`;

// ---------------------------------------------------------------- main pass
export const MAIN_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec2 aUV2;
layout(location = 4) in vec4 aBake;
uniform mat4 uVP, uModel;
out vec3 vPos; out vec3 vNrm; out vec2 vUV; out vec2 vUV2; out vec4 vBake; out vec3 vLocal;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vPos = wp.xyz; vLocal = aPos;
  vNrm = normalize(mat3(uModel) * aNrm);
  vUV = aUV; vUV2 = aUV2; vBake = aBake;
  gl_Position = uVP * wp;
}`;

export const MAIN_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos; in vec3 vNrm; in vec2 vUV; in vec2 vUV2; in vec4 vBake; in vec3 vLocal;
uniform vec3 uCam;
uniform int uKind;          // 0 tin, 1 wood, 2 matte (cloth, paper, paint), 3 ceramic, 4 metal, 5 butter, 6 glow
uniform int uLight;         // 0 table atlas, 1 per-vertex room light, 2 toy (cube map, vertex AO), 3 far (flat)
uniform sampler2D uTex, uData, uLM;
uniform samplerCube uEnv;
uniform sampler2DShadow uStatic, uDyn;
uniform mat4 uStaticMat, uDynMat;
uniform int uHasTex, uHasData, uHoles, uDots, uBand, uCapture;
uniform vec3 uColor, uTint;
uniform float uRough, uCoat, uStrength, uEnvLod;
uniform vec2 uUVScale;
uniform vec4 uColander;     // centre xyz, radius
uniform vec4 uToys[4];      // contact shadows under each toy: x, z, radius, height of its underside
uniform vec4 uToyDir[4];    // forward x, z, length, 0
uniform float uTime;
uniform float uGhost;       // 1: the time-trial ghost, drawn as a fine screen of dots
out vec4 oColor;

mat3 cotangentFrame(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p);
  vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  return mat3(T * invmax, B * invmax, N);
}

float pcf(sampler2DShadow s, mat4 m, vec3 p, float texel, float radius) {
  vec4 c = m * vec4(p, 1.0);
  vec3 q = c.xyz / c.w * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float sum = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) sum += texture(s, vec3(q.xy + vec2(i, j) * texel * radius, q.z));
  return sum / 9.0;
}

// soft darkening on the ground under each toy (light from the room is blocked close to it)
float toyContact(vec3 p, vec3 n) {
  float o = 1.0;
  for (int i = 0; i < 4; i++) {
    vec4 t = uToys[i];
    if (t.z <= 0.0) continue;
    vec2 f = uToyDir[i].xy;
    vec2 d = p.xz - t.xy;
    vec2 l = vec2(dot(d, f), dot(d, vec2(-f.y, f.x)));
    float len = uToyDir[i].z;
    l.x = max(abs(l.x) - len * 0.32, 0.0);
    float dist = length(l / vec2(1.0, 0.85));
    float h = max(t.w - p.y, 0.0);
    float a = exp(-dist * dist / (t.z * t.z * 0.9)) * exp(-h * 40.0);
    o *= 1.0 - 0.72 * a * clamp(n.y, 0.0, 1.0);
  }
  return o;
}

void main() {
  if (uGhost > 0.5) { ivec2 gc = ivec2(gl_FragCoord.xy); if (((gc.x + gc.y) & 1) == 0) discard; }
  vec3 N = normalize(vNrm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCam - vPos);
  vec2 uv = vUV * uUVScale;
  vec3 albedo = uColor;
  vec4 tex = vec4(1.0);
  if (uHasTex == 1) { tex = texture(uTex, uv); albedo = pow(tex.rgb, vec3(2.2)) * uTint; }
  float rough = uRough, coat = uCoat;
  vec3 f0 = vec3(0.04);
  float metal = 0.0;
  vec4 data = uHasData == 1 ? texture(uData, uv) : vec4(0.5, 0.5, 0.0, 1.0);

  if (uHoles == 1 && colanderHole(vUV, vPos, uColander.xyz, uColander.w)) discard;

  // pressed lines (tin) and grain and seams (wood): bump from the data texture's height
  if (uHasData == 1) {
    mat3 TBN = cotangentFrame(N, vPos, uv);
    vec2 ts = vec2(textureSize(uData, 0));
    float h0 = data.r;
    float hx = texture(uData, uv + vec2(1.0 / ts.x, 0.0)).r, hy = texture(uData, uv + vec2(0.0, 1.0 / ts.y)).r;
    float k = uKind == 0 ? 1.4 : 0.35;
    vec3 bn = normalize(vec3(-(hx - h0) * k, -(hy - h0) * k, 1.0));
    N = normalize(TBN * bn);
  }

  float wear = 0.0, lacq = 0.0;
  if (uKind == 0) {
    wear = smoothstep(0.2, 0.8, data.g);
    lacq = smoothstep(0.3, 0.7, data.b);
    // enamel ink over a white coat: diffuse with a clear varnish
    rough = 0.32; coat = 1.0;
    // lacquer straight on tin: coloured metal
    metal = max(lacq, wear);
    f0 = mix(vec3(0.04), mix(albedo * 0.95 + 0.04, vec3(0.62, 0.63, 0.64), wear), metal);
    rough = mix(rough, mix(0.2, 0.36, wear), metal);
    coat = 1.0 - wear;
    albedo *= 1.0 - metal;
  } else if (uKind == 1) {
    rough = clamp(uRough * (0.6 + data.g), 0.15, 0.9);
  } else if (uKind == 3) {
    // glazes: a few patterns
    if (uDots == 1) { vec2 g = fract(vec2(atan(vLocal.z, vLocal.x) * 8.0, vLocal.y * 90.0)) - 0.5; albedo = mix(albedo, vec3(0.9, 0.88, 0.8), step(dot(g, g), 0.05)); }
    if (uBand == 1) albedo = mix(albedo, vec3(0.2, 0.35, 0.55), step(0.072, vLocal.y) * step(vLocal.y, 0.08));
    if (uHoles == 1) albedo = mix(albedo, vec3(0.17, 0.28, 0.5), step(vUV.y, 0.08));
    if (uHoles == 1) albedo *= 0.94 + 0.06 * hash12(floor(vUV * vec2(300.0, 60.0)));
  } else if (uKind == 4) {
    metal = 1.0; f0 = uColor; albedo = vec3(0.0);
  }

  // ----- light
  float NoL = dot(N, uSunDir);
  float sunVis = windowLight(vPos);
  vec3 room;
  float specOcc = 1.0;
  if (uLight == 0) {
    vec4 lm = texture(uLM, vUV2);
    sunVis *= lm.a;
    room = lm.rgb;
    specOcc = clamp(dot(lm.rgb, vec3(0.33)) * 3.0, 0.3, 1.0);
  } else if (uLight == 1) {
    sunVis *= pcf(uStatic, uStaticMat, vPos + N * 0.0015, 1.0 / 2048.0, 1.2);
    room = vBake.rgb;
    specOcc = clamp(vBake.a, 0.2, 1.0);
  } else if (uLight == 2) {
    sunVis *= pcf(uStatic, uStaticMat, vPos + N * 0.0008, 1.0 / 2048.0, 1.0);
    float ao = vBake.a;
    room = textureLod(uEnv, N, 5.5).rgb * max(ao, 0.12);
    specOcc = mix(ao, 1.0, 0.35);
  } else {
    room = roomEnv(N, 1.0) * 0.9;
    sunVis = 0.0;
  }
  if (uLight <= 1) {
    sunVis *= pcf(uDyn, uDynMat, vPos + N * 0.0006, 1.0 / 2048.0, 1.0);
    float c = toyContact(vPos, N);
    room *= c; specOcc *= c;
  }
  if (uLight == 2) sunVis *= pcf(uDyn, uDynMat, vPos + N * 0.0006, 1.0 / 2048.0, 0.8);

  vec3 col;
  if (uKind == 6) {
    col = albedo * uStrength;
  } else {
    float NoV = max(dot(N, V), 1e-3);
    vec3 R = reflect(-V, N);
    vec3 sunL = uSunCol * sunVis;
    // butter: light wraps round and sinks in a little
    float wrap = uKind == 5 ? 0.35 : 0.0;
    float diffL = max((NoL + wrap) / (1.0 + wrap), 0.0);
    vec3 diffuse = albedo * (sunL * diffL / PI + room);
    vec3 envSpec;
    if (uLight == 2 && uCapture == 0) envSpec = textureLod(uEnv, R, rough * uEnvLod).rgb;
    else envSpec = roomEnv(R, rough);
    vec3 base = diffuse * (1.0 - metal) + sunSpec(N, V, uSunDir, f0, rough) * sunL + envSpec * envBRDF(f0, rough, NoV) * specOcc;
    if (coat > 0.0) {
      vec3 cf = vec3(0.04);
      float crough = uKind == 0 ? 0.07 : (uKind == 1 ? 0.3 : max(0.05, uRough * 0.5));
      vec3 cEnv = (uLight == 2 && uCapture == 0) ? textureLod(uEnv, R, crough * uEnvLod).rgb : roomEnv(R, crough);
      vec3 Fc = envBRDF(cf, crough, NoV);
      base = base * (1.0 - Fc * coat) + coat * (sunSpec(N, V, uSunDir, cf, crough) * sunL + cEnv * Fc * specOcc);
    }
    col = base;
  }
  oColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- depth only (shadow maps, bake)
export const DEPTH_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUV;
uniform mat4 uVP, uModel;
out vec2 vUV; out vec3 vPos;
void main() { vec4 wp = uModel * vec4(aPos, 1.0); vPos = wp.xyz; vUV = aUV; gl_Position = uVP * wp; }`;
export const DEPTH_FS = /* glsl */ `#version 300 es
${COMMON}
in vec2 vUV; in vec3 vPos;
uniform int uHoles;
uniform vec4 uColander;
out vec4 o;
void main() { if (uHoles == 1 && colanderHole(vUV, vPos, uColander.xyz, uColander.w)) discard; o = vec4(1.0); }`;

// ---------------------------------------------------------------- bake into the table's light atlas
export const BAKE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 3) in vec2 aUV2;
uniform mat4 uModel;
out vec3 vPos; out vec3 vNrm;
void main() { vPos = (uModel * vec4(aPos, 1.0)).xyz; vNrm = mat3(uModel) * aNrm; gl_Position = vec4(aUV2 * 2.0 - 1.0, 0.0, 1.0); }`;

// per-vertex: each vertex is drawn as one point at its own pixel
export const BAKEV_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
uniform mat4 uModel;
uniform float uBase, uWidth, uHeight;
out vec3 vPos; out vec3 vNrm;
void main() {
  vPos = (uModel * vec4(aPos, 1.0)).xyz; vNrm = mat3(uModel) * aNrm;
  float id = float(gl_VertexID) + uBase;
  vec2 px = vec2(mod(id, uWidth), floor(id / uWidth)) + 0.5;
  gl_Position = vec4(px / vec2(uWidth, uHeight) * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

export const BAKE_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos; in vec3 vNrm;
uniform sampler2DShadow uMap;
uniform mat4 uMapMat;
uniform vec3 uDir;       // towards the light for this pass
uniform int uMode;       // 0 sun visibility into alpha, 1 room light into rgb, 2 ambient occlusion into alpha, 3 coverage, 4 room light and occlusion
uniform float uWeight;
uniform vec3 uRadiance;
uniform float uTexel;
out vec4 o;
void main() {
  vec3 n = normalize(vNrm);
  float cosT = dot(n, uDir);
  vec3 p = vPos + n * 0.0012 + uDir * 0.0004;
  vec4 c = uMapMat * vec4(p, 1.0);
  vec3 q = c.xyz / c.w * 0.5 + 0.5;
  float vis = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) vis += texture(uMap, vec3(q.xy + vec2(i, j) * uTexel * 0.7, q.z));
  vis /= 9.0;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) vis = 1.0;
  if (uMode == 3) { o = vec4(1.0); return; }
  if (uMode == 0) o = vec4(0.0, 0.0, 0.0, vis * uWeight);
  else if (uMode == 1) o = vec4(uRadiance * vis * max(cosT, 0.0) * uWeight, 0.0);
  else if (uMode == 4) o = vec4(uRadiance * vis * max(cosT, 0.0) * uWeight, max(cosT, 0.0) * vis * uWeight);
  else o = vec4(0.0, 0.0, 0.0, vis * max(cosT, 0.0) * uWeight);
}`;

export const QUAD_VS = /* glsl */ `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUV;
void main() { vec2 p = P[gl_VertexID]; vUV = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// fill texels the atlas did not cover from their neighbours (so filtering never reads black)
export const DILATE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc, uCover;
out vec4 o;
void main() {
  vec2 ts = 1.0 / vec2(textureSize(uSrc, 0));
  if (texture(uCover, vUV).r > 0.5) { o = texture(uSrc, vUV); return; }
  vec4 sum = vec4(0.0); float w = 0.0;
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) {
    vec2 q = vUV + vec2(i, j) * ts;
    float c = texture(uCover, q).r;
    sum += texture(uSrc, q) * c; w += c;
  }
  o = w > 0.0 ? sum / w : vec4(0.0);
}`;

// ---------------------------------------------------------------- sugar grains (instanced)
export const SUGAR_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 5) in vec4 aInst;   // x, z, turn, size
uniform mat4 uVP;
out vec3 vPos; out vec3 vNrm; flat out float vSeed;
void main() {
  float c = cos(aInst.z), s = sin(aInst.z);
  float c2 = cos(aInst.z * 1.7), s2 = sin(aInst.z * 1.7);
  vec3 p = aPos * aInst.w;
  p = vec3(p.x, p.y * c2 - p.z * s2, p.y * s2 + p.z * c2);
  p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vec3 n = aNrm;
  n = vec3(n.x, n.y * c2 - n.z * s2, n.y * s2 + n.z * c2);
  n = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
  vPos = p + vec3(aInst.x, 0.00035 * aInst.w, aInst.y);
  vNrm = n; vSeed = aInst.z;
  gl_Position = uVP * vec4(vPos, 1.0);
}`;
export const SUGAR_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos; in vec3 vNrm; flat in float vSeed;
uniform vec3 uCam;
uniform sampler2DShadow uStatic, uDyn;
uniform mat4 uStaticMat, uDynMat;
out vec4 o;
void main() {
  vec3 N = normalize(vNrm), V = normalize(uCam - vPos);
  vec4 c = uStaticMat * vec4(vPos + N * 0.001, 1.0); vec3 q = c.xyz / c.w * 0.5 + 0.5;
  float vis = windowLight(vPos) * texture(uStatic, q);
  c = uDynMat * vec4(vPos + N * 0.001, 1.0); q = c.xyz / c.w * 0.5 + 0.5;
  vis *= texture(uDyn, q);
  vec3 room = roomEnv(N, 1.0) * 0.9;
  vec3 alb = vec3(0.86, 0.85, 0.82);
  vec3 col = alb * (uSunCol * vis * max(dot(N, uSunDir), 0.0) / PI + room);
  // crystal faces flash: a sharp specular and light through the grain
  col += sunSpec(N, V, uSunDir, vec3(0.05), 0.05) * uSunCol * vis * 2.0;
  col += uSunCol * vis * pow(max(dot(-V, uSunDir), 0.0), 12.0) * 0.25;
  o = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- post: lens blur, bloom, film
export const COC_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uColor, uDepth;
uniform vec2 uNearFar;
uniform float uFocus, uAperture, uMaxCoc;
out vec4 o;
float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }
void main() {
  float z = lin(texture(uDepth, vUV).r);
  float coc = uAperture * (1.0 / uFocus - 1.0 / z) * uFocus;   // signed: negative is in front
  coc = clamp(coc, -uMaxCoc, uMaxCoc);
  o = vec4(texture(uColor, vUV).rgb, coc);
}`;

// gather blur at half size; samples on a golden-angle spiral, weighted by their own blur so sharp
// things behind do not bleed onto blurred things in front
export const DOF_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;     // rgb, a = signed coc in pixels (full size)
uniform vec2 uPx;           // one full-size pixel in uv
uniform float uMaxCoc;
out vec4 o;
void main() {
  vec4 c0 = texture(uSrc, vUV);
  float r0 = abs(c0.a);
  vec3 acc = vec3(0.0); float wsum = 0.0;
  const int N = 40;
  float ga = 2.39996323;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) / float(N);
    float r = sqrt(t) * uMaxCoc;
    vec2 off = vec2(cos(float(i) * ga), sin(float(i) * ga)) * r;
    vec4 s = texture(uSrc, vUV + off * uPx);
    float rs = abs(s.a);
    // a sample counts if its own blur reaches this pixel; in-front samples may spill over sharp
    float reach = s.a < 0.0 ? rs : min(rs, r0 * 1.2 + 0.5);
    float w = smoothstep(r - 1.0, r + 0.5, reach);
    // bright samples weigh a little more: round highlights (bokeh)
    float lum = dot(s.rgb, vec3(0.3, 0.6, 0.1));
    w *= 1.0 + smoothstep(1.2, 6.0, lum) * 2.0;
    acc += s.rgb * w; wsum += w;
  }
  vec3 blur = wsum > 0.0 ? acc / wsum : c0.rgb;
  o = vec4(blur, c0.a);
}`;

export const COMBINE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSharp, uBlur;
out vec4 o;
void main() {
  vec4 s = texture(uSharp, vUV);
  vec4 b = texture(uBlur, vUV);
  float coc = max(abs(s.a), abs(b.a) * (b.a < 0.0 ? 1.0 : 0.0));
  float k = smoothstep(0.6, 2.2, coc);
  o = vec4(mix(s.rgb, b.rgb, k), 1.0);
}`;

export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uPx;
out vec4 o;
void main() {
  vec3 c = vec3(0.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += texture(uSrc, vUV + vec2(i, j) * uPx * 1.5).rgb;
  c /= 9.0;
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  o = vec4(c * smoothstep(1.4, 5.0, l), 1.0);
}`;
export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uStep;
out vec4 o;
void main() {
  const float w[5] = float[5](0.227, 0.194, 0.121, 0.054, 0.016);
  vec3 c = texture(uSrc, vUV).rgb * w[0];
  for (int i = 1; i < 5; i++) { c += texture(uSrc, vUV + uStep * float(i)).rgb * w[i]; c += texture(uSrc, vUV - uStep * float(i)).rgb * w[i]; }
  o = vec4(c, 1.0);
}`;

export const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc, uBloom;
uniform float uExposure, uTime, uGrain, uFlash, uSepia;
uniform vec2 uRes;
out vec4 o;
vec3 aces(vec3 x) { const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 c = vUV - 0.5;
  float r2 = dot(c, c);
  // a touch of lateral colour at the edges
  vec2 ca = c * r2 * 0.012;
  vec3 col = vec3(texture(uSrc, vUV + ca).r, texture(uSrc, vUV).g, texture(uSrc, vUV - ca).b);
  col += texture(uBloom, vUV).rgb * 0.22;
  col *= uExposure;
  col *= 1.0 - r2 * 0.65;
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  // warm the shadows a little, as a colour print would
  col = mix(col, col * vec3(1.03, 1.0, 0.95), 1.0 - col);
  if (uSepia > 0.0) {
    // a toned silver print: firmer contrast than the colour picture, warm in the mids
    float l = dot(col, vec3(0.3, 0.59, 0.11));
    l = l * l * (3.0 - 2.0 * l) * 0.94 + 0.02;
    col = mix(col, vec3(l * 1.07, l * 0.97, l * 0.8), uSepia);
  }
  col += uFlash;
  float g = hash(gl_FragCoord.xy + fract(uTime * 7.13) * 400.0) - 0.5;
  col += g * uGrain * (0.6 + 0.4 * (1.0 - dot(col, vec3(0.33))));
  o = vec4(col, 1.0);
}`;

// dust in the sun: soft discs drawn straight onto the lens-blurred picture
export const DUST_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec4 aDust;   // x, y, z, seed
uniform mat4 uVP;
uniform float uTime, uFocus, uAperture, uPxScale;
uniform vec3 uCam;
out float vLight; out float vSize;
${COMMON}
void main() {
  vec3 p = aDust.xyz;
  float s = aDust.w;
  p += vec3(sin(uTime * 0.13 + s * 11.0) * 0.04, sin(uTime * 0.07 + s * 5.0) * 0.03 + mod(uTime * 0.004 + s, 1.0) * 0.0, cos(uTime * 0.11 + s * 7.0) * 0.04);
  vec4 c = uVP * vec4(p, 1.0);
  float z = c.w;
  float coc = abs(uAperture * (1.0 / uFocus - 1.0 / z) * uFocus);
  vSize = clamp(coc * 2.0, 1.5, 34.0) * uPxScale;
  vLight = windowLight(p) * (0.55 + 0.45 * sin(uTime * 2.0 + s * 40.0)) / (vSize * vSize * 0.08 + 1.0);
  gl_Position = c;
  gl_PointSize = vSize;
}`;
export const DUST_FS = /* glsl */ `#version 300 es
precision highp float;
in float vLight; in float vSize;
uniform vec3 uSunCol;
out vec4 o;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = smoothstep(1.0, 0.75, r) * (0.7 + 0.3 * smoothstep(0.5, 0.95, r));
  o = vec4(uSunCol * vLight * a * 0.012, 1.0);
}`;
