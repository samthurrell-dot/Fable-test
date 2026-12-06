// src/shaders.js
// Shaders for the kintsugi bowl: one surface shader for the glaze, bare clay, gold and wood,
// lit by a photo studio made in code (two softboxes, a strip light, a fill card, dark walls),
// shadow maps from the key and the top light, and a lens (depth of field) and print finish.

// ---------------------------------------------------------------- the studio
// Light comes from three soft sources; their shapes are also what the glaze reflects.
// A rectangle seen from the bowl: centre direction, right and up directions, half sizes, colour.
export const STUDIO = /* glsl */ `
const vec3 KEY_D = vec3(-0.56, 0.62, 0.55);     // big softbox, front left and above
const vec3 TOP_D = vec3(0.08, 0.97, -0.24);     // strip light above and behind
const vec3 FILL_D = vec3(0.86, 0.3, 0.42);      // white card, right
const vec3 KEY_C = vec3(12.0, 11.5, 10.8);      // radiance of the key softbox (a touch warm)
const vec3 TOP_C = vec3(5.6, 5.8, 6.1);         // the strip light
const float KEY_DIFF = 0.155;                   // light the key gives a matte surface facing it (its solid angle / pi)
const float TOP_DIFF = 0.08;
const vec3 FILL_C = vec3(0.75, 0.76, 0.78);
const vec3 STRIP_D = vec3(-0.84, 0.16, 0.5);   // tall strip light low on the left: the line of light down the bowl's side
const vec3 STRIP_C = vec3(7.0, 7.0, 7.2);
float softRect(vec3 d, vec3 c, vec2 hs, float roll, float soft) {
  vec3 cn = normalize(c);
  float dc = dot(d, cn);
  if (dc <= 0.05) return 0.0;
  vec3 r = normalize(cross(cn, vec3(0.0, 1.0, 0.0) + vec3(0.0, 0.0, 0.001)));
  vec3 u = cross(r, cn);
  vec2 p = vec2(dot(d, r), dot(d, u)) / dc;
  p = mat2(cos(roll), -sin(roll), sin(roll), cos(roll)) * p;
  vec2 q = abs(p) - hs;
  float e = smoothstep(soft, -soft, max(q.x, q.y));
  // a softbox is a little brighter in the middle than at its edges
  return e * (0.8 + 0.2 * smoothstep(1.0, 0.0, length(p / hs)));
}
// radiance seen in direction d by a surface of roughness r (reflections, and the backdrop glow)
vec3 studio(vec3 d, float r) {
  float soft = 0.015 + r * r * 1.4;
  vec3 c = KEY_C * softRect(d, KEY_D, vec2(0.62, 0.5), 0.12, soft);
  c += TOP_C * softRect(d, TOP_D, vec2(0.95, 0.12), 0.0, soft);
  c += FILL_C * softRect(d, FILL_D, vec2(0.5, 0.75), 0.0, soft);
  c += STRIP_C * softRect(d, STRIP_D, vec2(0.07, 0.85), 0.0, soft);
  // dark studio walls: a little light from above, less from the floor
  c += mix(vec3(0.03, 0.028, 0.026), vec3(0.2, 0.2, 0.205), smoothstep(-0.4, 0.9, d.y));
  return c;
}
// light falling on a surface with normal n from the whole studio (for matte things)
vec3 studioDiffuse(vec3 n, float shKey, float shTop) {
  vec3 c = KEY_C * KEY_DIFF * max(dot(n, normalize(KEY_D)), 0.0) * shKey;
  c += TOP_C * TOP_DIFF * max(dot(n, normalize(TOP_D)), 0.0) * shTop;
  c += FILL_C * 0.4 * max(dot(n, normalize(FILL_D)) * 0.7 + 0.3, 0.0);
  c += STRIP_C * 0.025 * max(dot(n, normalize(STRIP_D)), 0.0);
  c += mix(vec3(0.02), vec3(0.07), n.y * 0.5 + 0.5);
  return c;
}`;

export const COMMON = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.5 * vnoise(p) + 0.25 * vnoise(p * 2.03 + 7.1) + 0.125 * vnoise(p * 4.1 + 3.3); }
// distance to the nearest edge between random cells (crackle in the glaze)
float cellEdge(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z);
    vec3 o = vec3(hash13(i + g), hash13(i + g + 17.3), hash13(i + g + 41.7));
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}
float D_GGX(float nh, float a) { float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
vec3 fresnel(vec3 f0, float c) { return f0 + (1.0 - f0) * pow(1.0 - c, 5.0); }
`;

// ---------------------------------------------------------------- the surface shader
// layout: position 3, normal 3, theta, v, kind, fill, goldT, gen, side (see engine/bowl.js)
export const SURF_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec4 aTVKF;      // theta, v, kind, fill
layout(location = 3) in vec3 aGold;      // goldT, gen, side
uniform mat4 uModel, uVP, uKeyVP, uTopVP;
uniform vec3 uCentre;                    // the shard's centre in the bowl's own frame
out vec3 vW, vN, vB, vBN;
out vec4 vTVKF;
out vec3 vGold;
out vec4 vKeyP, vTopP;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz;
  vN = mat3(uModel) * aNrm;
  vB = aPos + uCentre;                   // where this point is on the bowl (patterns stick to it)
  vBN = aNrm;
  vTVKF = aTVKF; vGold = aGold;
  vKeyP = uKeyVP * w; vTopP = uTopVP * w;
  gl_Position = uVP * w;
}`;

// One program per material (MAT 0 bowl, 1 wood, 2 paper): the Windows shader compiler flattens
// branches, so one shader for all would make every pixel pay for every material.
// quality knobs (lower on phones; ?q=low to try): shadow filter taps, blocker search taps, crackle
export const QUALITY = { high: { shTaps: 16, shSearch: 10, crackle: 1 }, low: { shTaps: 8, shSearch: 6, crackle: 1 }, test: {} };
const qFlag = new URLSearchParams(location.search).get('q');
const Q = { ...QUALITY.high, ...(qFlag === 'low' || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700) ? QUALITY.low : {}),
  ...(qFlag === 'nosh' ? { shTaps: 0 } : {}), ...(qFlag === 'nocrk' ? { crackle: 0 } : {}) };
const surfFS = (mat, part = 0, far = 0) => /* glsl */ `#version 300 es
#define MAT ${mat}
#define PART ${part}
#define FAR ${far}
#define SH_TAPS ${Q.shTaps}
#define SH_SEARCH ${Q.shSearch}
#define CRACKLE ${far ? 0 : Q.crackle}
${COMMON}
${STUDIO}
in vec3 vW, vN, vB, vBN;
in vec4 vTVKF;
in vec3 vGold;
in vec4 vKeyP, vTopP;
uniform mat4 uModel;
uniform vec3 uEye;
uniform int uMat;                 // 0 bowl, 1 board, 2 backdrop, 3 shelf wood
uniform float uFlow;              // how far the gold has flowed (0..1); 2 = all laid
uniform float uPaint;             // 1 while the viewer brushes the gold on by hand
uniform vec4 uDabs[48];           // ...each place the brush has touched (bowl space) and how far the lacquer has run from it
uniform int uDabN;
uniform float uFillShow;          // gold fills of this mend (0..1)
uniform float uForceGold;         // draw this piece all in gold (a lost chip being filled)
uniform float uCrack;             // crack lines shown up to this time (-1: none)
uniform sampler2D uWood;          // baked walnut: albedo, pores
const vec2 WOOD_MIN = vec2(-0.44, -0.68), WOOD_SIZE = vec2(0.88, 0.92);
uniform int uDebug;               // 0 normal; 1 normal; 2 albedo-ish; 3 shadows
uniform vec4 uFoot;               // the whole bowl's foot on the board: centre x, z, radius, strength (0: none)
uniform float uSeed;              // the bowl's own seed: specks and crackle differ per bowl
uniform sampler2DShadow uKeyShadow, uTopShadow;
uniform sampler2D uKeyDepth, uTopDepth;       // the same maps read as plain depth, for the blocker search
uniform vec2 uKeyTexel, uTopTexel;
out vec4 o;

// Soft shadows that widen with distance from what casts them (a big softbox gives a sharp
// shadow at the contact and a soft one far off): find the average blocker depth near the
// point, size the filter from it, then filter.  depthM: metres per unit of map depth;
// texelM: metres per map texel; size: the light's width as seen from the scene (tan of half angle x 2).
const float SH_RANGE = 1.2;
float shadowSoft(sampler2DShadow s, sampler2D raw, vec4 lp, float texelM, float size, float minTex) {
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
#if SH_TAPS == 0
  return 1.0;
#endif
  vec2 texel = vec2(1.0 / float(textureSize(raw, 0).x));
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float zr = p.z - 0.0006;
  // blocker search over a fixed area
  float bsum = 0.0, bn = 0.0;
  float searchTex = 0.03 / texelM;
  for (int i = 0; i < SH_SEARCH; i++) {
    float a = (float(i) + ign) * 2.39996, r = sqrt((float(i) + 0.5) / float(SH_SEARCH)) * searchTex;
    float d = textureLod(raw, p.xy + vec2(cos(a), sin(a)) * r * texel, 0.0).r;
    if (d < zr) { bsum += d; bn += 1.0; }
  }
  if (bn < 0.5) return 1.0;
  float gap = (zr - bsum / bn) * SH_RANGE;                // metres from blocker to receiver
  float radTex = max(minTex, gap * size / texelM);
  radTex = min(radTex, 60.0);
  float sum = 0.0;
  for (int i = 0; i < SH_TAPS; i++) {
    float a = (float(i) + ign) * 2.39996 + ign * 6.2832, r = sqrt((float(i) + 0.5) / float(SH_TAPS)) * radTex;
    sum += textureLod(s, vec3(p.xy + vec2(cos(a), sin(a)) * r * texel, zr), 0.0);
  }
  return sum / float(SH_TAPS);
}

// ---- the glaze: celadon over a grey stoneware body
uniform vec3 uGlazeThin, uGlazeThick;   // this bowl's glaze: colour where thin and where it pools
#define CELADON_THIN uGlazeThin
#define CELADON_THICK uGlazeThick
const vec3 BODY = vec3(0.50, 0.40, 0.31);          // fired body where bare (foot, broken faces)
const vec3 BODY_FLASH = vec3(0.52, 0.28, 0.15);    // toasted where the kiln flame touched it
const vec3 GOLD = vec3(1.0, 0.77, 0.36);

// v of the bottom edge of the outside glaze, with runs and drips
float glazeLine(float th) {
  float base = 0.405 + 0.012 * sin(th * 3.0 + uSeed) + 0.01 * (vnoise(vec3(th * 4.0, uSeed, 0.0)) - 0.5);
  // drips: narrow runs that reach further down
  float k = th * 7.0 + uSeed * 3.1;
  float drip = smoothstep(0.3, 0.0, abs(fract(k) - 0.5)) * step(0.55, hash12(vec2(floor(k), uSeed)));
  return base - drip * 0.045 * hash12(vec2(floor(k), uSeed + 3.0));
}

void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(uEye - vW);
  float shKey = shadowSoft(uKeyShadow, uKeyDepth, vKeyP, uKeyTexel.x, 0.55, 1.2);
  float shTop = shadowSoft(uTopShadow, uTopDepth, vTopP, uTopTexel.x, 0.7, 2.0);
  vec3 col;
#if MAT == 0
  // derivatives first, outside any branch (needed for the crackle's line width)
  // the crackle's cells are warped so the lines wander, not straight polygon edges
  vec3 crackP = vB * 170.0 + uSeed;
  crackP += (vec3(vnoise(vB * 260.0), vnoise(vB * 260.0 + 4.0), vnoise(vB * 260.0 + 8.0)) - 0.5) * 0.7;
  float crackW = length(fwidth(crackP)) * 0.6;
#endif

#if MAT == 1
  {
    // the board: dark oiled walnut, grain along x, a soft oil sheen. The grain is baked into a
    // texture once (WOOD_BAKE_FS); sides read it shifted by height so the grain wraps the edge.
    vec2 wuv = (vW.xz + n.xz * vW.y - WOOD_MIN) / WOOD_SIZE;
    vec4 wt = texture(uWood, wuv);
    vec3 alb = wt.rgb;
    float pores = wt.a;
    if (uMat == 3) alb *= 1.25;
    alb *= 1.0 - 0.25 * pores;
    float ao = mix(0.55, 1.0, shTop);
    // contact: the board darkens in a thin ring where the foot sits on it, and a little inside
    float rf = length(vW.xz - uFoot.xy);
    ao *= 1.0 - uFoot.w * (0.55 * exp(-abs(rf - uFoot.z) / 0.0025) + 0.3 * step(rf, uFoot.z)) * smoothstep(0.004, 0.0, vW.y + 0.0001 - 0.0);
    vec3 diff = alb * studioDiffuse(n, shKey, shTop) * ao;
    vec3 r = reflect(-v, n);
    float nv = max(dot(n, v), 0.0);
    vec3 spec = studio(r, 0.32) * fresnel(vec3(0.035), nv) * mix(0.3, 1.0, shKey * 0.5 + shTop * 0.5) * (1.0 - 0.5 * pores);
    col = diff + spec;
  }
#elif MAT == 2
  {
    // the backdrop: grey paper, darker away from the lights
    float fall = smoothstep(1.6, 0.2, length(vW.xz - vec2(-0.15, 0.1)));
    float hgt = smoothstep(0.05, 0.9, vW.y);
    col = vec3(0.05, 0.05, 0.049) * (0.25 + 0.75 * fall) * (1.0 - 0.6 * hgt) * (studioDiffuse(n, 1.0, 1.0) * 0.5 + 0.1);
  }
#else
  {
    float kind = vTVKF.z, th = vTVKF.x, vv = vTVKF.y, fill = vTVKF.w;
    vec3 bp = vB;                       // place on the bowl (patterns move with the shard)
    vec3 tTheta = normalize(vec3(-sin(th), 0.0, cos(th)));
    vec3 tV = normalize(cross(vBN, tTheta));
    float rr = length(bp.xz);
    float dabEdge = 1e3, seamStr = 0.5;
#if PART == 2
    // ---- gold: seam beads, filled chips, a lost chip being filled
    if (kind > 3.5 && uForceGold < 0.5) {
      // while the bowl cracks, the new seams show as dark hairlines running out from the hit
      if (uCrack >= 0.0 && vGold.x >= 0.0) {
        if (vGold.x > uCrack || abs(vGold.z) > 0.45) discard;
        o = vec4(vec3(0.012, 0.009, 0.007), 1.0);
        return;
      }
      // the gold flows in from the place struck: a bead shows once the flow has reached it;
      // brushed by hand, it shows where the brush has been and runs a little way along the crack
      if (uPaint > 0.5 && vGold.x >= 0.0) {
        for (int i = 0; i < 48; i++) { if (i >= uDabN) break; dabEdge = min(dabEdge, length(vB - uDabs[i].xyz) - uDabs[i].w); }
        // not brushed yet: the crack shows as a dark hairline, so the viewer can see where to brush
        if (dabEdge > 0.0 && vGold.x > uFlow) {
          if (abs(vGold.z) > 0.45) discard;
          o = vec4(vec3(0.012, 0.009, 0.007), 1.0);
          return;
        }
      } else if (vGold.x > uFlow) discard;
      // how strong the mend that laid this seam was (the fraction carried with its number):
      // a hasty mend leaves a thin, dull line, a careful one a full, bright bead
      seamStr = fract(vGold.y) / 0.9;
      if (abs(vGold.z) > mix(0.6, 1.01, smoothstep(0.1, 0.5, seamStr))) discard;
    }
    // a lost chip being filled: the gold grows in from the edges of the gap
    if (uForceGold > 0.5 && (vnoise(vB * 260.0) * 0.6 + vnoise(vB * 900.0) * 0.25) + 0.08 > uFillShow * 0.93) discard;
    {
      // gold lacquer: soft hammered surface, warm metal; still wet just behind the flowing edge
      float wet = kind > 3.5 ? smoothstep(0.08, 0.0, uFlow - vGold.x) * step(vGold.x, 1.5) * step(0.0, vGold.x) : 0.0;
      if (kind > 3.5 && dabEdge < 0.5) wet = max(wet, smoothstep(-0.006, 0.0, dabEdge));
      vec3 hp = bp * 1300.0 + uSeed;
      vec3 g = vec3(vnoise(hp), vnoise(hp + 5.1), vnoise(hp + 9.7)) - 0.5;
#if FAR
      // far away and out of focus: no hammering, a softer sheen (bright specks would bloom into blocks)
      vec3 nb = n;
      float rough = 0.6;
#else
      vec3 nb = normalize(n + mat3(uModel) * g * (0.12 - 0.08 * wet));
      float rough = mix(0.36, 0.12, wet);
#endif
      vec3 r = reflect(-v, nb);
      float nv = max(dot(nb, v), 1e-3);
      vec3 F = fresnel(GOLD * (0.85 + 0.15 * vnoise(bp * 900.0)), nv);
      vec3 env = studio(r, rough);
      vec3 lk = normalize(KEY_D);
      vec3 h = normalize(lk + v);
      float spec = D_GGX(max(dot(nb, h), 0.0), rough * rough + 0.02) * max(dot(nb, lk), 0.0) * 0.25;
      col = F * (env * mix(0.35, 1.0, shTop) + KEY_C * spec * shKey * 0.05);
      // gold powder on lacquer is not a mirror: the grains scatter warm light as well
      // (fills are flat, so they catch less of the studio: they get more of the powder's glow)
      col += GOLD * mix(GOLD, vec3(1.0), 0.35) * studioDiffuse(nb, shKey, shTop) * (0.3 - 0.2 * wet) * (kind > 3.5 ? 1.0 : 1.7);
      // the lacquer under the gold shows dark at the very edge of a bead
      if (kind > 3.5) col *= mix(0.55, 1.0, smoothstep(1.0, 0.55, abs(vGold.z)));
      if (kind > 3.5) col *= mix(0.72, 1.0, smoothstep(0.1, 0.5, seamStr)) * (1.0 + 0.18 * smoothstep(0.6, 1.0, seamStr));
      col += GOLD * 0.03 * wet;
#if FAR
      col = min(col, vec3(1.2));
#endif
    }
#elif PART == 1
    {
      // a broken face: bare stoneware, rough, with grog specks
      float sp = step(0.93, hash13(floor(bp * 4200.0)));
      vec3 alb = mix(vec3(0.53, 0.46, 0.37), vec3(0.45, 0.38, 0.3), vnoise(bp * 900.0));
      alb = mix(alb, vec3(0.32, 0.25, 0.2), sp * 0.6);
      // the face is flat per grid step, but a real fracture is grainy and wanders: a strong grain
      // bump hides the steps, and the light wraps a little as it does into a porous body
      vec3 gp = bp * 1400.0;
      vec3 gr = vec3(vnoise(gp), vnoise(gp + 7.3), vnoise(gp + 3.1)) - 0.5;
      vec3 nb = normalize(n + mat3(uModel) * gr * 0.7);
      col = alb * (0.75 * studioDiffuse(nb, shKey, shTop) + 0.25 * studioDiffuse(n, shKey, shTop) + 0.04);
    }
#else
    {
      bool inner = kind > 0.5 && kind < 1.5, rim = kind > 2.5;
      bool glazed = inner || rim || vv > glazeLine(th);
      if (!glazed) {
        // the foot and below the glaze: bare clay, toasted orange where the flame licked it
        float flash = smoothstep(0.35, 0.75, fbm(bp * 60.0 + uSeed));
        vec3 alb = mix(BODY, BODY_FLASH, flash * 0.9);
        alb *= 0.85 + 0.25 * vnoise(bp * 1500.0);
        float sp = step(0.94, hash13(floor(bp * 3800.0)));
        alb = mix(alb, vec3(0.25, 0.18, 0.14), sp * 0.5);
        // throwing marks: the trimming tool left fine rings on the foot
        float trim = sin(rr * 2600.0 + vnoise(bp * 300.0) * 3.0);
        vec3 nb = normalize(n + mat3(uModel) * tV * trim * 0.05);
        // the glaze stops in a thick rolled edge
        float edge = smoothstep(0.012, 0.0, glazeLine(th) - vv);
        alb = mix(alb, CELADON_THICK * 0.7, edge * 0.8);
        float ao = mix(0.5, 1.0, shTop);
        col = alb * studioDiffuse(nb, shKey, shTop) * ao;
        col += studio(reflect(-v, nb), 0.6) * 0.02 * (1.0 + 4.0 * edge);
      } else {
        // glaze thickness: it pools in the well, runs down the outside, thins on the rim
        float thick = inner ? 1.0 + 1.8 * smoothstep(0.42, 0.05, vv) : 1.0 + 0.9 * smoothstep(0.62, 0.42, vv);
        if (!inner && !rim) thick += 1.2 * smoothstep(0.03, 0.0, vv - glazeLine(th));     // the bead at the glaze's lower edge
        if (rim) thick = 0.35;
        thick *= 0.9 + 0.2 * fbm(bp * 80.0 + uSeed);
        vec3 alb = mix(CELADON_THIN, CELADON_THICK, smoothstep(0.9, 2.4, thick));
        // where the glaze is thin the iron in the body shows through: brown at the rim's edge
        alb = mix(alb, vec3(0.45, 0.33, 0.24), smoothstep(0.8, 0.3, thick) * 0.65);
        // throwing rings: the potter's fingers left soft ridges up the wall
        float ring = sin(vv * 6.2832 * (inner ? 15.0 : 13.0) + 2.0 * vnoise(vec3(th * 3.0, vv * 6.0, uSeed)));
        float ringAmp = (inner ? 0.04 : 0.07) * smoothstep(0.25, 0.5, vv);
        thick *= 1.0 - 0.12 * ring * smoothstep(0.25, 0.5, vv);       // the glaze thins on the ridges
        vec3 bumpB = tV * ring * ringAmp;
        // a slow ripple of the glaze surface itself
        bumpB += (vec3(vnoise(bp * 300.0), vnoise(bp * 300.0 + 3.0), vnoise(bp * 300.0 + 6.0)) - 0.5) * 0.04;
        vec3 nb = normalize(n + mat3(uModel) * bumpB);
        // crackle: a fine net of lines in the glaze, faintly stained
        // line width follows the pixel size, so the net fades out instead of shimmering when small
#if CRACKLE
        float ce = cellEdge(crackP);
#else
        float ce = 1.0;
#endif
        float fw = crackW;
        // crazing is patchy: strong in some places, faint or missing in others
        float crazeAmt = smoothstep(0.3, 0.7, vnoise(bp * 45.0 + uSeed * 3.0));
        float crack = smoothstep(0.022 + fw, 0.0, ce) * (0.2 + 0.55 * crazeAmt) * smoothstep(0.35, 0.08, fw);
        alb *= 1.0 - crack * 0.22;
        alb = mix(alb, vec3(0.42, 0.38, 0.3), crack * 0.12);
#if !FAR
        // iron specks: a few dark spots that bled a little into the glaze
        vec3 sc = floor(bp * 160.0);
        float sh = hash13(sc + uSeed);
        if (sh > 0.985) {
          vec3 sp = (sc + vec3(hash13(sc + 1.3), hash13(sc + 2.7), hash13(sc + 5.1))) / 160.0;
          float d = length(bp - sp);
          alb = mix(alb, vec3(0.22, 0.13, 0.08), smoothstep(0.0011, 0.0003, d) * 0.9);
          alb = mix(alb, vec3(0.5, 0.42, 0.3), smoothstep(0.0024, 0.0011, d) * 0.3);
        }
#endif
        // the body under the glaze takes light in and gives it back softly (wrap), the glaze
        // layer over it is clear and reflects the studio
        vec3 lk = normalize(KEY_D);
        float wrap = 0.35;
        vec3 diffK = KEY_C * KEY_DIFF * max((dot(nb, lk) + wrap) / (1.0 + wrap), 0.0) * mix(0.25, 1.0, shKey);
        vec3 amb = studioDiffuse(nb, 0.0, shTop) ;
        float ao = mix(0.45, 1.0, shTop);
        if (inner) ao *= mix(0.65, 1.0, smoothstep(0.1, 0.7, vv));
        vec3 base = alb * (diffK + amb * ao);
        // light passing through the thin glaze at a low angle tints the colour deeper
        float nv = max(dot(nb, v), 1e-3);
        // a thick glaze looks deeper where you look through it at a slant: greener toward the outline
        base *= mix(vec3(1.0), vec3(0.6, 0.8, 0.72), pow(1.0 - nv, 2.0) * 0.75);
        vec3 r = reflect(-v, nb);
        float coatF = fresnel(vec3(0.045), nv).x;
        float rough = 0.035 + 0.04 * crack;
        vec3 refl = studio(r, rough) * mix(0.25, 1.0, inner ? shTop : max(shTop, 0.6));
        col = base * (1.0 - coatF) + refl * coatF;
      }
    }
#endif
  }
#endif
  if (uDebug == 1) col = n * 0.5 + 0.5;
  if (uDebug == 3) col = vec3(shKey, shTop, 0.0);
  if (uDebug == 4) col = vTVKF.xyz * vec3(0.16, 1.0, 0.25);
  o = vec4(col, 1.0);
}`;

// bowl parts: 0 glaze and bare clay, 1 broken faces, 2 gold; far: the bench bowls, out of focus
export const SURF_FS = { glaze: surfFS(0, 0), broken: surfFS(0, 1), gold: surfFS(0, 2), far: surfFS(0, 0, 1), goldFar: surfFS(0, 2, 1), wood: surfFS(1), paper: surfFS(2) };

// the walnut, baked once: x and z of the board and bench top, albedo in rgb and pores in a
export const WOOD_BAKE_FS = /* glsl */ `#version 300 es
${COMMON}
in vec2 vUV;
out vec4 o;
void main() {
  vec2 xz = vec2(-0.44, -0.68) + vUV * vec2(0.88, 0.92);
  vec3 w = vec3(xz.x, 0.0, xz.y);
  float warp = fbm(w * vec3(4.0, 30.0, 30.0));
  // growth rings, wandering slowly, cut lengthways so they run along the board as stripes
  // the spacing of the rings wanders (fast and slow years) and the bands swing across the board
  // in long arches (flat-sawn walnut), so the grain never reads as even stripes
  float phase = w.z * 150.0 + fbm(vec3(w.z * 6.0, 1.0, 0.0)) * 14.0 + sin(w.x * 7.0 + fbm(vec3(w.x * 2.0, 0.0, w.z * 3.0)) * 4.0) * 3.5 + warp * 6.0;
  float rings = smoothstep(0.0, 1.0, fract(phase));
  rings = rings * (1.0 - smoothstep(0.85, 1.0, fract(phase)));
  float fine = sin(w.z * 1400.0 + warp * 40.0) * 0.5 + 0.5;
  // pores: short dark dashes along the grain
  float pores = smoothstep(0.7, 0.95, vnoise(vec3(w.x * 300.0, 0.0, w.z * 2400.0)));
  // medullary flecks and a slow colour drift along the length of the board
  float drift = fbm(vec3(w.x * 3.0, 0.0, w.z * 8.0));
  vec3 alb = mix(vec3(0.028, 0.017, 0.011), vec3(0.085, 0.05, 0.03), rings * 0.45 + warp * 0.25 + drift * 0.3);
  alb *= 0.9 + 0.1 * fine;
  o = vec4(alb, pores);
}`;

// depth only, for the shadow maps
export const DEPTH_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uModel, uVP;
void main() { gl_Position = uVP * uModel * vec4(aPos, 1.0); }`;
export const DEPTH_FS = /* glsl */ `#version 300 es
precision mediump float;
void main() {}`;

export const QUAD_VS = /* glsl */ `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUV;
void main() { vec2 p = P[gl_VertexID]; vUV = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// ---------------------------------------------------------------- lens and print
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
  float coc = uAperture * (1.0 / uFocus - 1.0 / z) * uFocus;
  o = vec4(texture(uColor, vUV).rgb, clamp(coc, -uMaxCoc, uMaxCoc));
}`;
export const DOF_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uPx;
uniform float uMaxCoc;
out vec4 o;
void main() {
  vec4 c0 = texture(uSrc, vUV);
  float r0 = abs(c0.a);
  vec3 acc = vec3(0.0); float wsum = 0.0;
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 28; i++) {
    float t = (float(i) + ign) / 28.0;
    float r = sqrt(t) * uMaxCoc;
    float a = float(i) * 2.39996323 + ign * 6.2832;
    vec4 s = textureLod(uSrc, vUV + vec2(cos(a), sin(a)) * r * uPx, 0.0);
    float rs = abs(s.a);
    float reach = s.a < 0.0 ? rs : min(rs, r0 * 1.2 + 0.5);
    float w = smoothstep(r - 1.0, r + 0.5, reach);
    acc += s.rgb * w; wsum += w;
  }
  o = vec4(wsum > 0.0 ? acc / wsum : c0.rgb, c0.a);
}`;
// a small tent filter over the half-size blur: the gather's per-pixel rotation leaves grain
export const DOF_SMOOTH_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
out vec4 o;
void main() {
  // the tent widens with the blur, so large blurs (far bowls on a tall phone screen) lose the
  // dotted look of a sparse gather; alpha holds the blur radius in full-size pixels
  vec4 m = texture(uSrc, vUV);
  vec2 t = clamp(abs(m.a) * 0.5 / 4.0, 1.0, 4.0) / vec2(textureSize(uSrc, 0));
  vec4 c = m * 4.0;
  c += (texture(uSrc, vUV + vec2(t.x, 0.0)) + texture(uSrc, vUV - vec2(t.x, 0.0)) + texture(uSrc, vUV + vec2(0.0, t.y)) + texture(uSrc, vUV - vec2(0.0, t.y))) * 2.0;
  c += texture(uSrc, vUV + t) + texture(uSrc, vUV - t) + texture(uSrc, vUV + vec2(t.x, -t.y)) + texture(uSrc, vUV + vec2(-t.x, t.y));
  o = c / 16.0;
}`;
export const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSharp, uBlur;
uniform float uExposure, uTime;
out vec4 o;
vec4 sampleCatmull(sampler2D t, vec2 uv) {
  vec2 size = vec2(textureSize(t, 0));
  vec2 sp = uv * size, tp = floor(sp - 0.5) + 0.5, f = sp - tp;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, o12 = w2 / w12;
  vec2 t0 = (tp - 1.0) / size, t3 = (tp + 2.0) / size, t12 = (tp + o12) / size;
  vec4 r = vec4(0.0);
  r += textureLod(t, vec2(t12.x, t0.y), 0.0) * w12.x * w0.y;
  r += textureLod(t, vec2(t0.x, t12.y), 0.0) * w0.x * w12.y;
  r += textureLod(t, vec2(t12.x, t12.y), 0.0) * w12.x * w12.y;
  r += textureLod(t, vec2(t3.x, t12.y), 0.0) * w3.x * w12.y;
  r += textureLod(t, vec2(t12.x, t3.y), 0.0) * w12.x * w3.y;
  float wsum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(r / wsum, vec4(0.0, 0.0, 0.0, -1e9));
}
vec3 aces(vec3 x) { const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 c = vUV - 0.5;
  // sharp picture and lens blur, mixed by how far out of focus each pixel is
  // the sharp picture is smaller than the screen when the GPU is slow: a Catmull-Rom filter
  // (nine taps, folded into five bilinear reads) scales it up without the blur of bilinear
  vec4 sh = sampleCatmull(uSharp, vUV);
  vec2 bt = 1.0 / vec2(textureSize(uBlur, 0));
  vec4 b = 0.25 * (texture(uBlur, vUV + bt * vec2(0.7, 0.7)) + texture(uBlur, vUV + bt * vec2(-0.7, 0.7)) + texture(uBlur, vUV + bt * vec2(0.7, -0.7)) + texture(uBlur, vUV - bt * 0.7));
  float coc = max(abs(sh.a), b.a < 0.0 ? abs(b.a) : 0.0);
  vec3 col = mix(sh.rgb, b.rgb, smoothstep(0.6, 2.2, coc)) * uExposure;
  col *= 1.0 - dot(c, c) * 0.45;
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.012;
  o = vec4(col, 1.0);
}`;
