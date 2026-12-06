// src/bake.js
// Bakes the studio's light into an atlas on the GPU (no Blender here): every texel runs the path
// tracer in BAKE_FS, one sample per pass, in 512 x 512 tiles so no single draw runs long enough
// to upset the driver. Then on the CPU: average, an edge-aware a-trous denoise guided by each
// texel's position and normal, a dilation so bilinear lookups never see empty texels, and an
// 8-bit encoding (sqrt of value / RANGE, dithered) that goes into PNGs for the live page.
import { createProgram, setUniforms } from '../engine/glkit.js';
import { BAKE_VS, BAKE_FS, GBUF_FS, RANGE } from './shaders.js';
import { primTexture } from './geometry.js';
import { LAMP, LEDS, MONITOR } from './room.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// the light settings shared by the bake and the live page
export const LIGHT = {
  bulb: [6.0, 3.6, 1.7], led: [0.9, 0.58, 0.3], mon: [1.25, 1.4, 1.65], sky: 0.55, glow: 1.6,
};

function floatTarget(gl, N, count) {
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const texs = [];
  for (let k = 0; k < count; k++) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, N, N, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0);
    texs.push(t);
  }
  gl.drawBuffers(texs.map((_, k) => gl.COLOR_ATTACHMENT0 + k));
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  return { fb, texs, ok };
}
function readFloat(gl, fb, k, N) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.readBuffer(gl.COLOR_ATTACHMENT0 + k);
  const out = new Float32Array(N * N * 4);
  gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, out);
  return out;
}

// geo: from buildGeometry; vao: a vertex array with the room's attributes bound
export async function bakeLight(gl, geo, vao, { passes = 64, onProgress = () => {} } = {}) {
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('bake: float targets not supported');
  const blend = !!gl.getExtension('EXT_float_blend');
  if (!blend) throw new Error('bake: float blending not supported');
  const N = geo.atlasSize;
  const prog = createProgram(gl, BAKE_VS, BAKE_FS.replace('#define BAKE_MODE 0', '#define BAKE_MODE ' + (new URLSearchParams(location.search).get('bakeMode') || 0)), 'bake');
  const gprog = createProgram(gl, BAKE_VS, GBUF_FS, 'gbuffer');
  // primitives
  const pt = primTexture(geo.prims);
  // the primitives go in a uniform buffer (texture fetches in a long loop upset some drivers)
  const ubo = gl.createBuffer();
  const ubData = new Float32Array(640 * 4); ubData.set(pt.data.subarray(0, Math.min(pt.data.length, ubData.length)));
  if (geo.prims.length > 128) throw new Error('bake: more than 128 primitives');
  gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferData(gl.UNIFORM_BUFFER, ubData, gl.STATIC_DRAW);
  const ptex = null;
  const draw = () => {
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, geo.chartIndexCount, gl.UNSIGNED_INT, 0);
    gl.drawArrays(gl.POINTS, geo.vertexStart, geo.vertexCount);
  };
  // position and normal of every texel
  const G = floatTarget(gl, N, 2);
  gl.viewport(0, 0, N, N);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  gl.useProgram(gprog.program);
  draw();
  const pos = readFloat(gl, G.fb, 0, N), nrm = readFloat(gl, G.fb, 1, N);
  console.warn('bake: gbuffer read', gl.isContextLost(), performance.now().toFixed(0));

  for (const t of G.texs) gl.deleteTexture(t); gl.deleteFramebuffer(G.fb); G.texs = [];
  // the passes
  const A = floatTarget(gl, N, 2);
  if (!A.ok) throw new Error('bake: target incomplete');
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(prog.program);
  gl.uniformBlockBinding(prog.program, gl.getUniformBlockIndex(prog.program, 'Prims'), 0);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
  const M = MONITOR, span = M.w / M.bend;
  setUniforms(gl, prog, {
    uPrims: 0, uBounces: 3, uN: +(new URLSearchParams(location.search).get('bakeN') || geo.prims.length),
    uBulbPos: LAMP.c, uBulbI: LIGHT.bulb,
    uLedA0: LEDS[0].a, uLedB0: LEDS[0].b, uLedN0: LEDS[0].n, uLedA1: LEDS[1].a, uLedB1: LEDS[1].b, uLedN1: LEDS[1].n, uLedI: LIGHT.led,
    uMonC: M.c, uMonX: [1, 0, 0], uMonY: [0, 1, 0], uMonN: [0, 0, 1], uMonL: LIGHT.mon, uMonSize: [M.w * 0.98, M.h * 0.94],
    uSky: LIGHT.sky, uGlow: LIGHT.glow,
  });
  void span;
  const seedLoc = gl.getUniformLocation(prog.program, 'uSeed');
  if (!new URLSearchParams(location.search).has('bakeNoBlend')) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
  gl.enable(gl.SCISSOR_TEST);
  const T = 128, tiles = [];
  const rows = Math.min(N, geo.atlasUsedRows + 2);
  for (let y = 0; y < N; y += T) for (let x = 0; x < N; x += T) {
    // skip tiles with nothing in them (between the charts and the vertex strip)
    if (y >= rows && y + T <= N - geo.vertexRows) continue;
    tiles.push([x, y]);
  }
  const t0 = performance.now();
  // only tiles that hold texels (from the G-buffer)
  const live = tiles.filter(([x, y]) => { for (let yy = y; yy < y + T; yy += 4) for (let xx = x; xx < x + T; xx += 4) if (pos[(yy * N + xx) * 4 + 3] > 0) return true; return false; });
  console.warn('bake: tiles', live.length);
  for (let p = 0; p < passes; p++) {
    gl.uniform1ui(seedLoc, p + 1);
    for (let k = 0; k < live.length; k++) {
      const [x, y] = live[k];
      gl.scissor(x, y, T, T); draw();
      // keep each burst of GPU work short so the driver never thinks it has hung
      if (k % 8 === 7) { gl.finish(); if (k % 32 === 31) await nextFrame(); }
    }
    gl.finish(); await nextFrame(); onProgress((p + 1) / passes, performance.now() - t0);
    if (p === 0) console.warn('bake: first pass ms', (performance.now() - t0).toFixed(0), gl.isContextLost());
  }
  gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  console.warn('bake: passes done', gl.isContextLost(), performance.now().toFixed(0));
  const base = readFloat(gl, A.fb, 0, N), mon = readFloat(gl, A.fb, 1, N);
  { let mx = 0, nz = 0, pz = 0; for (let i = 0; i < base.length; i += 4) { if (base[i + 3] > 0) nz++; if (pos[i + 3] > 0) pz++; mx = Math.max(mx, base[i]); } console.warn('bake: read', gl.isContextLost(), gl.getError(), performance.now().toFixed(0), 'written', nz, 'gbuf', pz, 'max', mx); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  for (const t of A.texs) gl.deleteTexture(t); gl.deleteBuffer(ubo); void ptex;
  gl.deleteFramebuffer(A.fb);
  const ms = performance.now() - t0;
  const vy0 = N - geo.vertexRows;
  const out = {};
  for (const [name, buf] of [['base', base], ['mon', mon]]) {
    for (let i = 0; i < buf.length; i += 4) { const w = buf[i + 3] || 1; buf[i] /= w; buf[i + 1] /= w; buf[i + 2] /= w; }
    const den = denoise(buf, pos, nrm, N, vy0);
    dilate(den, pos, N, 6);
    out[name] = encode(den, N);
  }
  return { ...out, N, ms, passes };
}

// The same bake on the CPU in workers (src/bakeworker.js). The GPU only draws the position and
// normal of every texel, which is cheap and safe; the tracing runs in JavaScript. Used to make the
// shipped bake/*.png offline (tools: ?bake=<samples>&cpu=1) and as the fallback when they are missing.
export async function bakeLightCPU(gl, geo, vao, { samples = 64, bounces = 3, onProgress = () => {} } = {}) {
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('bake: float targets not supported');
  const N = geo.atlasSize, t0 = performance.now();
  const gprog = createProgram(gl, BAKE_VS, GBUF_FS, 'gbuffer');
  const G = floatTarget(gl, N, 2);
  gl.viewport(0, 0, N, N); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  gl.useProgram(gprog.program); gl.bindVertexArray(vao);
  gl.drawElements(gl.TRIANGLES, geo.chartIndexCount, gl.UNSIGNED_INT, 0);
  gl.drawArrays(gl.POINTS, geo.vertexStart, geo.vertexCount);
  const pos = readFloat(gl, G.fb, 0, N), nrm = readFloat(gl, G.fb, 1, N);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  for (const t of G.texs) gl.deleteTexture(t); gl.deleteFramebuffer(G.fb);
  // the live texels
  const idx = [];
  for (let i = 0; i < N * N; i++) if (pos[i * 4 + 3] > 0) idx.push(i);
  const M = MONITOR;
  const light = {
    bulbPos: LAMP.c, bulbI: LIGHT.bulb, ledI: LIGHT.led, sky: LIGHT.sky, glow: LIGHT.glow,
    leds: LEDS.slice(0, 2).map((l) => ({ a: l.a, b: l.b, n: l.n })),
    mon: { c: M.c, L: LIGHT.mon, size: [M.w * 0.98, M.h * 0.94] },
    shade: { c: LAMP.c, r: 0.2, hh: 0.15, Le: [LIGHT.glow, LIGHT.glow * 0.72, LIGHT.glow * 0.45] },
  };
  const pt = primTexture(geo.prims);
  const W = Math.max(1, Math.min(8, navigator.hardwareConcurrency || 4));
  // interleave texels across workers so each gets an even mix of easy and hard ones
  const parts = Array.from({ length: W }, () => []);
  idx.forEach((i, k) => parts[k % W].push(i));
  const prog = new Array(W).fill(0);
  const results = await Promise.all(parts.map((list, w) => new Promise((res, rej) => {
    const wk = new Worker(new URL('./bakeworker.js', import.meta.url));
    const tex = new Float32Array(list.length * 6);
    list.forEach((i, k) => { tex.set([pos[i * 4], pos[i * 4 + 1], pos[i * 4 + 2], nrm[i * 4], nrm[i * 4 + 1], nrm[i * 4 + 2]], k * 6); });
    wk.onmessage = (e) => {
      if (e.data.progress !== undefined) { prog[w] = e.data.progress; onProgress(prog.reduce((a, b) => a + b, 0) / W, performance.now() - t0); return; }
      wk.terminate(); res(e.data);
    };
    wk.onerror = (e) => { wk.terminate(); rej(new Error('bake worker: ' + e.message)); };
    wk.postMessage({ prims: pt.data, n: geo.prims.length, light, texels: tex, samples, bounces, seed: w + 1 }, [tex.buffer]);
  })));
  const L = {}; for (const k of ['base', 'mon', 'ibase', 'imon']) L[k] = new Float32Array(N * N * 4);
  parts.forEach((list, w) => {
    const r = results[w];
    for (const key in L) { const dst = L[key], src = r[key]; list.forEach((i, k) => { dst[i * 4] = src[k * 3]; dst[i * 4 + 1] = src[k * 3 + 1]; dst[i * 4 + 2] = src[k * 3 + 2]; dst[i * 4 + 3] = 1; }); }
  });
  const vy0 = N - geo.vertexRows, out = {};
  if (typeof window !== 'undefined') window.__bakeRaw = { L, pos, nrm, N, vy0 };
  for (const name of ['base', 'mon']) {
    // direct light: a light filter so shadows stay crisp; bounced light: a wide one (it is soft anyway)
    const dir = denoise(L[name], pos, nrm, N, vy0, [1, 2, 4]);
    const ind = denoise(L['i' + name], pos, nrm, N, vy0, [1, 2, 4, 8, 16, 32]);
    for (let i = 0; i < dir.length; i++) dir[i] += ind[i];
    dilate(dir, pos, N, 6);
    out[name] = encode(dir, N);
  }
  return { ...out, N, ms: performance.now() - t0, passes: samples, texels: idx.length };
}

// edge-aware a-trous filter: 5x5 B3-spline taps at steps 1, 2, 4, 8, weighted by normal and position
function denoise(src, pos, nrm, N, vy0, steps = [1, 2, 4]) {
  const k = [1 / 16, 1 / 4, 3 / 8, 1 / 4, 1 / 16];
  let a = src, b = new Float32Array(src.length);
  for (const step of steps) {
    const sigP = 0.01 + 0.004 * step, sigFar = 0.6 + 0.08 * step;   // metres: off the plane, and along it
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = (y * N + x) * 4;
        if (pos[i + 3] === 0 || y >= vy0) { b[i] = a[i]; b[i + 1] = a[i + 1]; b[i + 2] = a[i + 2]; b[i + 3] = a[i + 3]; continue; }
        let r = 0, g = 0, bl = 0, ws = 0;
        const px = pos[i], py = pos[i + 1], pz = pos[i + 2], nx = nrm[i], ny = nrm[i + 1], nz = nrm[i + 2];
        for (let dy = -2; dy <= 2; dy++) {
          const yy = y + dy * step; if (yy < 0 || yy >= vy0) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx * step; if (xx < 0 || xx >= N) continue;
            const j = (yy * N + xx) * 4;
            if (pos[j + 3] === 0) continue;
            const dn = nx * nrm[j] + ny * nrm[j + 1] + nz * nrm[j + 2];
            if (dn < 0.8) continue;
            // distance off this texel's plane, not straight-line distance: on a flat wall every
            // texel lies on the plane (weight 1, however coarse the chart); across an edge or onto
            // another object the distance is large. (Straight-line distance against a fixed sigma
            // left coarse charts like the side walls almost unfiltered: speckle.)
            const ddx = pos[j] - px, ddy = pos[j + 1] - py, ddz = pos[j + 2] - pz;
            const dp = ddx * nx + ddy * ny + ddz * nz, far = ddx * ddx + ddy * ddy + ddz * ddz;
            const w = k[dx + 2] * k[dy + 2] * Math.exp(-(dp * dp) / (sigP * sigP)) * Math.exp(-far / (sigFar * sigFar)) * dn * dn * dn * dn;
            r += a[j] * w; g += a[j + 1] * w; bl += a[j + 2] * w; ws += w;
          }
        }
        if (ws > 0) { b[i] = r / ws; b[i + 1] = g / ws; b[i + 2] = bl / ws; } else { b[i] = a[i]; b[i + 1] = a[i + 1]; b[i + 2] = a[i + 2]; }
        b[i + 3] = 1;
      }
    }
    [a, b] = [b, a === src ? new Float32Array(src.length) : a];
  }
  return a;
}
// fill empty texels from written neighbours, a ring at a time
function dilate(buf, pos, N, rings) {
  const filled = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) filled[i] = pos[i * 4 + 3] > 0 ? 1 : 0;
  for (let r = 0; r < rings; r++) {
    const add = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; if (filled[i]) continue;
      let s0 = 0, s1 = 0, s2 = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
        const j = yy * N + xx; if (!filled[j]) continue;
        s0 += buf[j * 4]; s1 += buf[j * 4 + 1]; s2 += buf[j * 4 + 2]; c++;
      }
      if (c) add.push(i, s0 / c, s1 / c, s2 / c);
    }
    for (let k = 0; k < add.length; k += 4) { const i = add[k]; buf[i * 4] = add[k + 1]; buf[i * 4 + 1] = add[k + 2]; buf[i * 4 + 2] = add[k + 3]; filled[i] = 1; }
  }
}
function encode(buf, N) {
  const img = new ImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, o = i;   // row 0 is v = 0 (uploaded without a flip)
    for (let c = 0; c < 3; c++) {
      const e = Math.sqrt(Math.max(0, buf[i + c]) / RANGE) * 255 + (Math.random() - 0.5);
      img.data[o + c] = Math.max(0, Math.min(255, Math.round(e)));
    }
    img.data[o + 3] = 255;
  }
  return img;
}
export function imageToDataURL(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}
