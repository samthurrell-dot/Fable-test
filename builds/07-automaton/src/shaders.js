// src/shaders.js
// Every surface of the automaton is shaded in its part's own space, so the grain, the ply layers,
// the brush strokes and the pencil lines move with the part and never swim.
// The rules of the medium: wood is never one flat colour (grain, rays, end grain darker); ply shows
// its layers only on cut edges; milk paint is matt and chalky, laid in strokes, and wears through to
// the limewood on edges and high spots; brass is warm, a little dull, with fine turning rings;
// pencil lines are thin, grey, a little shiny and uneven in pressure.

const NOISE = /* glsl */ `
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
uniform int uZero;   // always 0: loops start from it so the Windows shader compiler cannot unroll them
float fbm3(vec3 p) { float s = 0.0, a = 0.5; for (int i = uZero; i < 4; i++) { s += a * n3(p); p = p * 2.07 + 3.1; a *= 0.5; } return s; }
`;

export const SCENE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aAO;
uniform mat4 uModel, uVP, uLightVP;
out vec3 vLocal; out vec3 vLN; out vec3 vWorld; out vec3 vN; out vec2 vAO; out vec4 vSh;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vLocal = aPos; vLN = aNrm; vWorld = w.xyz;
  vN = mat3(uModel) * aNrm;
  vAO = aAO;
  vSh = uLightVP * w;
  gl_Position = uVP * w;
}`;

export const SCENE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vLocal; in vec3 vLN; in vec3 vWorld; in vec3 vN; in vec2 vAO; in vec4 vSh;
uniform int uMat, uPly, uPencil, uFlags;     // flags: 1 bands, 2 belly, 4 ruler, 8 selected, 16 glass
uniform vec3 uColor, uEye, uSunDir, uSunCol, uSkyCol, uBounceCol;
uniform float uAlpha, uTime, uSeed, uLampGlow;
uniform highp sampler2DShadow uShadow;
uniform vec2 uShadowTexel;
layout(location = 0) out vec4 oCol;
${NOISE}
#define PI 3.14159265

// ---- the window: a big soft rectangle to the left; used for reflections on brass and varnish
vec3 roomEnv(vec3 d, float rough) {
  vec3 room = mix(uBounceCol * 0.6, vec3(0.30, 0.28, 0.25), smoothstep(-0.3, 0.6, d.y));
  float w = smoothstep(0.55 - rough * 0.6, 0.95, dot(d, normalize(uSunDir + vec3(0.0, 0.05, 0.0))));
  return room + uSunCol * 0.55 * w;
}
// ---- the window itself: the light comes through four panes, so its glazing bars and frame throw
// soft shadows across the bench and the box (the further from the window, the softer)
float windowMask(vec3 w) {
  float t = (-75.0 - w.x) / min(uSunDir.x, -0.05);           // the window is in a wall at x = -75
  vec2 q = (w + uSunDir * t).zy - vec2(70.0, 80.5);           // centre of the opening (the box sits in one pane)
  float soft = 0.6 + t * 0.025;
  vec2 half_ = vec2(48.0, 46.0);
  float open = smoothstep(-soft, soft, half_.x - abs(q.x)) * smoothstep(-soft, soft, half_.y - abs(q.y));
  float bars = smoothstep(1.1 - soft, 1.1 + soft, abs(q.x)) * smoothstep(0.9 - soft, 0.9 + soft, abs(q.y));
  return open * bars;
}
float shadowAt(vec3 n) {
  vec3 p = vSh.xyz / vSh.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  float bias = 0.0012 + 0.002 * (1.0 - max(dot(n, uSunDir), 0.0));
  // a soft window shadow: a rotated disc of taps
  float s = 0.0, a = h13(vWorld * 37.0) * 6.283;
  mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
  for (int i = uZero; i < 12; i++) {
    float r = sqrt((float(i) + 0.5) / 12.0) * 2.6, th = float(i) * 2.39996;
    vec2 o = R * vec2(cos(th), sin(th)) * r * uShadowTexel;
    s += texture(uShadow, vec3(p.xy + o, p.z - bias));
  }
  return s / 12.0;
}

// ---- wood
// grain along local axis 'ax'; rings round it; fibres and pores; returns colour and a roughness tweak
vec3 woodColor(vec3 p, int ax, vec3 light, vec3 dark, float ringScale, float figure) {
  vec3 q = ax == 0 ? p.yzx : ax == 1 ? p.xzy : p;      // q.z runs along the grain
  float warp = fbm3(q * vec3(0.35, 0.35, 0.05) + uSeed) * 2.0;
  float ring = length(q.xy + vec2(23.0, 31.0) + warp) * ringScale;
  float r = fract(ring); r = smoothstep(0.0, 0.25, r) * (1.0 - smoothstep(0.6, 1.0, r));
  float fib = n3(q * vec3(9.0, 9.0, 0.35)) * 0.6 + n3(q * vec3(30.0, 30.0, 1.0)) * 0.4;
  float pores = smoothstep(0.78, 0.95, n3(q * vec3(55.0, 55.0, 4.0)));
  float t = clamp(r * figure + fib * 0.35 + pores * 0.25, 0.0, 1.0);
  return mix(light, dark, t);
}

// ---- pencil marks for a part (graphite: thin, grey, uneven pressure)
float lineSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float pencil(vec3 p, vec3 ln) {
  float d = 1e3;
  vec2 wob = vec2(n3(p * 3.0), n3(p * 3.0 + 9.0)) * 0.03;
  if (uPencil == 1 && ln.y > 0.9) { d = min(d, abs(p.z - 7.0 + wob.x)); d = min(d, abs(p.x + 14.0 + wob.y)); }
  if (uPencil == 2 && abs(ln.x) > 0.9) {
    vec2 q = p.zy - vec2(0.0, 6.0) + wob;
    d = min(d, lineSeg(q, vec2(-1.6, 0.0), vec2(1.6, 0.0))); d = min(d, lineSeg(q, vec2(0.0, -1.6), vec2(0.0, 1.6)));
    d = min(d, abs(p.y - 11.6 + wob.x) + step(2.5, abs(p.z)) * 9.0);
  }
  if ((uPencil == 3 || uPencil == 4) && abs(ln.z) > 0.9) {
    vec2 q = p.xy + wob;
    d = min(d, abs(q.x) + step(0.9, abs(q.y)) * 0.0); d = min(d, abs(q.y));
    d = min(d, abs(length(q) - 0.75));
    if (uPencil == 4) for (int i = uZero; i < 12; i++) { float a = float(i) * 0.5236; d = min(d, lineSeg(q, vec2(0.0), vec2(cos(a), sin(a)) * 3.2)); }
  }
  if (uPencil == 4 && abs(ln.x) > 0.9) {
    vec2 q = p.zy + wob;
    d = min(d, abs(length(q) - 3.2)); d = min(d, abs(q.x)); d = min(d, abs(q.y));
  }
  float press = 0.55 + 0.45 * n3(p * 1.3 + 4.0);
  return (1.0 - smoothstep(0.012, 0.03, d)) * press;
}

void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(uEye - vWorld);
  vec3 p = vLocal, ln = normalize(vLN);
  vec3 alb; float rough = 0.7, metal = 0.0, spec = 0.04;
  float occ = vAO.x, sky = vAO.y;

  // the wood colour, worked out once for bench, plywood and limewood (one copy of the code to compile)
  vec3 wood = vec3(0.0);
  if (uMat <= 2) {
    vec3 wp = uMat == 0 ? p + vec3(0.0, 0.0, floor(p.z / 17.5) * 13.7) : p;
    int wax = uMat == 0 ? 0 : uMat == 1 ? (uPly == 0 ? 2 : 0) : 1;
    vec3 wl = uMat == 0 ? vec3(0.62, 0.44, 0.29) : uMat == 1 ? vec3(0.86, 0.76, 0.6) : uColor * 1.05;
    vec3 wd = uMat == 0 ? vec3(0.42, 0.27, 0.16) : uMat == 1 ? vec3(0.74, 0.6, 0.43) : uColor * 0.82;
    float rs = uMat == 0 ? 0.9 : uMat == 1 ? 1.6 : 2.2, fg = uMat == 0 ? 0.7 : uMat == 1 ? 0.45 : 0.3;
    wood = woodColor(wp, wax, wl, wd, rs, fg);
  }
  if (uMat == 0) {
    // the bench: beech, oiled and worn, planks along x
    alb = wood;
    float seam = smoothstep(0.06, 0.0, abs(fract(p.z / 17.5) - 0.5) * 17.5 - 8.7);
    alb *= 1.0 - 0.5 * seam;
    alb *= 0.85 + 0.3 * fbm3(p * 0.08);
    // knocks, a ring stain, old pencil
    alb *= 1.0 - 0.18 * smoothstep(0.55, 0.75, fbm3(p * 0.6 + 7.0));
    float ringStain = abs(length(p.xz - vec2(-34.0, -14.0)) - 3.6);
    alb *= 1.0 - 0.14 * smoothstep(0.35, 0.0, ringStain) * step(0.4, n3(p * 2.0));
    rough = 0.55 + 0.25 * fbm3(p * 0.4);
    spec = 0.035;
  } else if (uMat == 1) {
    // birch plywood: pale face grain; layers on the cut edges
    vec3 ax = uPly == 0 ? vec3(1, 0, 0) : uPly == 1 ? vec3(0, 1, 0) : vec3(0, 0, 1);
    float face = abs(dot(ln, ax));
    vec3 faceCol = wood;
    float layer = dot(p, ax) / 0.13;
    float glue = smoothstep(0.12, 0.0, abs(fract(layer) - 0.5) - 0.42);
    vec3 edgeCol = mix(vec3(0.84, 0.73, 0.57), vec3(0.72, 0.6, 0.44), step(0.5, fract(layer * 0.5)));
    edgeCol = mix(edgeCol, vec3(0.48, 0.38, 0.27), glue * 0.75);
    edgeCol *= 0.92 + 0.12 * n3(p * vec3(3.0, 3.0, 3.0) * 4.0);
    alb = mix(edgeCol, faceCol, smoothstep(0.55, 0.85, face));
    rough = 0.62; spec = 0.035;
  } else if (uMat == 2) {
    // limewood: pale, close grained; turning rings on round parts
    alb = wood;
    alb *= 1.0 - 0.06 * smoothstep(0.4, 0.6, fract(p.y * 9.0 + n3(p * 4.0)));     // tool marks
    rough = 0.65; spec = 0.03;
  } else if (uMat == 3) {
    // brass: warm, slightly dull, fine rings from turning, darker in the hollows
    alb = vec3(0.86, 0.68, 0.38) * (0.85 + 0.2 * fbm3(p * 3.0));
    alb *= 0.9 + 0.1 * sin(dot(p, vec3(0.0, 1.0, 0.0)) * 80.0 + n3(p * 5.0) * 3.0);
    alb = mix(alb, vec3(0.42, 0.36, 0.24), smoothstep(0.35, 0.8, occ) * 0.6);
    rough = 0.3 + 0.12 * n3(p * 6.0); metal = 1.0;
  } else if (uMat == 4) {
    // milk paint: chalky, laid in strokes, worn through to the wood on edges and high spots
    vec3 c = uColor;
    if ((uFlags & 1) != 0) { float y = p.y; c = (y > 1.8 && y < 3.4) || (y > 5.0 && y < 6.6) ? vec3(0.62, 0.17, 0.14) : uColor; }
    if ((uFlags & 2) != 0) c = mix(c, vec3(0.78, 0.78, 0.74), smoothstep(-0.05, -0.5, p.y));
    float stroke = n3(p * vec3(1.2, 9.0, 9.0) + uSeed) * 0.6 + n3(p * vec3(2.0, 22.0, 22.0)) * 0.4;
    c *= 0.84 + 0.28 * stroke;
    c *= 0.94 + 0.1 * fbm3(p * 1.5);
    float wear = smoothstep(0.8, 0.92, fbm3(p * 2.4 + 3.0) + (0.1 - occ) * 0.5);
    alb = mix(c, vec3(0.86, 0.76, 0.6), wear * 0.85);
    rough = 0.88; spec = 0.025;
  } else if (uMat == 11) {
    // PVA glue squeezed out of a joint and left: amber where thick, glossy, a little uneven
    alb = vec3(0.72, 0.58, 0.36) * (0.85 + 0.25 * n3(p * 6.0)); rough = 0.22; spec = 0.05;
  } else if (uMat == 5) {
    alb = vec3(0.86, 0.82, 0.74) * (0.85 + 0.15 * sin(p.x * 40.0 + p.y * 40.0)); rough = 0.9;
  } else if (uMat == 6) {
    // the wall behind: lime plaster, slightly uneven
    alb = uColor * (0.9 + 0.12 * fbm3(p * 0.07) + 0.04 * n3(p * 2.0));
    rough = 0.95; spec = 0.02;
  } else if (uMat == 7) {
    // steel rule with etched marks every millimetre (longer every 5 and 10)
    alb = vec3(0.56, 0.57, 0.58) * (0.9 + 0.1 * n3(p * vec3(0.4, 1.0, 20.0)));
    float mm = abs(fract(p.x * 10.0 + 0.5) - 0.5), five = abs(fract(p.x * 2.0 + 0.5) - 0.5), ten = abs(fract(p.x + 0.5) - 0.5);
    float len = p.z - 0.9;
    float mark = step(mm, 0.08) * step(len, 0.25) + step(five * 5.0, 0.08) * step(len, 0.45) + step(ten * 10.0, 0.1) * step(len, 0.65);
    if (ln.y > 0.9 && mark > 0.0) alb *= 0.35;
    rough = 0.32; metal = 1.0;
  } else if (uMat == 9) {
    // pencil: green lacquer, then the sharpened cedar and the graphite tip
    bool tip = p.y > 15.0;
    alb = tip ? (p.y > 16.6 ? vec3(0.12) : vec3(0.78, 0.6, 0.42)) : uColor * (0.9 + 0.1 * n3(p * 3.0));
    rough = tip ? 0.6 : 0.35; spec = tip ? 0.03 : 0.06;
  } else if (uMat == 10) {
    // the lamp's lens: glass that catches the lamp
    alb = uColor; rough = 0.1; spec = 0.08;
  } else {
    alb = uColor; rough = 0.05; spec = 0.08;
  }
  // pencil lines on marked parts
  float pen = uPencil > 0 ? pencil(p, ln) : 0.0;
  alb = mix(alb, vec3(0.28, 0.28, 0.3), pen * 0.8);
  rough = mix(rough, 0.45, pen);

  // ---- light: the window (sun through it, soft), the room, and the bench's warm bounce
  float sh = shadowAt(n) * windowMask(vWorld);
  float ndl = max(dot(n, uSunDir), 0.0);
  float ao = 1.0 - occ * 0.85;
  vec3 diffuse = uSunCol * ndl * sh
               + uSkyCol * (0.35 + 0.65 * sky) * (0.55 + 0.45 * n.y) * ao
               + uBounceCol * (0.5 - 0.5 * n.y) * ao * 0.8;
  // specular from the window (GGX), with the room seen in the reflection
  vec3 H = normalize(uSunDir + V);
  float a = rough * rough, nh = max(dot(n, H), 0.0), nv = max(dot(n, V), 1e-3);
  float D = a * a / (PI * pow(nh * nh * (a * a - 1.0) + 1.0, 2.0));
  vec3 F0 = mix(vec3(spec), alb, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  vec3 specCol = uSunCol * D * F * ndl * sh * 0.25 / max(nv * max(dot(n, uSunDir), 1e-3), 0.2);
  vec3 R = reflect(-V, n);
  vec3 Fe = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - nv, 5.0);
  vec3 envSpec = roomEnv(R, rough) * Fe * ao * (metal > 0.5 ? 1.0 : 0.6);
  vec3 col = alb * diffuse * (1.0 - metal) + specCol + envSpec;
  if (uMat == 10) col += uColor * uLampGlow;
  if ((uFlags & 8) != 0) {
    float rim = pow(1.0 - nv, 2.0);
    col = mix(col, col * 1.25 + vec3(0.9, 0.62, 0.22) * (0.25 + rim * 0.9), 0.65);
  }
  float alpha = uAlpha;
  if ((uFlags & 16) != 0) alpha = clamp(0.12 + pow(1.0 - nv, 3.0) * 0.8, 0.0, 1.0) * uAlpha;
  oCol = vec4(col, alpha);
}`;

// depth only, for the window's shadow map
export const SHADOW_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uModel, uLightVP;
void main() { gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;
export const SHADOW_FS = /* glsl */ `#version 300 es
precision mediump float;
void main() {}`;

// part ids for picking
export const PICK_FS = /* glsl */ `#version 300 es
precision highp float;
uniform int uId;
out vec4 o;
void main() { o = vec4(float(uId & 255) / 255.0, float((uId >> 8) & 255) / 255.0, 0.0, 1.0); }`;

// strings: simple lines
export const LINE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
void main() { gl_Position = uVP * vec4(aPos, 1.0); }`;
export const LINE_FS = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uColor;
out vec4 o;
void main() { o = vec4(uColor, 1.0); }`;

// the camera: depth of field like a macro lens (gentle), tone curve, vignette, grain
export const POST_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
export const POST_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uCol, uDepth;
uniform vec2 uTexel;
uniform float uFocus, uAperture, uNear, uFar, uTime, uExposure;
uniform int uZero;
out vec4 o;
float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float coc(float z) { return clamp(abs(z - uFocus) / z * uAperture, 0.0, 1.0); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  float zc = lin(texture(uDepth, vUv).r);
  float c0 = coc(zc);
  vec3 sum = texture(uCol, vUv).rgb; float wsum = 1.0;
  float R = 9.0;               // the widest blur, in pixels
  for (int i = uZero; i < 20; i++) {
    float r = sqrt((float(i) + 0.5) / 20.0), th = float(i) * 2.39996;
    vec2 off = vec2(cos(th), sin(th)) * r * R * uTexel;
    vec2 uv = vUv + off * c0;
    float z = lin(texture(uDepth, uv).r);
    float c = coc(z);
    // a sample counts only if its own blur reaches this pixel; one behind us also no further than ours,
    // or a blurred part near the lens turns see-through at its edges, like glass
    float cs = z > zc + 0.5 ? min(c, c0) : max(c, c0 * step(abs(z - zc), 0.5));
    float w = smoothstep(r - 0.15, r + 0.15, cs + 0.02);
    sum += texture(uCol, uv).rgb * w; wsum += w;
  }
  vec3 col = sum / wsum * uExposure;
  vec2 v = vUv - 0.5; col *= 1.0 - dot(v, v) * 0.6;
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  col += (h12(gl_FragCoord.xy + fract(uTime * 7.3) * 400.0) - 0.5) * 0.022;
  o = vec4(col, 1.0);
}`;
