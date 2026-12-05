// src/shaders.js
// The thermostat as a photograph. One full-screen pass ray-marches the device (a revolved
// profile: wall plate, turning ring, the body under the glass) and shades the wall analytically;
// a second pass scales up, tone maps and adds the lens and film.
// Device units: 1 = 42 mm (the ring is 84 mm across). The wall is the plane z = 0, the device's
// axis is +z toward the viewer, +y is up.

export const DEVICE = {
  plateR: 1.07, plateH: 0.045,
  ringIn: 0.80, ringOut: 1.0, ringTop: 0.30,
  glassZ: 0.285, faceZ: 0.262,
  lcdR: 0.62,
};

export const QUAD_VS = /* glsl */ `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const SCENE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform vec2 uRes;
uniform vec3 uCamPos, uCamX, uCamY, uCamZ;
uniform float uTanHalf;
uniform float uRing;          // ring turn (radians, world: counter-clockwise positive)
uniform float uPointerAng;    // where the ring's pointer is (world radians)
uniform sampler2D uOn, uGhost, uPrint, uWall;
uniform vec3 uKeyDir;         // toward the window light
uniform vec3 uKeyCol;         // its colour and strength (follows the season on the dial)
uniform float uTime;
out vec4 o;

const float PI = 3.14159265;
const float PLATE_R = ${DEVICE.plateR.toFixed(4)}, PLATE_H = ${DEVICE.plateH.toFixed(4)};
const float RING_IN = ${DEVICE.ringIn.toFixed(4)}, RING_OUT = ${DEVICE.ringOut.toFixed(4)}, RING_TOP = ${DEVICE.ringTop.toFixed(4)};
const float WALL_TILE = 2.0;
const float GLASS_Z = ${DEVICE.glassZ.toFixed(4)}, FACE_Z = ${DEVICE.faceZ.toFixed(4)}, LCD_R = ${DEVICE.lcdR.toFixed(4)};

// ---------- noise
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }

// ---------- the room, for reflections: a window with bars (the key light), a dim warm room,
// a softer card on the right, and the wall itself behind the device
vec3 wallPaint() { return vec3(0.70, 0.675, 0.63); }
float softRect(vec2 p, vec2 h, float s) { vec2 d = abs(p) - h; return 1.0 - smoothstep(-s, s, max(d.x, d.y)); }
vec3 env(vec3 d) {
  // room: darker below, warm
  vec3 c = mix(vec3(0.050, 0.046, 0.042), vec3(0.16, 0.15, 0.14), smoothstep(-0.6, 0.8, d.y));
  if (d.z < 0.0) {
    // looking back at the wall: lit paint
    c = wallPaint() * mix(0.30, 0.55, smoothstep(-0.5, 0.6, d.y - d.x * 0.4));
  }
  // the window: a rectangle around the key direction, four panes
  vec3 k = normalize(uKeyDir);
  vec3 kx = normalize(cross(vec3(0, 1, 0), k)), ky = cross(k, kx);
  float dk = dot(d, k);
  if (dk > 0.0) {
    vec2 w = vec2(dot(d, kx), dot(d, ky)) / dk;
    float win = softRect(w, vec2(0.36, 0.48), 0.03);
    float bars = (1.0 - smoothstep(0.008, 0.016, abs(w.x))) + (1.0 - smoothstep(0.008, 0.016, abs(w.y - 0.06)));
    vec3 sky = mix(vec3(5.2, 5.5, 6.0), vec3(7.5, 7.3, 6.8), smoothstep(-0.4, 0.4, w.y));
    c = mix(c, sky * uKeyCol * (1.0 - 0.92 * clamp(bars, 0.0, 1.0)), win);
  }
  // the photographer's soft box, just above and left of the camera: a sheen on the glass
  vec3 b = normalize(vec3(-0.22, 0.26, 0.94));
  float db = dot(d, b);
  if (db > 0.0) {
    vec3 bx = normalize(cross(vec3(0, 1, 0), b)), by = cross(b, bx);
    vec2 w = vec2(dot(d, bx), dot(d, by)) / db;
    c += vec3(1.5, 1.48, 1.42) * softRect(w, vec2(0.17, 0.12), 0.06);
  }
  // a soft card to the right (the room's fill)
  vec3 f = normalize(vec3(0.75, 0.15, 0.65));
  float df = dot(d, f);
  if (df > 0.0) {
    vec3 fx = normalize(cross(vec3(0, 1, 0), f)), fy = cross(f, fx);
    vec2 w = vec2(dot(d, fx), dot(d, fy)) / df;
    c += vec3(0.55, 0.52, 0.48) * softRect(w, vec2(0.5, 0.35), 0.25);
  }
  return c;
}
// light falling on a surface with normal n (the window as a wide area light, plus the room)
vec3 irradiance(vec3 n, float sh) {
  vec3 k = normalize(uKeyDir);
  float wrap = clamp((dot(n, k) + 0.12) / 1.12, 0.0, 1.0);
  vec3 key = uKeyCol * 1.55 * wrap * sh;
  vec3 amb = mix(vec3(0.11, 0.10, 0.095), vec3(0.21, 0.205, 0.20), 0.5 + 0.5 * n.y) + vec3(0.12, 0.115, 0.11) * max(0.0, dot(n, normalize(vec3(0.75, 0.15, 0.65))));
  return key + amb;
}

// ---------- the device as a revolved profile
float sdBox2(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float rbox(vec2 q, vec2 a, vec2 b, float rr) { vec2 c = (a + b) * 0.5, h = (b - a) * 0.5; return sdBox2(q - c, h - rr) - rr; }
const float KNURL_N = 180.0;
float knurl(vec3 p) {
  float th = atan(p.y, p.x) - uRing;
  return 0.5 + 0.5 * cos(th * KNURL_N);
}
float map(vec3 p, out float mat) {
  float r = length(p.xy);
  vec2 q = vec2(r, p.z);
  float plate = rbox(q, vec2(-1.0, 0.0), vec2(PLATE_R, PLATE_H), 0.016);
  float ring = rbox(q, vec2(RING_IN, PLATE_H - 0.01), vec2(RING_OUT, RING_TOP), 0.022);
  // knurled grip on the outside of the ring, between the rounded edges
  float band = smoothstep(0.075, 0.095, p.z) * (1.0 - smoothstep(0.255, 0.275, p.z)) * smoothstep(RING_OUT - 0.03, RING_OUT - 0.005, r);
  ring += 0.0028 * knurl(p) * band;
  float body = rbox(q, vec2(-1.0, PLATE_H - 0.01), vec2(RING_IN + 0.005, FACE_Z), 0.0);
  float d = plate; mat = 1.0;
  if (ring < d) { d = ring; mat = 2.0; }
  if (body < d) { d = body; mat = 3.0; }
  return d;
}
float mapD(vec3 p) { float m; return map(p, m); }
vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(0.0006, -0.0006);
  return normalize(e.xyy * mapD(p + e.xyy) + e.yyx * mapD(p + e.yyx) + e.yxy * mapD(p + e.yxy) + e.xxx * mapD(p + e.xxx));
}

// soft shadow of the whole device on the wall, worked out from the light's slant: the device
// is a stack of discs; the light from point w crosses height h at w + L.xy * h / L.z
float wallShadow(vec2 w) {
  vec3 L = normalize(uKeyDir);
  vec2 s = L.xy / L.z;
  float best = 1.0;
  for (int i = 0; i < 6; i++) {
    float h = mix(0.01, RING_TOP, float(i) / 5.0);
    float R = h < PLATE_H ? PLATE_R : RING_OUT;
    float dist = length(w + s * h) - R;
    float pen = 0.015 + h * 0.42;
    best = min(best, smoothstep(-pen, pen, dist));
  }
  return best;
}
// the ring's own shadow on the face under the glass (a crescent at the far side from the window)
float faceShadow(vec2 p) {
  vec3 L = normalize(uKeyDir);
  vec2 dir = L.xy / L.z;
  // where the ray to the light reaches the ring's top height
  vec2 top = p + dir * (RING_TOP - FACE_Z);
  float d = length(top) - RING_IN;
  return smoothstep(0.03, -0.035, d);
}

// ---------- materials
vec3 shadeWall(vec3 p, vec3 V) {
  vec2 w = p.xy;
  // paint over plaster, baked once (see WALL_BAKE_FS): normal from a roller stipple and fine peel
  vec4 tx = texture(uWall, w / WALL_TILE);
  vec3 n = normalize(vec3((tx.xy * 2.0 - 1.0) * 0.55, 1.0));
  float sh = wallShadow(w);
  float r = length(w);
  float ao = 1.0 - 0.38 * exp(-max(r - PLATE_R, 0.0) * 22.0);
  // the window light falls off across the wall
  // the window is up and to the left: its light falls off across the wall, warm where it is
  // strong, cooler in the room's light further away
  float fall = clamp(1.0 - 0.2 * (w.x * 0.55 - w.y * 0.45), 0.5, 1.35) / (1.0 + 0.03 * dot(w, w));
  vec3 col = wallPaint() * (0.97 + 0.06 * (tx.z - 0.5));
  vec3 lit = col * irradiance(n, sh) * fall * ao * mix(vec3(0.94, 0.97, 1.03), vec3(1.03, 1.0, 0.95), clamp(fall - 0.6, 0.0, 1.0));
  // eggshell sheen
  vec3 R = reflect(-V, n);
  lit += 0.012 * env(R) * sh;
  return lit;
}

vec3 shadePlate(vec3 p, vec3 n, vec3 V) {
  vec3 col = vec3(0.80, 0.79, 0.76);
  float r = length(p.xy);
  // the plate is in the ring's shadow on the side away from the window
  vec3 L = normalize(uKeyDir);
  vec2 top = p.xy + L.xy / L.z * (RING_TOP - p.z);
  float sh = smoothstep(-0.02, 0.03, length(top) - RING_OUT);
  float ao = 0.55 + 0.45 * smoothstep(RING_OUT, RING_OUT + 0.05, r);
  vec3 c = col * irradiance(n, sh) * ao;
  float F = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  c += F * env(reflect(-V, n)) * 0.25 * ao;
  return c;
}

vec3 shadeRing(vec3 p, vec3 n, vec3 V) {
  float r = length(p.xy);
  float th = atan(p.y, p.x);
  vec3 radial = vec3(p.xy / max(r, 1e-4), 0.0);
  vec3 tang = vec3(-radial.y, radial.x, 0.0);
  vec3 F0 = vec3(0.62, 0.62, 0.62);
  vec3 c = vec3(0.0);
  float fr = pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 F = F0 + (1.0 - F0) * fr;
  if (n.z > 0.85) {
    // top face: turned on a lathe, so the grooves run round; the highlight stretches across them
    float lines = 0.86 + 0.14 * hash12(vec2(floor(r * 3400.0), 3.0)) + 0.06 * vnoise(vec2(r * 900.0, th * 3.0));
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 9; i++) {
      float s = (float(i) - 4.0) / 4.0;
      vec3 nn = normalize(n + radial * s * 0.30 + tang * s * 0.015 * sin(float(i) * 2.1));
      acc += env(reflect(-V, nn));
    }
    c = F * acc / 9.0 * lines;
    // the pointer: a filled groove on the top face
    float a = atan(sin(th - uPointerAng), cos(th - uPointerAng));
    float arc = abs(a) * r;
    float inPtr = (1.0 - smoothstep(0.005, 0.008, arc)) * smoothstep(RING_IN + 0.035, RING_IN + 0.05, r) * (1.0 - smoothstep(RING_OUT - 0.06, RING_OUT - 0.045, r));
    c = mix(c, vec3(0.025, 0.022, 0.02) + 0.04 * env(reflect(-V, n)), inPtr);
  } else {
    // sides and rounded edges: knurl on the outside, plain on the inside, bright polished edges
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 5; i++) {
      float s = (float(i) - 2.0) / 2.0;
      vec3 nn = normalize(n + vec3(0.0, 0.0, 1.0) * s * 0.12);
      acc += env(reflect(-V, nn));
    }
    c = F * acc / 5.0;
    float side = smoothstep(0.4, 0.1, abs(n.z));
    c *= mix(1.0, 0.82 + 0.18 * knurl(p), side * step(RING_OUT - 0.02, r));
  }
  // a little diffuse grime so the steel is not a mirror
  c += vec3(0.62) * 0.035 * irradiance(n, 1.0);
  return c;
}

// the LCD and the printed mask under the glass, looked at along V
vec3 shadeFace(vec3 p, vec3 V) {
  vec2 xy = p.xy;
  float r = length(xy);
  float sh = faceShadow(xy);
  vec3 n = vec3(0, 0, 1);
  vec3 L = normalize(uKeyDir);
  vec3 E = irradiance(n, sh);
  if (r < LCD_R) {
    // reflective twisted-nematic panel. Segments sit in the front layer; the reflector is about
    // half a millimetre behind, so a dark segment throws a shadow where the light came through.
    const float DEPTH = 0.012;
    vec2 uv = vec2(xy.x, -xy.y) / (2.0 * LCD_R) + 0.5;
    vec2 toL = vec2(L.x, -L.y) / L.z, toV = vec2(V.x, -V.y) / max(V.z, 0.2);
    vec2 shUV = uv + (toL - toV) * DEPTH / (2.0 * LCD_R);
    float seg = texture(uOn, uv).r;
    float segShadow = textureLod(uOn, shUV, 1.6).r;
    float ghost = textureLod(uGhost, uv, 0.5).r;
    float off = 1.0 - V.z;                                   // how slanting the view is
    float rr = r / LCD_R;
    // the backplane: grey green, a touch more yellow toward the edge (the polariser), faint mottle
    vec3 back = vec3(0.178, 0.205, 0.158);
    // a twisted-nematic cell has a best viewing side (below, the 6 o'clock side): looked at from
    // above or across, the backplane turns browner and the black segments wash out toward blue
    float up = clamp(V.y / max(length(V.xy), 1e-3), -1.0, 1.0) * clamp(off * 4.0, 0.0, 1.0);
    float slant = clamp(off * 3.2 + max(up, 0.0) * 0.35, 0.0, 1.0);
    back *= mix(vec3(1.0), vec3(1.05, 1.0, 0.84), smoothstep(0.45, 1.0, rr) * 0.8);
    back *= mix(vec3(1.0), vec3(1.07, 0.97, 0.74), slant * 0.75);
    back *= 0.96 + 0.06 * fbm(uv * 14.0);
    back *= 1.0 - 0.42 * segShadow;                           // shadows of the dark segments
    back *= 1.0 - (0.05 + 0.18 * off) * ghost * (1.0 - seg);  // the ghosts of segments that are off
    vec3 segCol = mix(vec3(0.018, 0.021, 0.022), vec3(0.05, 0.045, 0.085), slant);
    float contrast = mix(0.97, 0.7, slant);
    vec3 c = mix(back, segCol, seg * contrast) * E;
    // the seal round the panel's edge
    c *= mix(1.0, 0.35, smoothstep(LCD_R - 0.012, LCD_R - 0.004, r));
    return c;
  }
  // the printed mask: dark ink with light lettering
  vec2 puv = vec2(xy.x, -xy.y) / (2.0 * RING_IN) + 0.5;
  float ink = texture(uPrint, puv).r;
  vec3 c = mix(vec3(0.045, 0.045, 0.047), vec3(0.62, 0.62, 0.60), ink) * E;
  c *= mix(0.45, 1.0, smoothstep(LCD_R, LCD_R + 0.006, r));
  return c;
}

void main() {
  vec2 ndc = vUV * 2.0 - 1.0;
  float aspect = uRes.x / uRes.y;
  vec3 rd = normalize(uCamZ + uCamX * ndc.x * uTanHalf * aspect + uCamY * ndc.y * uTanHalf);
  vec3 ro = uCamPos;
  vec3 V = -rd;
  vec3 col;
  // the bounding cylinder of the device
  float tEnter = -1.0, tExit = -1.0;
  {
    float tz = (RING_TOP + 0.002 - ro.z) / rd.z;      // top cap
    float a = dot(rd.xy, rd.xy), b = 2.0 * dot(ro.xy, rd.xy), cc = dot(ro.xy, ro.xy) - (PLATE_R + 0.01) * (PLATE_R + 0.01);
    float disc = b * b - 4.0 * a * cc;
    if (disc > 0.0) {
      float s = sqrt(disc), t0 = (-b - s) / (2.0 * a), t1 = (-b + s) / (2.0 * a);
      float tw = -ro.z / rd.z;                         // the wall
      tEnter = max(max(t0, tz), 0.0); tExit = min(t1, tw);
    }
  }
  float tHit = -1.0, mat = 0.0;
  if (tEnter >= 0.0 && tExit > tEnter) {
    float t = tEnter;
    for (int i = 0; i < 90; i++) {
      vec3 p = ro + rd * t;
      float m;
      float d = map(p, m);
      if (d < 0.00025 * t) { tHit = t; mat = m; break; }
      t += d * 0.85;
      if (t > tExit) break;
    }
  }
  if (tHit < 0.0) {
    float tw = -ro.z / rd.z;
    col = shadeWall(ro + rd * tw, V);
  } else {
    vec3 p = ro + rd * tHit;
    if (mat == 3.0 && p.z > FACE_Z - 0.004 && length(p.xy) < RING_IN) col = shadeFace(p, V);
    else {
      vec3 n = calcNormal(p);
      if (mat == 2.0) col = shadeRing(p, n, V);
      else if (mat == 1.0) col = shadePlate(p, n, V);
      else col = vec3(0.04) * irradiance(n, 1.0);
    }
    // the glass over the face
    float tg = (GLASS_Z - ro.z) / rd.z;
    vec3 pg = ro + rd * tg;
    if (tg > 0.0 && tg < tHit && length(pg.xy) < RING_IN) {
      vec3 n = vec3(0, 0, 1);
      float cosv = max(dot(n, V), 0.0);
      float F = 0.04 + 0.96 * pow(1.0 - cosv, 5.0);
      // a faint smudge and dust, as on any glass that gets touched
      float smudge = smoothstep(0.55, 0.8, fbm(pg.xy * 3.1 + 4.0)) * 0.6;
      float dust = step(0.9992, hash12(floor(pg.xy * 500.0)));
      vec3 R = reflect(-V, n);
      vec3 refl = env(R);
      vec3 hazy = env(normalize(R + vec3(0.12 * (vnoise(pg.xy * 40.0) - 0.5), 0.12 * (vnoise(pg.xy * 40.0 + 9.0) - 0.5), 0.0)));
      refl = mix(refl, hazy * 0.9, smudge);
      col = col * (1.0 - F) * 0.985 + F * refl;
      col += (smudge * 0.012 + dust * 0.05) * irradiance(n, 1.0);
    }
  }
  o = vec4(col, 1.0);
}`;

// the wall's paint, baked into a tile that repeats every 2 units (noise made periodic)
export const WALL_BAKE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float pn(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(hash12(a), hash12(vec2(b.x, a.y)), u.x), mix(hash12(vec2(a.x, b.y)), hash12(b), u.x), u.y);
}
float pfbm(vec2 p, float per) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * pn(p * per, per); per *= 2.0; a *= 0.5; } return s; }
// height of the paint at tile position t (0..1)
float h(vec2 t) { return pfbm(t + 0.37, 18.0) * 0.6 + pfbm(t + 0.11, 110.0) * 0.4; }
void main() {
  vec2 t = vUV;
  float e = 1.0 / 2048.0, tile = 2.0;
  float c = h(t), hx = h(t + vec2(e, 0.0)), hy = h(t + vec2(0.0, e));
  vec2 g = vec2(-(hx - c), -(hy - c)) / (e * tile) * 0.012;
  o = vec4(clamp(g / 0.55 * 0.5 + 0.5, 0.0, 1.0), pfbm(t + 0.71, 5.0), c);
}`;

// tone map, lens and film; also scales the scene up to the screen
export const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform float uTime, uExposure;
out vec4 o;
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 filmic(vec3 x) { const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
void main() {
  vec2 c = vUV - 0.5;
  // a trace of colour fringing toward the corners, as an older lens has
  vec2 off = c * dot(c, c) * 0.0025;
  vec3 col = vec3(texture(uSrc, vUV + off).r, texture(uSrc, vUV).g, texture(uSrc, vUV - off).b);
  col *= uExposure;
  col *= 1.0 - dot(c, c) * 0.55;
  col = filmic(col);
  col = pow(col, vec3(1.0 / 2.2));
  col += (hash(gl_FragCoord.xy + fract(uTime * 7.0) * 101.0) - 0.5) * 0.018;
  o = vec4(col, 1.0);
}`;
