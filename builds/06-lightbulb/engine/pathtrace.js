// engine/pathtrace.js
// Progressive accumulation for a path tracer written as a fragment shader.
// The shader reads the running mean from uPrev0..uPrev{n-1} and writes mix(prev, sample, uBlend)
// to each of its outputs. This module owns the float targets (ping-pong), the sample count and the
// blend weight:
//   - at rest, uBlend = 1 / n, so the targets hold the exact mean of n samples
//   - while the view moves, uBlend has a floor (MOVING_BLEND), so old samples fade out quickly and
//     the preview never smears for long; when the view stops, the count starts again at 1
//
//   const acc = createAccumulator(gl, { layers: 2 });
//   acc.resize(w, h);            // clears
//   acc.reset();                 // view changed: start again
//   acc.step(program, uniforms, moving);   // one sample per pixel
//   acc.textures()               // the current means, one texture per layer
import { setUniforms } from './glkit.js';

const MOVING_BLEND = 0.35;      // weight of each new sample while the view moves (higher = less smear, more noise)

export function createAccumulator(gl, { layers = 1 } = {}) {
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This page needs float render targets (EXT_color_buffer_float).');
  const sets = [0, 1].map(() => ({ fb: gl.createFramebuffer(), tex: [] }));
  let w = 0, h = 0, n = 0, cur = 0;
  const vao = gl.createVertexArray();

  function resize(W, H) {
    if (W === w && H === h) return;
    w = W; h = H;
    for (const s of sets) {
      for (const t of s.tex) gl.deleteTexture(t);
      s.tex = [];
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb);
      for (let k = 0; k < layers; k++) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0);
        s.tex.push(t);
      }
      gl.drawBuffers(s.tex.map((_, k) => gl.COLOR_ATTACHMENT0 + k));
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    n = 0;
  }

  function step(prog, uniforms, moving = false) {
    const src = sets[cur], dst = sets[1 - cur];
    n = moving ? Math.min(n + 1, 4) : n + 1;
    const blend = moving ? Math.max(MOVING_BLEND, 1 / n) : 1 / n;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(prog.program);
    const u = { ...uniforms, uBlend: blend, uRes: [w, h] };
    for (let k = 0; k < layers; k++) {
      gl.activeTexture(gl.TEXTURE0 + k);
      gl.bindTexture(gl.TEXTURE_2D, src.tex[k]);
      u['uPrev' + k] = k;
    }
    setUniforms(gl, prog, u);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    cur = 1 - cur;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  return {
    resize, step,
    reset() { n = 0; },
    // after a move, the next still sample must replace the smear entirely
    get count() { return n; },
    get width() { return w; }, get height() { return h; },
    textures() { return sets[cur].tex; },
  };
}

// The full-screen triangle vertex shader every pass here uses.
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
