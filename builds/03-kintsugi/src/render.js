// src/render.js
// Draws the kintsugi scene: two shadow maps (key softbox, top strip), the scene into a
// multisampled HDR target, then the lens (depth of field) and the print finish to the screen.
// Shadows are drawn again only when something has moved: what does not move is not redrawn.
import { createProgramsAsync, setUniforms, createShadowTarget, createSceneTarget, createTexture } from '../engine/glkit.js';
import * as M from '../engine/mat4.js';
import { STRIDE } from '../engine/bowl.js';
import * as S from './shaders.js';

export const LENS = {
  aperture: 15,        // blur (px at 1080 lines) of a thing twice as far as the focus
  maxCoc: 22,          // the most blur any pixel gets (px at 1080 lines)
  exposure: 1.0,
};
const KEY_DIR = norm([-0.56, 0.62, 0.55]), TOP_DIR = norm([0.08, 0.97, -0.24]);
const SHADOW_HALF = 0.34;     // half size of the area the shadow maps cover (m)

function norm(a) { const l = Math.hypot(...a); return a.map((x) => x / l); }

// one mesh on the GPU, in the 13-float layout of engine/bowl.js
export function uploadMesh(gl, verts, idx, ranges = null) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts instanceof Float32Array ? verts : new Float32Array(verts), gl.STATIC_DRAW);
  const st = STRIDE * 4;
  for (const [loc, size, off] of [[0, 3, 0], [1, 3, 3], [2, 4, 6], [3, 3, 10]]) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, st, off * 4);
  }
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx instanceof Uint32Array ? idx : new Uint32Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: idx.length, ranges: ranges || [[0, idx.length], [0, 0], [0, 0]], dispose() { gl.deleteVertexArray(vao); gl.deleteBuffer(vbo); gl.deleteBuffer(ibo); } };
}

function colourTarget(gl, w, h) {
  const tex = createTexture(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo, w, h, dispose() { gl.deleteTexture(tex); gl.deleteFramebuffer(fbo); } };
}

export async function createRenderer(canvas, { phone = false } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  if (!gl) throw new Error('This page needs WebGL 2.');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This page needs float render targets.');
  gl.getExtension('OES_texture_float_linear');
  const progs = await createProgramsAsync(gl, {
    glaze: [S.SURF_VS, S.SURF_FS.glaze], broken: [S.SURF_VS, S.SURF_FS.broken], gold: [S.SURF_VS, S.SURF_FS.gold], far: [S.SURF_VS, S.SURF_FS.far], goldFar: [S.SURF_VS, S.SURF_FS.goldFar],
    wood: [S.SURF_VS, S.SURF_FS.wood], paper: [S.SURF_VS, S.SURF_FS.paper], depth: [S.DEPTH_VS, S.DEPTH_FS],
    coc: [S.QUAD_VS, S.COC_FS], woodBake: [S.QUAD_VS, S.WOOD_BAKE_FS], dof: [S.QUAD_VS, S.DOF_FS], dofSmooth: [S.QUAD_VS, S.DOF_SMOOTH_FS], fin: [S.QUAD_VS, S.FINAL_FS],
  });
  const keySh = createShadowTarget(gl, phone ? 1536 : 2048), topSh = createShadowTarget(gl, 1024);
  const emptyVao = gl.createVertexArray();
  // bake the walnut grain once into a mipmapped texture (it never changes)
  const WOOD_TEX = phone ? 1024 : 2048;
  const woodTex = createTexture(gl, WOOD_TEX, WOOD_TEX, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
  {
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, woodTex, 0);
    gl.viewport(0, 0, WOOD_TEX, WOOD_TEX);
    gl.useProgram(progs.woodBake.program);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.bindTexture(gl.TEXTURE_2D, woodTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    const an = gl.getExtension('EXT_texture_filter_anisotropic');
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  }
  const rawSampler = gl.createSampler();
  gl.samplerParameteri(rawSampler, gl.TEXTURE_COMPARE_MODE, gl.NONE);
  gl.samplerParameteri(rawSampler, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.samplerParameteri(rawSampler, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  let scene = null, cocT = null, dofT = null, dof2 = null;

  const lightVP = (dir, up) => {
    const c = [0, 0.03, -0.02];
    const eye = [c[0] + dir[0], c[1] + dir[1], c[2] + dir[2]];
    return M.multiply(M.ortho(-SHADOW_HALF, SHADOW_HALF, -SHADOW_HALF, SHADOW_HALF, 0.4, 1.6), M.lookAt(eye, c, up));
  };
  const keyVP = lightVP(KEY_DIR, [0, 1, 0]), topVP = lightVP(TOP_DIR, [0, 0, -1]);

  function ensureTargets(w, h) {
    if (scene && scene.w === w && scene.h === h) return;
    if (scene) { scene.dispose(); cocT.dispose(); dofT.dispose(); dof2.dispose(); }
    scene = createSceneTarget(gl, w, h, { hdr: true, samples: phone ? 2 : 4 });
    cocT = colourTarget(gl, w, h);
    dofT = colourTarget(gl, Math.max(1, w >> 1), Math.max(1, h >> 1));
    dof2 = colourTarget(gl, Math.max(1, w >> 1), Math.max(1, h >> 1));
  }

  // part: which index range of each mesh to draw (-1: all)
  function drawObjects(prog, objects, U, depthOnly, part = -1) {
    for (const ob of objects) {
      if (!ob.mesh || ob.hidden) continue;
      if (depthOnly && ob.noShadow) continue;
      U.uModel = ob.model;
      if (!depthOnly) {
        U.uMat = ob.mat || 0; U.uCentre = ob.centre || [0, 0, 0];
        U.uForceGold = ob.forceGold || 0; U.uFillShow = ob.fillShow ?? 1;
        U.uSeed = ob.seed ?? 1; U.uFlow = ob.flow ?? 2; U.uCrack = ob.crack ?? -1;
        U.uPaint = ob.dabs ? 1 : 0; if (ob.dabs) { U.uDabs = ob.dabs; U.uDabN = ob.dabN; }
        if (ob.glaze) { U.uGlazeThin = ob.glaze[0]; U.uGlazeThick = ob.glaze[1]; }
      }
      setUniforms(gl, prog, U);
      gl.bindVertexArray(ob.mesh.vao);
      if (part < 0) gl.drawElements(gl.TRIANGLES, ob.mesh.count, gl.UNSIGNED_INT, 0);
      else {
        const [first, n] = ob.mesh.ranges[part];
        if (n) gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, first * 4);
      }
    }
  }

  // frame: { w, h, cam: { view, proj, eye, near, far, focus }, objects, shadowsDirty, time }
  function draw(frame) {
    const { w, h, cam } = frame;
    ensureTargets(w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    if (frame.shadowsDirty) {
      gl.useProgram(progs.depth.program);
      for (const [sh, vp] of [[keySh, keyVP], [topSh, topVP]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, sh.fbo);
        gl.viewport(0, 0, sh.size, sh.size);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2.0);
        drawObjects(progs.depth, frame.objects, { uVP: vp }, true);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
    }
    // the scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.drawFbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.02, 0.02, 0.02, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, keySh.depth);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, topSh.depth);
    // the same depth maps again on units 2 and 3, read through a sampler with no comparison
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, keySh.depth); gl.bindSampler(2, rawSampler);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, topSh.depth); gl.bindSampler(3, rawSampler);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, woodTex);
    const U = {
      uVP: M.multiply(cam.proj, cam.view), uEye: cam.eye, uKeyVP: keyVP, uTopVP: topVP,
      uKeyShadow: 0, uTopShadow: 1, uKeyDepth: 2, uTopDepth: 3, uWood: 4, uFoot: frame.foot || [0, 0, 0, 0], uDebug: frame.debug || 0, uKeyTexel: [2 * SHADOW_HALF / keySh.size, 0], uTopTexel: [2 * SHADOW_HALF / topSh.size, 0],
    };
    // one program per material and part, nearest things first so hidden pixels are skipped
    const bowls = frame.objects.filter((ob) => !ob.mat && !ob.far && !ob.forceGold);
    const passes = [
      [progs.glaze, bowls, 0], [progs.gold, bowls, 2], [progs.broken, bowls, 1],
      [progs.gold, frame.objects.filter((ob) => ob.forceGold), -1],
      [progs.far, frame.objects.filter((ob) => ob.far), 0], [progs.goldFar, frame.objects.filter((ob) => ob.far), 2],
      [progs.wood, frame.objects.filter((ob) => ob.mat === 1 || ob.mat === 3), -1],
      [progs.paper, frame.objects.filter((ob) => ob.mat === 2), -1],
    ];
    for (const [prog, list, part] of passes) {
      if (!list.length) continue;
      gl.useProgram(prog.program);
      drawObjects(prog, list, U, false, part);
    }
    gl.bindSampler(2, null); gl.bindSampler(3, null);
    scene.resolve();
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(emptyVao);
    // lens: how blurred each pixel is, a blurred copy at half size, then the mix and the print
    const px = Math.min(h, w * 1.25) / 1080;     // blur sized to the short side on tall screens
    const maxCoc = LENS.maxCoc * px;
    gl.bindFramebuffer(gl.FRAMEBUFFER, cocT.fbo);
    gl.useProgram(progs.coc.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scene.color);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, scene.depth);
    setUniforms(gl, progs.coc, { uColor: 0, uDepth: 1, uNearFar: [cam.near, cam.far], uFocus: cam.focus, uAperture: (cam.aperture ?? LENS.aperture) * px, uMaxCoc: maxCoc });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dofT.fbo);
    gl.viewport(0, 0, dofT.w, dofT.h);
    gl.useProgram(progs.dof.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cocT.tex);
    setUniforms(gl, progs.dof, { uSrc: 0, uPx: [1 / w, 1 / h], uMaxCoc: maxCoc });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dof2.fbo);
    gl.useProgram(progs.dofSmooth.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dofT.tex);
    setUniforms(gl, progs.dofSmooth, { uSrc: 0 });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(progs.fin.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cocT.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, dof2.tex);
    setUniforms(gl, progs.fin, { uSharp: 0, uBlur: 1, uExposure: frame.exposure ?? LENS.exposure, uTime: frame.time || 0 });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  // wait for the GPU to finish (for timing), without reading a float target
  function finish() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }

  return { gl, draw, finish, upload: (v, i, r) => uploadMesh(gl, v, i, r) };
}
