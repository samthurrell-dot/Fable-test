// src/render.js
// Draws the automaton: a soft shadow map from the window, every part with its own matrix, glass and
// faded walls blended last, the strings as lines, then depth of field and the tone curve.
import { createProgramsAsync, setUniforms, createShadowTarget, createSceneTarget, createTexture } from '../engine/glkit.js';
import { perspective, lookAt, multiply, ortho } from '../engine/mat4.js';
import * as S from './shaders.js';

const SHADOW_SIZE = 2048;          // shadow map size (texels)
const SHADOW_BOX = 46;             // half width of the area the shadow map covers (cm)

export async function createRenderer(canvas, parts) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('This page needs WebGL2.');
  gl.getExtension('EXT_color_buffer_float');
  // compiled off the main thread where the driver allows: a first visit on Windows can take seconds
  const P = await createProgramsAsync(gl, {
    scene: [S.SCENE_VS, S.SCENE_FS], shadow: [S.SHADOW_VS, S.SHADOW_FS], pick: [S.SHADOW_VS.replace('uLightVP', 'uVP').replace('uLightVP', 'uVP'), S.PICK_FS],
    line: [S.LINE_VS, S.LINE_FS], post: [S.POST_VS, S.POST_FS],
  });
  // one vertex array per part: pos3 nrm3 ao2
  for (const p of parts) {
    const m = p.mesh, n = m.pos.length / 3;
    p.vcount = n; p.icount = m.idx.length;
    const data = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) {
      data.set([m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2], m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2], 0.15, 0.5], i * 8);
    }
    p.vdata = data;
    p.vao = gl.createVertexArray(); gl.bindVertexArray(p.vao);
    p.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, p.vbo); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, n > 65535 ? new Uint32Array(m.idx) : new Uint16Array(m.idx), gl.STATIC_DRAW);
    p.itype = n > 65535 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  }
  gl.bindVertexArray(null);
  const shadow = createShadowTarget(gl, SHADOW_SIZE);
  let target = null, pickT = null;
  const lineVAO = gl.createVertexArray(), lineVBO = gl.createBuffer();
  gl.bindVertexArray(lineVAO); gl.bindBuffer(gl.ARRAY_BUFFER, lineVBO);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  gl.bindVertexArray(null);
  const postVAO = gl.createVertexArray();

  function uploadAO(p, ao) {
    for (let i = 0; i < p.vcount; i++) { p.vdata[i * 8 + 6] = ao[i * 2]; p.vdata[i * 8 + 7] = ao[i * 2 + 1]; }
    gl.bindBuffer(gl.ARRAY_BUFFER, p.vbo); gl.bufferData(gl.ARRAY_BUFFER, p.vdata, gl.STATIC_DRAW);
  }

  function lightMatrix(sunDir) {
    const c = [0, 9, 0];
    const eye = [c[0] + sunDir[0] * 80, c[1] + sunDir[1] * 80, c[2] + sunDir[2] * 80];
    return multiply(ortho(-SHADOW_BOX, SHADOW_BOX, -SHADOW_BOX * 0.8, SHADOW_BOX * 0.8, 10, 170), lookAt(eye, c, [0, 1, 0]));
  }

  function ensureTarget(w, h) {
    if (target && target.w === w && target.h === h) return;
    if (target) target.dispose();
    target = createSceneTarget(gl, w, h, { hdr: true, samples: 4 });
  }

  function draw(f) {
    const { w, h } = f;
    ensureTarget(w, h);
    const lightVP = lightMatrix(f.sunDir);
    // shadow pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.fbo);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2.0);
    gl.useProgram(P.shadow.program);
    for (const p of parts) {
      if (p.name === 'Wall' || p.glass || (p.wall && f.wallFade > 0.5)) continue;
      setUniforms(gl, P.shadow, { uModel: p.matrix, uLightVP: lightVP });
      gl.bindVertexArray(p.vao); gl.drawElements(gl.TRIANGLES, p.icount, p.itype, 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    // scene pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.drawFbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.2, 0.19, 0.17, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.useProgram(P.scene.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shadow.depth);
    const common = {
      uVP: f.vp, uLightVP: lightVP, uEye: f.eye, uSunDir: f.sunDir, uSunCol: f.sunCol, uSkyCol: f.skyCol, uBounceCol: f.bounceCol,
      uShadow: 0, uShadowTexel: [1 / SHADOW_SIZE, 1 / SHADOW_SIZE], uTime: f.time, uLampGlow: f.lampGlow, uZero: 0,
    };
    const drawPart = (p, alpha) => {
      const flags = (p.bands ? 1 : 0) | (p.belly ? 2 : 0) | (p.ruler ? 4 : 0) | (f.selected === p.group ? 8 : 0) | (p.glass ? 16 : 0);
      setUniforms(gl, P.scene, { ...common, uModel: p.matrix, uMat: p.mat, uPly: p.ply, uPencil: p.pencil, uFlags: flags, uColor: p.color, uAlpha: alpha, uSeed: p.id * 1.37 });
      gl.bindVertexArray(p.vao); gl.drawElements(gl.TRIANGLES, p.icount, p.itype, 0);
    };
    const later = [];
    for (const p of parts) {
      if (p.glass || (p.wall && f.wallFade > 0.001)) { later.push(p); continue; }
      // thin open shapes (sails, wings, spout) are seen from both sides
      if (p.twoSided) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
      drawPart(p, 1);
    }
    // strings
    if (f.lines && f.lines.length) {
      gl.useProgram(P.line.program);
      setUniforms(gl, P.line, { uVP: f.vp, uColor: [0.62, 0.58, 0.5] });
      gl.bindVertexArray(lineVAO); gl.bindBuffer(gl.ARRAY_BUFFER, lineVBO);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(f.lines), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, f.lines.length / 3);
      gl.useProgram(P.scene.program);
    }
    // see-through things last, far to near
    later.sort((a, b) => b.dist - a.dist);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false); gl.disable(gl.CULL_FACE);
    for (const p of later) drawPart(p, p.glass ? 1 : 1 - f.wallFade * 0.88);
    gl.depthMask(true); gl.disable(gl.BLEND);
    target.resolve();
    // post
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(P.post.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, target.color);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, target.depth);
    setUniforms(gl, P.post, { uCol: 0, uDepth: 1, uTexel: [1 / w, 1 / h], uFocus: f.focus, uAperture: f.aperture, uNear: f.near, uFar: f.far, uTime: f.time, uExposure: f.exposure, uZero: 0 });
    gl.bindVertexArray(postVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  // which part is under a pixel (draws ids once into a small target)
  function pick(f, x, y) {
    const w = f.w, h = f.h;
    if (!pickT || pickT.w !== w || pickT.h !== h) {
      if (pickT) { gl.deleteTexture(pickT.tex); gl.deleteRenderbuffer(pickT.rb); gl.deleteFramebuffer(pickT.fb); }
      const tex = createTexture(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
      const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      pickT = { tex, rb, fb, w, h };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickT.fb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.useProgram(P.pick.program);
    for (const p of parts) {
      if (p.glass || (p.wall && f.wallFade > 0.5)) continue;
      setUniforms(gl, P.pick, { uModel: p.matrix, uVP: f.vp, uId: p.id });
      gl.bindVertexArray(p.vao); gl.drawElements(gl.TRIANGLES, p.icount, p.itype, 0);
    }
    const px = new Uint8Array(4);
    gl.readPixels(Math.round(x), Math.round(h - 1 - y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const id = px[0] + px[1] * 256;
    return px[2] === 255 ? -1 : id;
  }

  return { gl, draw, pick, uploadAO, perspective, lookAt, multiply };
}
