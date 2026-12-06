// src/main.js
// @scene main
// The breach: a ten-second film made by code and drawn live, looping. Sky, whale, sea, spray and
// far gulls each have a pass; a film grade and glare finish it. Beside the film, the code that
// makes it scrolls past, following the shot.
//   ?t=<seconds>     freeze the shot at that moment
//   ?view=<name>     film (default), wide (a fixed view of the breach), under (low, at the waterline)
//   ?code=0          hide the code panel
//   ?scale=<f>       internal resolution
import { createProgramsAsync, setUniforms, createBuffer, createTexture } from '../engine/glkit.js';
import { perspective, lookAt, multiply, invert } from '../engine/mat4.js';
import { createPost } from '../engine/post.js';
import { SHOT, EVENTS, whaleAt, whaleBasis, piercing, IMPACT, T_EXIT, T_IMPACT, cameraAt, SUN, L } from './timeline.js';
import { buildWhale, FIN_HINGE, bodyPoint } from './whale.js';
import { planSpray } from './spray.js';
import { SKY_VS, SKY_FS, WHALE_VS, WHALE_FS, SEA_VS, SEA_FS, SPRAY_VS, SPRAY_FS, BIRD_VS, BIRD_FS, GRADE } from './shaders.js';
import { createCodePanel } from './codepanel.js';
import { createSound } from './sound.js';

const q = new URLSearchParams(location.search);
const FIXED_T = q.has('t') ? parseFloat(q.get('t')) : null;
const VIEW = q.get('view') || 'film';
const PHONE = Math.min(screen.width, screen.height) < 600 && matchMedia('(pointer: coarse)').matches;
const MARKS = { script: Math.round(performance.now()) };

const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
const hint = document.getElementById('hint');
if (!gl) { hint.textContent = 'This page needs WebGL2.'; throw new Error('no webgl2'); }
gl.getExtension('EXT_color_buffer_float');
const post = createPost(gl, { mixShader: GRADE });

// ---- geometry
const W = buildWhale();
const whaleVao = gl.createVertexArray();
gl.bindVertexArray(whaleVao);
const attr = (loc, data, size) => { createBuffer(gl, gl.ARRAY_BUFFER, data); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); };
attr(0, W.pos, 3); attr(1, W.nrm, 3); attr(2, W.kind, 1);
createBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, W.idx);

// the sea: rings round the camera, each a little wider apart than the last
const RINGS = PHONE ? 220 : 300, SEGS = PHONE ? 256 : 384;
const ring = new Float32Array((RINGS + 1) * (SEGS + 1) * 2);
for (let i = 0, k = 0; i <= RINGS; i++) {
  const r = 0.5 * (Math.pow(4001 / 0.5 + 1, i / RINGS) - 1);
  for (let j = 0; j <= SEGS; j++) { ring[k++] = r; ring[k++] = (j / SEGS) * Math.PI * 2; }
}
const seaIdx = new Uint32Array(RINGS * SEGS * 6);
for (let i = 0, k = 0; i < RINGS; i++) for (let j = 0; j < SEGS; j++) {
  const a = i * (SEGS + 1) + j, b = a + 1, c = a + SEGS + 1, d = c + 1;
  seaIdx.set([a, c, b, b, c, d], k); k += 6;
}
const seaVao = gl.createVertexArray();
gl.bindVertexArray(seaVao);
attr(0, ring, 2);
createBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, seaIdx);

// spray: planned once
const SP = planSpray(PHONE ? 0.45 : 1);
const sprayVao = gl.createVertexArray();
gl.bindVertexArray(sprayVao);
attr(0, SP.birth, 4); attr(1, SP.vel, 4); attr(2, SP.misc, 4);

// gulls: a body and two wings each, far off, crossing the frame
const birdShape = new Float32Array([0.6, 0, 0, -0.5, 0.05, 0, -0.4, -0.05, 0, 0.15, 0, 0, -0.2, 0, 0, -0.05, 0.02, 0.85, 0.15, 0, 0, -0.2, 0, 0, -0.05, 0.02, -0.85]);
const birdInst = new Float32Array([-118, 21, -140, 0.1, -128, 24, -150, 0.37, -112, 19, -162, 0.62, -136, 26, -135, 0.85, -150, 23, -170, 0.21]);
const birdVao = gl.createVertexArray();
gl.bindVertexArray(birdVao);
attr(0, birdShape, 3);
createBuffer(gl, gl.ARRAY_BUFFER, birdInst); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
gl.bindVertexArray(null);

// ---- targets: the scene in HDR with a depth texture, and a copy of the depth for the sea to read
let tgt = null;
function makeTargets(w, h) {
  if (tgt) { gl.deleteTexture(tgt.col); gl.deleteTexture(tgt.dep); gl.deleteTexture(tgt.dep2); gl.deleteFramebuffer(tgt.fb); gl.deleteFramebuffer(tgt.fb2); }
  const col = createTexture(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
  const dep = createTexture(gl, w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
  const dep2 = createTexture(gl, w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0);
  const fb2 = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb2);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep2, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  tgt = { col, dep, dep2, fb, fb2, w, h };
  post.resize(w, h);
}

// ---- programs (built in the background so the page stays alive)
let P = null;
const NEAR = 0.3, FAR = 6000;

// ---- the page around the film: the code panel and the controls
const panelEl = document.getElementById('code');
let panel = null, showCode = q.get('code') !== '0';
document.body.classList.toggle('nocode', !showCode);
createCodePanel(panelEl, './').then((p) => { panel = p; });
const sound = createSound();
const soundBtn = document.getElementById('sound');
soundBtn.addEventListener('click', () => { const on = sound.toggle(); soundBtn.textContent = on ? 'Sound on' : 'Enable sound'; soundBtn.setAttribute('aria-pressed', on); });
const bar = document.getElementById('bar'), head = bar.querySelector('i');
let paused = FIXED_T !== null, shotT = FIXED_T ?? 0, scrub = null;
function setT(clientX) { const r = bar.getBoundingClientRect(); shotT = Math.min(SHOT - 1e-3, Math.max(0, (clientX - r.left) / r.width * SHOT)); }
bar.addEventListener('pointerdown', (e) => { scrub = e.pointerId; bar.setPointerCapture(e.pointerId); setT(e.clientX); });
bar.addEventListener('pointermove', (e) => { if (scrub === e.pointerId) setT(e.clientX); });
bar.addEventListener('pointerup', () => { scrub = null; });
bar.addEventListener('pointercancel', () => { scrub = null; });
addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); paused = !paused; }
  else if (e.code === 'KeyC') { showCode = !showCode; document.body.classList.toggle('nocode', !showCode); }
  else if (e.code === 'ArrowRight') shotT = Math.min(SHOT - 1e-3, shotT + 0.5);
  else if (e.code === 'ArrowLeft') shotT = Math.max(0, shotT - 0.5);
});
canvas.addEventListener('click', () => { paused = !paused; });
// the pointer leans the camera a touch, as a hand on the camera would
let lean = [0, 0], leanT = [0, 0];
addEventListener('pointermove', (e) => { leanT = [(e.clientX / innerWidth - 0.5), (e.clientY / innerHeight - 0.5)]; });

// ---- sizes: the film is framed for the part of the window the code panel leaves free
let SCALE = q.has('scale') ? parseFloat(q.get('scale')) : PHONE ? 0.6 : 0.85;
function frameShift() {
  if (!showCode) return [0, 0];
  const r = panelEl.getBoundingClientRect();
  if (innerWidth > innerHeight * 1.1) return [-(r.width / innerWidth), 0];
  return [0, r.height / innerHeight];
}

// ---- the shot at time t
function cameraFor(t) {
  if (VIEW === 'wide') return { eye: [-4, 3.2, 70], at: [1, 3.5, 0], roll: 0, fov: 34 };
  if (VIEW === 'under') return { eye: [-14, 0.6, 30], at: [0, 3, 0], roll: 0, fov: 40 };
  return cameraAt(t);
}
const firedAt = new Set();
let lastShotT = 0, frame = 0, lastNow = performance.now(), ema = 1 / 60, goodFor = 0;

function draw(now) {
  requestAnimationFrame(draw);
  if (!P) return;
  const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
  if (!paused && scrub === null) shotT = (shotT + dt) % SHOT;
  const t = FIXED_T ?? shotT;
  // events (sound, once per pass through the shot)
  if (t < lastShotT) firedAt.clear();
  for (const ev of EVENTS) if (t >= ev.t && lastShotT < ev.t && !firedAt.has(ev.id) && !paused && scrub === null) { firedAt.add(ev.id); sound.event(ev.id); }
  lastShotT = t;

  // sizes
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const w = Math.max(64, Math.round(cw * SCALE / dpr * Math.min(dpr, 1.5))), h = Math.max(64, Math.round(ch * SCALE / dpr * Math.min(dpr, 1.5)));
  if (!tgt || tgt.w !== w || tgt.h !== h) makeTargets(w, h);

  // camera
  const cam = cameraFor(t);
  lean[0] += (leanT[0] - lean[0]) * (1 - Math.exp(-dt * 3)); lean[1] += (leanT[1] - lean[1]) * (1 - Math.exp(-dt * 3));
  const at = [cam.at[0] + lean[0] * 2.5, cam.at[1] - lean[1] * 1.2, cam.at[2]];
  const aspect = cw / ch;
  const proj = perspective((cam.fov * Math.PI) / 180, aspect, NEAR, FAR);
  const sh = frameShift(); proj[8] = -sh[0]; proj[9] = -sh[1];
  const up = [Math.sin(cam.roll), Math.cos(cam.roll), 0];
  const view = lookAt(cam.eye, at, up);
  const vp = multiply(proj, view), invVP = invert(vp);

  // the whale now
  const wh = whaleAt(t), B = whaleBasis(wh);
  const R = new Float32Array([...B[0], ...B[1], ...B[2]]);
  const pc = piercing(t);
  const tau = t - T_EXIT;
  const pierceOn = Math.min(1, Math.max(0, (tau + 0.2) / 0.3)) * (1 - Math.min(1, Math.max(0, (tau - 1.4) / 0.6)));
  const pr = pc ? Math.hypot(...bodyPoint(Math.min(0.99, Math.max(0.02, (pc.x + 0.55 * L) / L)), Math.PI / 2).slice(1)) : 1;
  const exitP = EXIT;
  const U = {
    uVP: vp, uInvVP: invVP, uEye: cam.eye, uSun: SUN, uTime: t, uZero: 0,
    uC: wh.c, uR: R, uBend: wh.bend, uFin: wh.fin, uHinge: FIN_HINGE, uWet: 1,
    uPierce: pc ? [pc.p[0], pc.p[2], pr, pierceOn] : [0, 0, 0, 0],
    uImpact: [IMPACT.c[0], IMPACT.c[2], t >= T_IMPACT ? t - T_IMPACT : -1, Math.atan2(IMPACT.dir[2], IMPACT.dir[0])],
    uImpactHalf: IMPACT.half, uExit: [exitP[0], exitP[2], t > T_EXIT + 1.2 ? t - T_EXIT - 1.2 : -1],
    uRes: [w, h], uNearFar: [NEAR, FAR], uWhaleDepth: 0,
    uPx: h / (2 * Math.tan((cam.fov * Math.PI) / 360)), uWind: 0.6,
  };

  const tA = performance.now();
  gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fb);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  // sky
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
  gl.useProgram(P.sky.program); setUniforms(gl, P.sky, U); gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);
  // whale
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS);
  gl.useProgram(P.whale.program); setUniforms(gl, P.whale, U); gl.bindVertexArray(whaleVao); gl.drawElements(gl.TRIANGLES, W.count, gl.UNSIGNED_INT, 0);
  // gulls
  gl.useProgram(P.bird.program); setUniforms(gl, P.bird, U); gl.bindVertexArray(birdVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 9, 5);
  // copy the depth so the sea can see the whale beneath it
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, tgt.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, tgt.fb2);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fb);
  // sea: drawn over, letting the whale show through where it is shallow
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.SRC_ALPHA);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tgt.dep2);
  gl.useProgram(P.sea.program); setUniforms(gl, P.sea, U); gl.bindVertexArray(seaVao); gl.drawElements(gl.TRIANGLES, seaIdx.length, gl.UNSIGNED_INT, 0);
  // spray and mist: lit by the low sun, no depth writes
  gl.depthMask(false); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(P.spray.program); setUniforms(gl, P.spray, U); gl.bindVertexArray(sprayVao); gl.drawArrays(gl.POINTS, 0, SP.count);
  gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  // finish: grade, glare, tone curve, grain
  post.draw([tgt.col], { uLift: 1, uExposure: 1.05, uBloomAmt: 0.07, uGrain: 0.03, uTime: t }, cw, ch);

  // adaptive resolution (not while frozen)
  if (FIXED_T === null && !q.has('scale')) {
    if (dt < 0.25) ema = ema * 0.92 + dt * 0.08;
    if (frame > 20 && ema > 1 / 40 && SCALE > 0.45) { SCALE = Math.max(0.45, SCALE * Math.min(0.92, Math.sqrt((1 / 50) / ema))); ema = 1 / 50; goodFor = 0; }
    else if (ema < 1 / 57) { goodFor += dt; if (goodFor > 2 && SCALE < (PHONE ? 0.7 : 1)) { SCALE = Math.min(PHONE ? 0.7 : 1, SCALE * 1.06); goodFor = 0; } }
  }
  frame++;
  if (frame === 2) { MARKS.firstFrame = Math.round(performance.now()); document.body.classList.add('ready'); }
  head.style.transform = `translateX(${(t / SHOT * 100).toFixed(2)}%)`;
  if (panel) panel.update(t, dt);
  sound.wash(0.5 + 0.5 * Math.sin(t * 0.9), !paused);
  window.__k.drawMs = performance.now() - tA;
}
const EXIT = (piercing(T_EXIT + 0.08) || { p: [0, 0, 0] }).p;
window.__k = { marks: MARKS, get t() { return FIXED_T ?? shotT; }, set t(v) { shotT = v; }, get paused() { return paused; }, set paused(v) { paused = v; }, get scale() { return SCALE; }, sprayCount: SP.count, whaleTris: W.count / 3 };

(async () => {
  hint.dataset.text = hint.textContent;
  hint.textContent = 'Setting up the sea…';
  try {
    MARKS.compileStart = Math.round(performance.now());
    P = await createProgramsAsync(gl, {
      sky: [SKY_VS, SKY_FS], whale: [WHALE_VS, WHALE_FS], sea: [SEA_VS, SEA_FS], spray: [SPRAY_VS, SPRAY_FS], bird: [BIRD_VS, BIRD_FS],
    });
    MARKS.compiled = Math.round(performance.now());
    hint.textContent = hint.dataset.text;
  } catch (e) {
    hint.textContent = 'This graphics chip could not build the film.';
    console.error(e);
  }
})();
requestAnimationFrame(draw);
