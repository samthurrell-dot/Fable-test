// engine/post.js (from build 06; the full-screen triangle now lives here)
// The camera end of the pipeline: mix the accumulated layers into one HDR picture, add glare
// (a soft bloom made from a chain of half-size blurs) and finish with a film tone curve, a little
// vignette and grain.
//
//   const post = createPost(gl, { mixShader });   // mixShader: GLSL body that returns the HDR colour
//   post.resize(w, h);                             // the size of the layers
//   post.draw(layerTextures, uniforms, canvasW, canvasH);
import { createProgram, setUniforms, createTexture } from './glkit.js';
// a triangle that covers the screen, with uv 0..1 over it
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const LEVELS = 6;               // bloom chain depth (each level is half the size of the one before)
const BLOOM_THRESHOLD = 1.2;    // HDR value above which light starts to glare
const BLOOM_KNEE = 0.8;         // softness of that threshold

const DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uThresh, uKnee; uniform int uFirst;
out vec4 o;
void main() {
  // 13-tap downsample (as in many game engines): stable, little flicker
  vec3 a = texture(uSrc, vUv + uTexel * vec2(-2, -2)).rgb, b = texture(uSrc, vUv + uTexel * vec2(0, -2)).rgb, c = texture(uSrc, vUv + uTexel * vec2(2, -2)).rgb;
  vec3 d = texture(uSrc, vUv + uTexel * vec2(-1, -1)).rgb, e = texture(uSrc, vUv + uTexel * vec2(1, -1)).rgb;
  vec3 f = texture(uSrc, vUv + uTexel * vec2(-2, 0)).rgb, g = texture(uSrc, vUv).rgb, h = texture(uSrc, vUv + uTexel * vec2(2, 0)).rgb;
  vec3 i = texture(uSrc, vUv + uTexel * vec2(-1, 1)).rgb, j = texture(uSrc, vUv + uTexel * vec2(1, 1)).rgb;
  vec3 k = texture(uSrc, vUv + uTexel * vec2(-2, 2)).rgb, l = texture(uSrc, vUv + uTexel * vec2(0, 2)).rgb, m = texture(uSrc, vUv + uTexel * vec2(2, 2)).rgb;
  vec3 col = (d + e + i + j) * 0.125 + (a + c + k + m) * 0.03125 + (b + f + h + l) * 0.0625 + g * 0.125;
  if (uFirst == 1) {
    float br = max(col.r, max(col.g, col.b));
    float soft = clamp(br - uThresh + uKnee, 0.0, 2.0 * uKnee); soft = soft * soft / (4.0 * uKnee + 1e-4);
    col *= max(soft, br - uThresh) / max(br, 1e-4);
  }
  o = vec4(col, 1.0);
}`;
const UP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uWeight;
out vec4 o;
void main() {
  vec3 s = vec3(0.0);
  s += texture(uSrc, vUv + uTexel * vec2(-1, -1)).rgb + texture(uSrc, vUv + uTexel * vec2(1, -1)).rgb;
  s += texture(uSrc, vUv + uTexel * vec2(-1, 1)).rgb + texture(uSrc, vUv + uTexel * vec2(1, 1)).rgb;
  s += 2.0 * (texture(uSrc, vUv + uTexel * vec2(0, -1)).rgb + texture(uSrc, vUv + uTexel * vec2(0, 1)).rgb + texture(uSrc, vUv + uTexel * vec2(-1, 0)).rgb + texture(uSrc, vUv + uTexel * vec2(1, 0)).rgb);
  s += 4.0 * texture(uSrc, vUv).rgb;
  o = vec4(s / 16.0 * uWeight, 1.0);
}`;
const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uHdr, uBloom; uniform float uExposure, uBloomAmt, uGrain, uTime; uniform vec2 uOut;
out vec4 o;
// a filmic curve (Hable): a toe in the shadows, a long soft shoulder for the hot filament
vec3 hable(vec3 x) { float A = 0.22, B = 0.30, C = 0.10, D = 0.20, E = 0.01, F = 0.30; return ((x * (A * x + C * B) + D * E) / (x * (A * x + B) + D * F)) - E / F; }
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 c = texture(uHdr, vUv).rgb + texture(uBloom, vUv).rgb * uBloomAmt;
  c *= uExposure;
  vec2 v = vUv - 0.5; c *= 1.0 - dot(v, v) * 0.55;          // the lens falls off at the corners
  vec3 m = hable(c * 2.0) / hable(vec3(11.2));
  m = pow(clamp(m, 0.0, 1.0), vec3(1.0 / 2.2));
  float g = h12(gl_FragCoord.xy + fract(uTime * 13.7) * 311.0) - 0.5;
  m += g * uGrain * (0.35 + 0.65 * (1.0 - m));             // grain shows most in the shadows
  o = vec4(m, 1.0);
}`;

export function createPost(gl, { mixShader }) {
  gl.getExtension('EXT_color_buffer_float');
  const MIX_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uL0, uL1, uL2, uL3;
${mixShader.uniforms || ''}
out vec4 o;
void main() { ${mixShader.body} }`;
  const progs = {
    mix: createProgram(gl, FULLSCREEN_VS, MIX_FS, 'post mix'),
    down: createProgram(gl, FULLSCREEN_VS, DOWN_FS, 'post down'),
    up: createProgram(gl, FULLSCREEN_VS, UP_FS, 'post up'),
    final: createProgram(gl, FULLSCREEN_VS, FINAL_FS, 'post final'),
  };
  const vao = gl.createVertexArray();
  let hdr = null, chain = [], W = 0, H = 0;
  const target = (w, h) => {
    const tex = createTexture(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  };
  function resize(w, h) {
    if (w === W && h === H) return;
    W = w; H = h;
    for (const t of [hdr, ...chain]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    hdr = target(w, h); chain = [];
    let cw = w, ch = h;
    for (let i = 0; i < LEVELS; i++) { cw = Math.max(1, cw >> 1); ch = Math.max(1, ch >> 1); chain.push(target(cw, ch)); }
  }
  function pass(prog, dst, u, texs) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null);
    gl.viewport(0, 0, dst ? dst.w : u.uOut[0], dst ? dst.h : u.uOut[1]);
    gl.useProgram(prog.program);
    texs.forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); });
    setUniforms(gl, prog, u);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function draw(layers, u, outW, outH) {
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    const lu = { ...u, uL0: 0, uL1: 1, uL2: 2, uL3: 3 };
    pass(progs.mix, hdr, lu, layers);
    // bloom: down the chain with a threshold on the first step, then back up adding each level
    let src = hdr;
    chain.forEach((dst, i) => { pass(progs.down, dst, { uSrc: 0, uTexel: [1 / src.w, 1 / src.h], uThresh: BLOOM_THRESHOLD, uKnee: BLOOM_KNEE, uFirst: i === 0 ? 1 : 0 }, [src.tex]); src = dst; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = chain.length - 1; i > 0; i--) {
      pass(progs.up, chain[i - 1], { uSrc: 0, uTexel: [1 / chain[i].w, 1 / chain[i].h], uWeight: 0.9 }, [chain[i].tex]);
    }
    gl.disable(gl.BLEND);
    pass(progs.final, null, { uHdr: 0, uBloom: 1, uExposure: u.uExposure ?? 1, uBloomAmt: u.uBloomAmt ?? 0.08, uGrain: u.uGrain ?? 0.02, uTime: u.uTime ?? 0, uOut: [outW, outH] }, [hdr.tex, chain[0].tex]);
  }
  return { resize, draw };
}
