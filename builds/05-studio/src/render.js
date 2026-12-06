// src/render.js
// The live studio: the room drawn with its baked light, then the moving parts on top (the view
// outside, the screens, the window glass, dust), into an HDR target at an adaptive scale, then
// bloom and the finishing curve to the screen.
import { createPrograms, setUniforms, createSceneTarget } from '../engine/glkit.js';
import * as S from './shaders.js';
import { FLOATS } from './geometry.js';
import { ROOM, WINDOW, LAMP, MONITOR } from './room.js';

export function createRenderer(canvas, geo) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is not available');
  const hdr = !!gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  const P = createPrograms(gl, {
    room: [S.ROOM_VS, S.ROOM_FS], screen: [S.SCREEN_VS, S.SCREEN_FS], outside: [S.OUTSIDE_VS, S.OUTSIDE_FS],
    glass: [S.OUTSIDE_VS, S.GLASS_FS], dust: [S.DUST_VS, S.DUST_FS],
    bright: [S.QUAD_VS, S.BRIGHT_FS], down: [S.QUAD_VS, S.DOWN_FS], fin: [S.QUAD_VS, S.FINAL_FS],
  });

  // ---- the room's vertex array (also used by the baker)
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, geo.verts, gl.STATIC_DRAW);
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);
  const st = FLOATS * 4;
  [[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 2, 8], [4, 3, 10], [5, 1, 13], [6, 1, 14]].forEach(([loc, n, off]) => {
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, st, off * 4);
  });
  gl.bindVertexArray(null);

  // ---- small meshes: screens, the outside plane, the glass
  function meshVAO(m) {
    const a = gl.createVertexArray();
    gl.bindVertexArray(a);
    const data = [];
    for (let k = 0; k < m.pos.length / 3; k++) data.push(m.pos[k * 3], m.pos[k * 3 + 1], m.pos[k * 3 + 2], m.nrm[k * 3], m.nrm[k * 3 + 1], m.nrm[k * 3 + 2], m.uv[k * 2], m.uv[k * 2 + 1]);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(m.idx), gl.STATIC_DRAW);
    for (const [loc, n, off] of [[0, 3, 0], [1, 3, 3], [2, 2, 6]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 32, off * 4); }
    gl.bindVertexArray(null);
    return { vao: a, count: m.idx.length };
  }
  const plane = (pts) => ({ pos: pts.flat(), nrm: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 0, 1, 1, 1], idx: [0, 1, 2, 1, 3, 2] });
  const screens = { monitor: meshVAO(geo.screens.monitor), laptop: meshVAO(geo.screens.laptop) };
  const W = WINDOW, zo = ROOM.z0 - 2.0;
  const outside = meshVAO(plane([[-14, -8, zo], [16, -8, zo], [-14, 10, zo], [16, 10, zo]]));
  const zg = ROOM.z0 - 0.075;
  const glass = meshVAO(plane([[W.x0, W.y0, zg], [W.x1, W.y0, zg], [W.x0, W.y1, zg], [W.x1, W.y1, zg]]));

  // ---- dust
  const DUST = 1400;
  const dustVAO = gl.createVertexArray();
  gl.bindVertexArray(dustVAO);
  const seeds = new Float32Array(DUST * 4);
  let s = 1; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < seeds.length; k++) seeds[k] = r();
  const db = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, db); gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
  gl.bindVertexArray(null);

  // ---- textures
  const tex = (filter = gl.LINEAR, mips = false) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  };
  const T = { base: tex(), mon: tex(), print: tex(gl.LINEAR, true), monitor: tex(gl.LINEAR, true), laptop: tex(gl.LINEAR, true) };
  function upload(name, source, mips = false) {
    gl.bindTexture(gl.TEXTURE_2D, T[name]);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
  }

  // ---- targets
  let scene = null, bloom = [];
  function ensure(w, h) {
    if (scene && scene.w === w && scene.h === h) return;
    if (scene) { scene.dispose(); for (const b of bloom) { gl.deleteTexture(b.tex); gl.deleteFramebuffer(b.fbo); } }
    scene = createSceneTarget(gl, w, h, { hdr, samples: 4 });
    bloom = [];
    let bw = w, bh = h;
    for (let k = 0; k < 4; k++) {
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, bw, bh, 0, gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
      for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      bloom.push({ tex: t, fbo, w: bw, h: bh });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  const quadVAO = gl.createVertexArray();

  // f: { vp, eye, time, scale, exposure, mon (light on the room), monOn, monOpen, monBright, lamp, fade, px }
  function draw(f) {
    const Wc = canvas.width, Hc = canvas.height;
    const w = Math.max(2, Math.round(Wc * f.scale)), h = Math.max(2, Math.round(Hc * f.scale));
    ensure(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.drawFbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    // the room
    gl.useProgram(P.room.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.base);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.mon);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.print);
    setUniforms(gl, P.room, {
      uVP: f.vp, uTime: f.time, uBase: 0, uMonTex: 1, uPrint: 2, uMon: f.mon, uExposure: f.exposure, uLamp: f.lamp,
      uMonTint: f.monTint, uEye: f.eye, uBulbPos: LAMP.c, uMonC: MONITOR.c, uVStrip: (geo.atlasSize - geo.vertexRows) / geo.atlasSize,
    });
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, geo.idx.length, gl.UNSIGNED_INT, 0);
    // outside, seen through the window
    gl.useProgram(P.outside.program);
    setUniforms(gl, P.outside, { uVP: f.vp, uEye: f.eye, uTime: f.time, uExposure: f.exposure, uSky: f.sky });
    gl.bindVertexArray(outside.vao); gl.drawElements(gl.TRIANGLES, outside.count, gl.UNSIGNED_SHORT, 0);
    // the screens
    gl.useProgram(P.screen.program);
    gl.activeTexture(gl.TEXTURE0);
    for (const [name, on, open, bright] of [['monitor', f.monOn, f.monOpen, f.monBright], ['laptop', 1, 1, 0.55]]) {
      gl.bindTexture(gl.TEXTURE_2D, T[name]);
      setUniforms(gl, P.screen, { uVP: f.vp, uTex: 0, uOn: on, uOpen: open, uExposure: f.exposure, uTime: f.time, uBright: bright, uEye: f.eye });
      gl.bindVertexArray(screens[name].vao); gl.drawElements(gl.TRIANGLES, screens[name].count, gl.UNSIGNED_SHORT, 0);
    }
    // glass and dust, blended
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(P.glass.program);
    setUniforms(gl, P.glass, { uVP: f.vp, uEye: f.eye, uExposure: f.exposure, uLamp: f.lamp });
    gl.bindVertexArray(glass.vao); gl.drawElements(gl.TRIANGLES, glass.count, gl.UNSIGNED_SHORT, 0);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(P.dust.program);
    setUniforms(gl, P.dust, { uVP: f.vp, uTime: f.time, uPx: f.px, uMon: f.mon, uBulbPos: LAMP.c, uMonC: MONITOR.c, uExposure: f.exposure });
    gl.bindVertexArray(dustVAO); gl.drawArrays(gl.POINTS, 0, f.dust ?? DUST);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    scene.resolve();
    // bloom
    gl.bindVertexArray(quadVAO);
    let src = scene.color, sw = w, sh = h;
    bloom.forEach((b, k) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
      gl.viewport(0, 0, b.w, b.h);
      const prog = k === 0 ? P.bright : P.down;
      gl.useProgram(prog.program);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src);
      setUniforms(gl, prog, { uSrc: 0, uTexel: [1 / sw, 1 / sh] });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = b.tex; sw = b.w; sh = b.h;
    });
    // finish
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, Wc, Hc);
    gl.useProgram(P.fin.program);
    [scene.color, bloom[1].tex, bloom[2].tex, bloom[3].tex].forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); });
    setUniforms(gl, P.fin, { uSrc: 0, uB1: 1, uB2: 2, uB3: 3, uTime: f.time, uFade: f.fade, uRes: [Wc, Hc] });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return { gl, vao, draw, upload, hdr };
}
