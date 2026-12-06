// src/render.js
// Draws the table scene: bake at load (light atlas for the table, room light per vertex for the
// props, ambient occlusion per vertex for the toys, a cube map of the baked table for the toys to
// reflect), then each frame: toy shadows, the scene into a multisampled float target, lens blur,
// dust in the sunbeam, bloom, film.

import { createPrograms, setUniforms, createTexture, createShadowTarget, createSceneTarget } from '../engine/glkit.js';
import * as m4 from '../engine/mat4.js';
import { pack, empty, roundedBox } from '../engine/mesh.js';
import { quat } from '../engine/rigid.js';
import * as SH from './shaders.js';
import { WINDOW } from './props.js';
import { ROD } from './toys.js';

export const SUN_DIR = (() => { const d = [-0.27, 0.42, 0.87]; const l = Math.hypot(...d); return d.map((x) => x / l); })();
export const SUN_COL = [15.5, 12.6, 9.4];
const BOUNCE = [0.34, 0.23, 0.14];
const STATIC_BOUNDS = [[-1.32, -0.04, -0.88], [1.32, 0.24, 0.88]];
const TRACK_BOUNDS = [[-1.15, -0.02, -0.66], [1.15, 0.2, 0.64]];

// ---- the room light as a function of direction, the same as roomEnv in the shaders
function smooth(e0, e1, x) { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
function barMask(d, w, pen) { return smooth(w * 0.5 - pen, w * 0.5 + pen, Math.abs(d)); }
export function roomEnv(d, rough) {
  let col;
  if (d[1] >= 0) col = [0.36, 0.33, 0.29].map((a, i) => (a + ([0.30, 0.29, 0.28][i] - a) * d[1]) * 0.95);
  else { const t = Math.min(1, -d[1] * 3); col = [0.42, 0.29, 0.18].map((a, i) => (a + ([0.12, 0.08, 0.05][i] - a) * t) * 0.8); }
  if (d[2] > 0.02) {
    const qx = (d[0] / d[2]) * WINDOW.z, qy = (d[1] / d[2]) * WINDOW.z + 0.03;
    const pen = 0.01 + rough * rough * 1.4;
    let m = smooth(-pen, pen, qx - WINDOW.x0) * smooth(-pen, pen, WINDOW.x1 - qx) * smooth(-pen, pen, qy - WINDOW.y0) * smooth(-pen, pen, WINDOW.y1 - qy);
    const bars = barMask(qx - WINDOW.cols[0], WINDOW.bar, pen) * barMask(qx - WINDOW.cols[1], WINDOW.bar, pen) * barMask(qy - WINDOW.rows[0], WINDOW.bar, pen);
    m *= 1 + (bars - 1) * (1 - rough);
    const t = Math.min(1, Math.max(0, d[1] * 1.3));
    const sky = [1.0, 0.97, 0.9].map((a, i) => (a + ([0.62, 0.78, 1.0][i] - a) * t) * 3.2 * (1 - 0.25 * rough));
    col = col.map((c, i) => c + (sky[i] - c) * m);
  }
  return col;
}

function fibonacciSphere(n) {
  const out = [], ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y); out.push([Math.cos(i * ga) * r, y, Math.sin(i * ga) * r]); }
  return out;
}

// an orthographic light camera looking along -dir that holds the box
function lightCamera(dir, bounds) {
  const c = [0, 1, 2].map((k) => (bounds[0][k] + bounds[1][k]) / 2);
  const up = Math.abs(dir[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  const eye = [c[0] + dir[0] * 4, c[1] + dir[1] * 4, c[2] + dir[2] * 4];
  const view = m4.lookAt(eye, c, up);
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < 8; i++) {
    const p = [bounds[i & 1][0], bounds[(i >> 1) & 1][1], bounds[(i >> 2) & 1][2]];
    const v = [0, 1, 2].map((r) => view[r] * p[0] + view[4 + r] * p[1] + view[8 + r] * p[2] + view[12 + r]);
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); }
  }
  const proj = m4.ortho(mn[0], mx[0], mn[1], mx[1], -mx[2] - 0.05, -mn[2] + 0.05);
  return m4.multiply(proj, view);
}

function texFromCanvas(gl, c, opts = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const wrap = opts.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return t;
}

export function createRenderer(canvas, { toys, props, sugar, dust }) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  if (!gl) throw new Error('WebGL2 is not available');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Float render targets are not available');
  gl.getExtension('EXT_float_blend');
  gl.getExtension('OES_texture_float_linear');

  const P = createPrograms(gl, {
    main: [SH.MAIN_VS, SH.MAIN_FS], depth: [SH.DEPTH_VS, SH.DEPTH_FS], bake: [SH.BAKE_VS, SH.BAKE_FS], bakev: [SH.BAKEV_VS, SH.BAKE_FS],
    dilate: [SH.QUAD_VS, SH.DILATE_FS], sugar: [SH.SUGAR_VS, SH.SUGAR_FS], coc: [SH.QUAD_VS, SH.COC_FS], dof: [SH.QUAD_VS, SH.DOF_FS],
    combine: [SH.QUAD_VS, SH.COMBINE_FS], bright: [SH.QUAD_VS, SH.BRIGHT_FS], blur: [SH.QUAD_VS, SH.BLUR_FS], final: [SH.QUAD_VS, SH.FINAL_FS],
    dust: [SH.DUST_VS, SH.DUST_FS],
  });
  const emptyVao = gl.createVertexArray();

  const shared = {
    uSunDir: SUN_DIR, uSunCol: SUN_COL,
    uWin: [WINDOW.x0, WINDOW.x1, WINDOW.y0, WINDOW.y1], uWinBars: [WINDOW.cols[0], WINDOW.cols[1], WINDOW.rows[0], WINDOW.bar], uWinZ: WINDOW.z,
  };

  function upload(mesh) {
    const pk = pack(mesh);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, pk.verts, gl.STATIC_DRAW);
    const st = 40;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, st, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, st, 32);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, pk.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: pk.count, nverts: pk.verts.length / 10, bake: null };
  }
  function setBake(g, data) {
    gl.bindVertexArray(g.vao);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
    g.bake = b;
  }
  const draw = (g) => { gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0); };

  // ---- textures
  const white = texFromCanvas(gl, (() => { const c = document.createElement('canvas'); c.width = c.height = 4; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 4, 4); return c; })());
  const texCache = new Map();
  const tex = (c, opts) => { if (!c) return null; if (!texCache.has(c)) texCache.set(c, texFromCanvas(gl, c, opts)); return texCache.get(c); };

  // ---- static items
  const statics = props.map((it) => {
    const g = upload(it.mesh);
    const lm = it.lightmap === 'table' ? 0 : it.lightmap === 'none' ? 3 : 1;
    const repeat = !!it.mat.uvScale && (it.mat.uvScale[0] !== 1 || it.mat.uvScale[1] !== 1);
    return { ...it, g, light: lm, tex: tex(it.mat.tex, { repeat }), data: tex(it.mat.data, { repeat }) };
  });
  const colander = props.find((p) => p.name === 'colander');
  // colander centre and radius for the hole pattern: from its mesh bounds
  const colB = (() => { const p = colander.mesh.pos; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let k = 0; k < p.length; k += 3) for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p[k + i]); mx[i] = Math.max(mx[i], p[k + i]); } return [(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2, (mx[0] - mn[0]) / 2]; })();
  shared.uColander = colB;

  // ---- toys: body, wheels, key, legs
  const rod = upload(ROD);
  const toyG = toys.map((t) => {
    const parts = { body: upload(t.body), wheels: t.wheels.map((w) => upload(w.mesh)), key: upload(t.key.mesh), foot: t.legs ? upload(t.legs.foot) : null };
    return { toy: t, parts, tex: tex(t.print.colour), data: tex(t.print.data) };
  });

  // ---- sugar grains: one small faceted crystal, instanced
  const grain = upload(roundedBox(0.0007, 0.0006, 0.0007, 0.00008, { n: 1 }));
  gl.bindVertexArray(grain.vao);
  const instBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  gl.bufferData(gl.ARRAY_BUFFER, sugar, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(5, 1);
  gl.bindVertexArray(null);
  const sugarCount = sugar.length / 4;

  // ---- dust motes
  const dustVao = gl.createVertexArray();
  gl.bindVertexArray(dustVao);
  const dustBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, dustBuf);
  gl.bufferData(gl.ARRAY_BUFFER, dust, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
  gl.bindVertexArray(null);
  const dustCount = dust.length / 4;

  // ---- shadow maps
  const SHADOW = 2048;
  const staticShadow = createShadowTarget(gl, SHADOW);
  const dynShadow = createShadowTarget(gl, SHADOW);
  const sunMat = lightCamera(SUN_DIR, TRACK_BOUNDS);

  function depthPass(target, vp, list, extra) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.size, target.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.colorMask(false, false, false, false);
    gl.useProgram(P.depth.program);
    for (const it of list) {
      setUniforms(gl, P.depth, { uVP: vp, uModel: it.model || IDENT, uHoles: it.holes ? 1 : 0, uColander: colB });
      draw(it.g);
    }
    if (extra) extra(vp);
    gl.colorMask(true, true, true, true);
  }
  const IDENT = m4.identity();
  const casters = statics.filter((s) => !s.far && !s.pose);
  const movers = statics.filter((s) => s.pose);
  depthPass(staticShadow, sunMat, casters);
  depthPass(dynShadow, sunMat, []);

  // ---------------------------------------------------------------- bake
  const bakeMap = createShadowTarget(gl, 2048);
  const TW = 2048, TH = 1360;
  const mkTarget = (w, h, fmt = gl.RGBA16F) => {
    const t = createTexture(gl, w, h, fmt, gl.RGBA, fmt === gl.RGBA8 ? gl.UNSIGNED_BYTE : gl.HALF_FLOAT, gl.LINEAR);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fbo, w, h };
  };
  const tableLM = mkTarget(TW, TH), tableCover = mkTarget(TW, TH, gl.RGBA8), tableLM2 = mkTarget(TW, TH);
  const tableItem = statics.find((s) => s.light === 0);
  // vertex bake: every per-vertex prop gets a run of pixels
  const vItems = statics.filter((s) => s.light === 1);
  let vTotal = 0;
  for (const s of vItems) { s.vbase = vTotal; vTotal += s.g.nverts; }
  const VW = 1024, VH = Math.max(1, Math.ceil(vTotal / VW));
  const vTarget = mkTarget(VW, VH);

  function* bakeSteps() {
    gl.disable(gl.CULL_FACE);
    // coverage of the table atlas
    gl.bindFramebuffer(gl.FRAMEBUFFER, tableCover.fbo);
    gl.viewport(0, 0, TW, TH);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    for (const t of [tableLM, vTarget]) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clear(gl.COLOR_BUFFER_BIT); }
    const dirs = [];
    // sun: a small cone of directions (the sun's disc and a little haze)
    const SUNS = 16;
    for (let i = 0; i < SUNS; i++) {
      const a = i * 2.39996, r = Math.sqrt((i + 0.5) / SUNS) * 0.012;
      const t1 = [SUN_DIR[2], 0, -SUN_DIR[0]], t1l = Math.hypot(...t1);
      const u = t1.map((x) => x / t1l), v = [SUN_DIR[1] * u[2] - SUN_DIR[2] * u[1], SUN_DIR[2] * u[0] - SUN_DIR[0] * u[2], SUN_DIR[0] * u[1] - SUN_DIR[1] * u[0]];
      const d = SUN_DIR.map((x, k) => x + u[k] * Math.cos(a) * r + v[k] * Math.sin(a) * r);
      const l = Math.hypot(...d);
      dirs.push({ d: d.map((x) => x / l), mode: 0, w: 1 / SUNS });
    }
    const M = 96;
    for (const d of fibonacciSphere(M)) dirs.push({ d, mode: 1, w: 4 / M, L: d[1] < 0 ? BOUNCE : roomEnv(d, 0.25) });
    let done = 0;
    for (const dd of dirs) {
      const vp = lightCamera(dd.d, STATIC_BOUNDS);
      depthPass(bakeMap, vp, casters.filter((s) => !(dd.d[1] < 0 && s.light === 0) && !(dd.d[1] < 0 && s.name === 'table edge')));
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.disable(gl.DEPTH_TEST);
      const u = { uMap: 0, uMapMat: vp, uDir: dd.d, uMode: dd.mode, uWeight: dd.w, uRadiance: dd.L || [0, 0, 0], uTexel: 1 / 2048, uModel: IDENT };
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bakeMap.depth);
      // table atlas
      gl.bindFramebuffer(gl.FRAMEBUFFER, tableLM.fbo); gl.viewport(0, 0, TW, TH);
      gl.useProgram(P.bake.program); setUniforms(gl, P.bake, u); draw(tableItem.g);
      // props, one pixel per vertex
      gl.bindFramebuffer(gl.FRAMEBUFFER, vTarget.fbo); gl.viewport(0, 0, VW, VH);
      gl.useProgram(P.bakev.program);
      for (const s of vItems) {
        if (dd.mode === 0) continue;
        setUniforms(gl, P.bakev, { ...u, uMode: 4, uBase: s.vbase, uWidth: VW, uHeight: VH, uModel: s.pose ? s.pose() : IDENT });
        gl.bindVertexArray(s.g.vao); gl.drawArrays(gl.POINTS, 0, s.g.nverts);
      }
      gl.disable(gl.BLEND);
      done++;
      if (done % 8 === 0) yield done / (dirs.length + 60);
    }
    // coverage, then fill the gaps
    gl.bindFramebuffer(gl.FRAMEBUFFER, tableCover.fbo); gl.viewport(0, 0, TW, TH);
    gl.useProgram(P.bake.program);
    setUniforms(gl, P.bake, { uMap: 0, uMapMat: IDENT, uDir: [0, 1, 0], uMode: 3, uWeight: 1, uTexel: 0, uModel: IDENT });
    gl.colorMask(true, true, true, true);
    // write 1 into every channel where the table is
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    draw(tableItem.g);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tableLM2.fbo);
    gl.useProgram(P.dilate.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tableLM.t);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tableCover.t);
    setUniforms(gl, P.dilate, { uSrc: 0, uCover: 1 });
    gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    yield 0.7;
    // read the per-vertex bake back into vertex buffers
    const px = new Float32Array(VW * VH * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, vTarget.fbo);
    gl.readPixels(0, 0, VW, VH, gl.RGBA, gl.FLOAT, px);
    for (const s of vItems) setBake(s.g, px.subarray(s.vbase * 4, (s.vbase + s.g.nverts) * 4));
    yield 0.75;
    // toys: ambient occlusion in their own space, standing on a floor
    const floorG = upload((() => { const m = empty(); m.pos.push(-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1); m.nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0); m.uv.push(0, 0, 1, 0, 1, 1, 0, 1); m.uv2.push(0, 0, 1, 0, 1, 1, 0, 1); m.idx.push(0, 2, 1, 0, 3, 2); return m; })());
    for (const tg of toyG) {
      const t = tg.toy;
      const parts = [{ g: tg.parts.body, model: IDENT }, ...t.wheels.map((w, i) => ({ g: tg.parts.wheels[i], model: m4.multiply(T4(w.at), w.flip ? rotY(Math.PI) : IDENT) })), { g: tg.parts.key, model: keyRest(t) }];
      const floorM = m4.multiply(T4([0, t.ground - 0.0002, 0]), S4(0.3));
      let total = 0;
      for (const p of parts) { p.base = total; total += p.g.nverts; }
      const H = Math.ceil(total / VW);
      const tgt = mkTarget(VW, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const bounds = [[-0.06, t.ground - 0.001, -0.05], [0.06, t.ground + 0.08, 0.05]];
      const D = fibonacciSphere(64).filter((d) => d[1] > -0.05);
      for (const d of D) {
        const vp = lightCamera(d, bounds);
        depthPass(bakeMap, vp, [...parts, { g: floorG, model: floorM }]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fbo); gl.viewport(0, 0, VW, H);
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(P.bakev.program);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bakeMap.depth);
        for (const p of parts) {
          setUniforms(gl, P.bakev, { uMap: 0, uMapMat: vp, uDir: d, uMode: 2, uWeight: 4 / 64, uTexel: 1 / 2048 * 0.05, uModel: p.model, uBase: p.base, uWidth: VW, uHeight: H });
          gl.bindVertexArray(p.g.vao); gl.drawArrays(gl.POINTS, 0, p.g.nverts);
        }
        gl.disable(gl.BLEND);
      }
      const px2 = new Float32Array(VW * H * 4);
      gl.readPixels(0, 0, VW, H, gl.RGBA, gl.FLOAT, px2);
      for (const p of parts) {
        const out = new Float32Array(p.g.nverts * 4);
        for (let i = 0; i < p.g.nverts; i++) { const a = Math.min(1, px2[(p.base + i) * 4 + 3] * 1.05); out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 1; out[i * 4 + 3] = Math.pow(a, 0.8); }
        setBake(p.g, out);
      }
      yield 0.75 + 0.05 * (toyG.indexOf(tg) + 1);
    }
    // rods and feet: lightly occluded everywhere
    for (const g of [rod, ...toyG.map((t) => t.parts.foot).filter(Boolean)]) { const o = new Float32Array(g.nverts * 4).fill(0.8); setBake(g, o); }
    captureEnv();
    yield 1;
  }

  // ---------------------------------------------------------------- cube map of the baked table
  const ENV = 128;
  const envTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, envTex);
  for (let f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA16F, ENV, ENV, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const envFbo = gl.createFramebuffer(), envDepth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, envDepth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, ENV, ENV);
  function captureEnv() {
    const eye = [0, 0.035, -0.02];
    const faces = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
    const proj = m4.perspective(Math.PI / 2, 1, 0.01, 10);
    gl.bindFramebuffer(gl.FRAMEBUFFER, envFbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, envDepth);
    for (let f = 0; f < 6; f++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, envTex, 0);
      gl.viewport(0, 0, ENV, ENV);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const [d, up] = faces[f];
      const view = m4.lookAt(eye, [eye[0] + d[0], eye[1] + d[1], eye[2] + d[2]], up);
      drawStatics(m4.multiply(proj, view), eye, { capture: true });
    }
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, envTex);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
  }

  // ---------------------------------------------------------------- drawing
  let toyContact = { pos: new Float32Array(16), dir: new Float32Array(16) };
  function bindCommon(prog, vp, eye, capture) {
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tableLM2.t);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_CUBE_MAP, envTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, staticShadow.depth);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, dynShadow.depth);
    setUniforms(gl, prog, {
      ...shared, uVP: vp, uCam: eye, uLM: 2, uEnv: 3, uStatic: 4, uDyn: 5, uStaticMat: sunMat, uDynMat: sunMat, uEnvLod: Math.log2(ENV),
      uCapture: capture ? 1 : 0, uTex: 0, uData: 1, uToys: toyContact.pos, uToyDir: toyContact.dir,
    });
  }
  function drawStatics(vp, eye, { capture = false } = {}) {
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(P.main.program);
    bindCommon(P.main, vp, eye, capture);
    if (capture) setUniforms(gl, P.main, { uToys: new Float32Array(16) });
    for (const s of statics) {
      if (s.tea && capture) continue;
      const m = s.mat;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.tex || white);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s.data || white);
      if (!s.g.bake) gl.vertexAttrib4f(4, 0.3, 0.27, 0.24, 1);
      setUniforms(gl, P.main, {
        uModel: s.pose ? s.pose() : IDENT, uKind: { tin: 0, wood: 1, cloth: 2, paper: 2, paint: 2, ceramic: 3, metal: 4, butter: 5, glow: 6 }[m.kind], uLight: s.light,
        uHasTex: s.tex ? 1 : 0, uHasData: s.data ? 1 : 0, uHoles: m.holes ? 1 : 0, uDots: m.dots ? 1 : 0, uBand: m.band ? 1 : 0,
        uColor: m.color || [1, 1, 1], uTint: m.tint || [1, 1, 1], uRough: m.rough ?? 0.5, uCoat: m.coat || 0, uStrength: m.strength || 1, uUVScale: m.uvScale || [1, 1],
      });
      draw(s.g);
    }
  }

  // pose of every toy part this frame: [{ g, model }]
  function toyParts(tg, st) {
    const t = tg.toy;
    const B = quat.toMat(st.q, st.pos);
    const out = [{ g: tg.parts.body, model: B }];
    t.wheels.forEach((w, i) => {
      const spin = st.wheelSpin[i] || 0;
      let m = m4.multiply(B, T4([w.at[0], w.at[1] + (st.wobble || 0) * Math.sin(spin) * 0.0003, w.at[2]]));
      if (w.front) m = m4.multiply(m, rotY(st.steer || 0));
      m = m4.multiply(m, rotZ(-spin));
      if (w.flip) m = m4.multiply(m, rotY(Math.PI));
      out.push({ g: tg.parts.wheels[i], model: m });
    });
    out.push({ g: tg.parts.key, model: m4.multiply(B, m4.multiply(keyRest(t), rotX(st.keyAngle || 0))) });
    if (t.legs && st.legs) {
      for (const seg of st.legs.rods) out.push({ g: rod, model: m4.multiply(B, seg), rod: true });
      for (const f of st.legs.feet) out.push({ g: tg.parts.foot, model: m4.multiply(B, f) });
    }
    return out;
  }

  // ---------------------------------------------------------------- targets and post
  let W = 0, H = 0, scene = null, cocT = null, half = null, full = null, bl1 = null, bl2 = null, samples = 4;
  function resize(w, h, msaa) {
    if (w === W && h === H && scene && samples === msaa) return;
    W = w; H = h; samples = msaa;
    for (const t of [scene]) if (t) t.dispose();
    scene = createSceneTarget(gl, W, H, { hdr: true, samples: msaa });
    const mk = (w2, h2) => { const t = createTexture(gl, w2, h2, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, fbo: f, w: w2, h: h2 }; };
    cocT = mk(W, H); half = mk(W >> 1, H >> 1); full = mk(W, H);
    bl1 = mk(W >> 2, H >> 2); bl2 = mk(W >> 2, H >> 2);
  }
  const quadPass = (prog, target, u, texs) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : canvas.width, target ? target.h : canvas.height);
    gl.useProgram(prog.program);
    texs.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    setUniforms(gl, prog, u);
    gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // frame: { view, proj, eye, near, far, focus, aperture, toys: [state], time, exposure, flash, sepia, grain }
  function render(f) {
    const msaa = f.msaa ?? 4;
    resize(f.width, f.height, msaa);
    // contact shadow data for the table
    toyContact.pos.fill(0); toyContact.dir.fill(0);
    f.toys.forEach((st, i) => {
      if (i > 3) return;
      const fw = quat.rot(st.q, [1, 0, 0]), l = Math.hypot(fw[0], fw[2]) || 1;
      toyContact.pos.set([st.pos[0], st.pos[2], 0.022, st.pos[1] + st.toy.ground + 0.02], i * 4);
      toyContact.dir.set([fw[0] / l, fw[2] / l, 0.07, 0], i * 4);
    });
    const allParts = f.toys.map((st) => ({ st, parts: toyParts(toyG[st.index], st) }));
    // toy shadows
    gl.disable(gl.CULL_FACE);
    depthPass(dynShadow, sunMat, [], () => {
      for (const { parts } of allParts) for (const p of parts) { setUniforms(gl, P.depth, { uModel: p.model, uHoles: 0 }); draw(p.g); }
      for (const m of movers) { setUniforms(gl, P.depth, { uModel: m.pose(), uHoles: 0 }); draw(m.g); }
    });
    // scene
    const vp = m4.multiply(f.proj, f.view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.drawFbo);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawStatics(vp, f.eye);
    // sugar
    gl.useProgram(P.sugar.program);
    bindCommon(P.sugar, vp, f.eye, false);
    gl.bindVertexArray(grain.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, grain.count, gl.UNSIGNED_INT, 0, sugarCount);
    // toys
    gl.useProgram(P.main.program);
    bindCommon(P.main, vp, f.eye, false);
    for (const { st, parts } of allParts) {
      const tg = toyG[st.index];
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tg.tex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tg.data);
      for (const p of parts) {
        setUniforms(gl, P.main, { uModel: p.model, uKind: 0, uLight: 2, uHasTex: 1, uHasData: 1, uHoles: 0, uDots: 0, uBand: 0, uColor: [1, 1, 1], uTint: [1, 1, 1], uRough: 0.3, uCoat: 1, uUVScale: [1, 1] });
        if (p.rod) {
          // rods carry the frame colour: point them at the toy's lacquer patch
          setUniforms(gl, P.main, { uKind: 4, uColor: [0.75, 0.42, 0.18], uRough: 0.3, uHasData: 0 });
        }
        draw(p.g);
      }
    }
    // the time-trial ghost: the same toy, no shadow, a screen of dots and a cool tint
    if (f.ghost) {
      const st = f.ghost, tg = toyG[st.index];
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tg.tex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tg.data);
      for (const p of toyParts(tg, st)) {
        setUniforms(gl, P.main, { uModel: p.model, uKind: p.rod ? 4 : 0, uLight: 2, uHasTex: 1, uHasData: p.rod ? 0 : 1, uHoles: 0, uDots: 0, uBand: 0, uColor: p.rod ? [0.75, 0.42, 0.18] : [1, 1, 1], uTint: [1.3, 1.5, 1.9], uRough: 0.3, uCoat: 1, uUVScale: [1, 1], uGhost: 1 });
        draw(p.g);
      }
      setUniforms(gl, P.main, { uGhost: 0 });
    }
    scene.resolve();
    // lens: signed blur size, half-size gather, combine
    const pxScale = H / 1080;
    const maxCoc = 22 * pxScale;
    quadPass(P.coc, cocT, { uColor: 0, uDepth: 1, uNearFar: [f.near, f.far], uFocus: f.focus, uAperture: f.aperture * pxScale, uMaxCoc: maxCoc }, [scene.color, scene.depth]);
    quadPass(P.dof, half, { uSrc: 0, uPx: [1 / W, 1 / H], uMaxCoc: maxCoc }, [cocT.t]);
    quadPass(P.combine, full, { uSharp: 0, uBlur: 1 }, [cocT.t, half.t]);
    // dust in the sunbeam, straight onto the blurred picture
    gl.bindFramebuffer(gl.FRAMEBUFFER, full.fbo); gl.viewport(0, 0, W, H);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(P.dust.program);
    setUniforms(gl, P.dust, { ...shared, uVP: vp, uTime: f.time, uFocus: f.focus, uAperture: f.aperture * pxScale, uPxScale: 1, uCam: f.eye });
    gl.bindVertexArray(dustVao); gl.drawArrays(gl.POINTS, 0, dustCount);
    gl.disable(gl.BLEND);
    // bloom
    quadPass(P.bright, bl1, { uSrc: 0, uPx: [1 / W, 1 / H] }, [full.t]);
    quadPass(P.blur, bl2, { uSrc: 0, uStep: [1.6 / bl1.w, 0] }, [bl1.t]);
    quadPass(P.blur, bl1, { uSrc: 0, uStep: [0, 1.6 / bl1.h] }, [bl2.t]);
    quadPass(P.final, null, { uSrc: 0, uBloom: 1, uExposure: f.exposure ?? 1, uTime: f.time, uGrain: f.grain ?? 0.035, uFlash: f.flash || 0, uSepia: f.sepia || 0, uRes: [canvas.width, canvas.height] }, [full.t, bl1.t]);
  }

  // time one frame on the GPU (for the speed check)
  function finish() { const p = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); }

  return { gl, bakeSteps, render, finish, sunMat };
}

function T4(p) { const m = m4.identity(); m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; return m; }
function S4(s) { const m = m4.identity(); m[0] = m[5] = m[10] = s; return m; }
function rotX(a) { const c = Math.cos(a), s = Math.sin(a), m = m4.identity(); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; }
function rotY(a) { const c = Math.cos(a), s = Math.sin(a), m = m4.identity(); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; }
function rotZ(a) { const c = Math.cos(a), s = Math.sin(a), m = m4.identity(); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; }
// the key at rest: at its socket, stem pointing along its direction
function keyRest(t) {
  const d = t.key.dir, l = Math.hypot(...d), x = d.map((v) => v / l);
  const up = Math.abs(x[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let z = [x[1] * up[2] - x[2] * up[1], x[2] * up[0] - x[0] * up[2], x[0] * up[1] - x[1] * up[0]];
  const zl = Math.hypot(...z); z = z.map((v) => v / zl);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const m = m4.identity();
  m[0] = x[0]; m[1] = x[1]; m[2] = x[2]; m[4] = y[0]; m[5] = y[1]; m[6] = y[2]; m[8] = z[0]; m[9] = z[1]; m[10] = z[2];
  m[12] = t.key.at[0]; m[13] = t.key.at[1]; m[14] = t.key.at[2];
  return m;
}
export { T4, rotX, rotY, rotZ };
