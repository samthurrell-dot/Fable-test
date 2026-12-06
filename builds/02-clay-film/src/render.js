// src/render.js
// Draws the film. The set is still, so it is drawn once (several jittered passes added up) and
// kept. Each picture then only marches the clay, in slices spread over a few screen frames,
// and lays the clay's shadow on the kept set. The finished picture is held until the next.
import { createProgramsAsync, setUniforms, createTexture } from '../engine/glkit.js';
import { QUAD_VS, SET_FS, clayFS, DOF_FS, FINAL_FS, BLIT_FS } from './shaders.js';

const SHAPES = { ball: 0, coil: 1, split: 2, tea: 3, whale: 4, rocket: 5 };

// The camera: low, three-quarter, a long lens, as an animator's camera on a tripod.
export const CAMERA = { eye: [3.0, 7.2, 23.0], at: [-0.2, 1.5, 0], fov: 17 };
export const LAMP = { pos: [-14, 26, -10], at: [0, 0, 0] };

const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// The self-healing cutting mat, printed: grid, ruler figures, angle lines, old cuts, smears.
function paintMat() {
  const W = 2048, H = 1304, pxcm = W / 44;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#2a5446'; g.fillRect(0, 0, W, H);
  // the colour is not quite even
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * W, y = Math.random() * H, r = 20 + Math.random() * 120;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.03 + Math.random() * 0.04;
    gr.addColorStop(0, Math.random() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(120,160,130,${a * 0.6})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const X = (cm) => (cm + 22) * pxcm, Z = (cm) => (cm + 14) * pxcm;
  // grid: a fine line each centimetre, a firmer one each five
  for (let x = -21; x <= 21; x++) {
    g.strokeStyle = x % 5 === 0 ? 'rgba(206,226,170,0.62)' : 'rgba(196,218,160,0.34)';
    g.lineWidth = x % 5 === 0 ? 2.6 : 1.4;
    g.beginPath(); g.moveTo(X(x), Z(-13)); g.lineTo(X(x), Z(13)); g.stroke();
  }
  for (let z = -13; z <= 13; z++) {
    g.strokeStyle = z % 5 === 0 ? 'rgba(206,226,170,0.62)' : 'rgba(196,218,160,0.34)';
    g.lineWidth = z % 5 === 0 ? 2.6 : 1.4;
    g.beginPath(); g.moveTo(X(-21), Z(z)); g.lineTo(X(21), Z(z)); g.stroke();
  }
  // ruler figures along the near edge and the left edge
  g.fillStyle = 'rgba(214,232,180,0.8)'; g.font = `${Math.round(pxcm * 0.42)}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let x = -20; x <= 20; x++) g.fillText(String(x + 21), X(x), Z(13.5));
  for (let z = -12; z <= 12; z++) g.fillText(String(13 - z), X(-21.5), Z(z));
  // angle lines from the far right corner
  g.strokeStyle = 'rgba(206,226,170,0.42)'; g.lineWidth = 1.6;
  for (const a of [30, 45, 60]) {
    const r = a * Math.PI / 180;
    g.beginPath(); g.moveTo(X(21), Z(-13)); g.lineTo(X(21) - Math.cos(r) * pxcm * 14, Z(-13) + Math.sin(r) * pxcm * 14); g.stroke();
  }
  // old knife cuts: the mat has healed but they still show, lighter
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * W, y = Math.random() * H, a = (Math.random() < 0.6 ? Math.round(Math.random() * 4) * Math.PI / 2 : Math.random() * 6.28);
    const l = 30 + Math.random() * 300;
    g.strokeStyle = `rgba(150,190,160,${0.12 + Math.random() * 0.18})`; g.lineWidth = 0.8 + Math.random();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  // smears of clay and specks of dust
  const smear = ['rgba(170,70,30,', 'rgba(210,180,130,', 'rgba(30,90,90,'];
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * W, y = Math.random() * H;
    g.fillStyle = smear[i % 3] + (0.08 + Math.random() * 0.14) + ')';
    g.save(); g.translate(x, y); g.rotate(Math.random() * 6.28); g.scale(1, 0.3 + Math.random() * 0.4);
    g.beginPath(); g.arc(0, 0, 3 + Math.random() * 14, 0, 6.28); g.fill(); g.restore();
  }
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.7 ? '230,230,220' : '20,20,20'},${0.15 + Math.random() * 0.35})`;
    g.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5);
  }
  return c;
}

export async function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL 2 is not available');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('float render targets are not available');
  gl.getExtension('OES_texture_float_linear');

  const tc = performance.now();
  window.__compileMs = {};
  // Each kind of clay has its own program (the compiler builds only that shape's code). All six
  // are handed to the compiler at once, with the desk's, so the graphics driver can build them
  // side by side (one after another took over half a minute on a laptop chip, and the film stood
  // still at every new shape while it waited). Each is ready on its own; a picture whose clay is
  // not ready yet waits, and the last picture stays on screen.
  // (Measured on a first visit, with nothing saved by the driver: all at once, the film plays from
  // about 28 s; the desk and the ball first, then the rest, gave a still picture at 19 s but a
  // playing film only at 41 s, because the driver builds and draws in one queue. A second visit
  // plays from about 11 s: the driver keeps what it built.)
  const clayProgs = [];
  let clayFailed = null;
  const clayBuilds = [0, 1, 2, 3, 4, 5].map((i) => createProgramsAsync(gl, { c: [QUAD_VS, clayFS(i)] }).then((r) => {
    // one tiny draw with it straight away: some drivers finish the work at the first draw, which
    // otherwise lands in the middle of the film as a jolt
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1);
    gl.useProgram(r.c.program); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
    clayProgs[i] = r.c;
    window.__compileMs['clay' + i] = performance.now() - tc;
  }));
  Promise.all(clayBuilds).catch((e) => { console.error(e); clayFailed = e; });
  const progs = await createProgramsAsync(gl, {
    set: [QUAD_VS, SET_FS], dof: [QUAD_VS, DOF_FS], final: [QUAD_VS, FINAL_FS], blit: [QUAD_VS, BLIT_FS],
  });
  window.__compileMs.base = performance.now() - tc;
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const matTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, matTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paintMat());
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);

  const fbo = (texs) => {
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return f;
  };

  let W = 0, H = 0, T = null, hold = null, stale = false;
  function resize(w, h) {
    if (w === W && h === H) return false;
    W = w; H = h;
    // keep the last finished picture on screen while the set is laid out again at the new size
    // (it used to go black for a moment every time the resolution followed the machine)
    // (two changes of size in a row: the picture on screen is still the old one, keep it)
    if (T && !stale && shown >= 0) { if (hold) gl.deleteTexture(hold); hold = T.present; }
    if (T) for (const k in T) if (T[k] instanceof WebGLTexture && T[k] !== hold) gl.deleteTexture(T[k]);
    stale = true; job = null;   // a picture half drawn at the old size is dropped
    T = {};
    T.setDirect = createTexture(gl, W, H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST);
    T.setRoom = createTexture(gl, W, H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST);
    T.pic = createTexture(gl, W, H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
    T.blur = createTexture(gl, W >> 1, H >> 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
    T.present = createTexture(gl, W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    T.fSet = fbo([T.setDirect, T.setRoom]); T.fPic = fbo([T.pic]); T.fBlur = fbo([T.blur]); T.fPresent = fbo([T.present]);
    setPasses = 0; setSlice = 0;
    return true;
  }

  // camera basis
  const fwd = norm(sub(CAMERA.at, CAMERA.eye));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const base = () => ({
    uEye: CAMERA.eye, uFwd: fwd, uRight: right, uUp: up, uTan: Math.tan(CAMERA.fov * Math.PI / 360), uAspect: W / H,
    uRes: [W, H], uLamp: LAMP.pos, uLampDir: norm(sub(LAMP.at, LAMP.pos)),
  });
  const draw = (prog, u, target, w, h) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h);
    gl.useProgram(prog.program); setUniforms(gl, prog, u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const bindTex = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };

  // ---- the set, added up over several jittered passes
  const SET_PASSES = 8, SET_SLICES = 8;
  let setPasses = 0, setSlice = 0;
  const JIT = [[0.25, -0.25], [-0.25, 0.25], [0.375, 0.125], [-0.125, -0.375], [-0.375, 0.375], [0.125, 0.375], [-0.375, -0.125], [0.375, -0.375]];
  function setStep() {
    if (setPasses >= SET_PASSES) return true;
    if (setPasses === 0 && setSlice === 0) { gl.bindFramebuffer(gl.FRAMEBUFFER, T.fSet); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    // a slice of rows at a time, so no single draw keeps the graphics chip busy for long
    const y0 = Math.floor(H * setSlice / SET_SLICES), y1 = Math.floor(H * (setSlice + 1) / SET_SLICES);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, W, y1 - y0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    bindTex(0, matTex);
    draw(progs.set, { ...base(), uJitter: JIT[setPasses], uMatTex: 0, uSeed: 3, uPic: 0 }, T.fSet, W, H);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    if (++setSlice >= SET_SLICES) { setSlice = 0; setPasses++; }
    return setPasses >= SET_PASSES;
  }

  // ---- one picture: the clay pass in slices, then the lens and the finish
  let job = null;
  function startPicture(pose, n, pass = 0) {
    job = { pose, n, pass, slice: 0, slices: 8, u: clayUniforms(pose, n) };
  }
  // A held picture (paused) sharpens itself: the clay is drawn again a few times with the ray
  // moved within the pixel, and each pass is averaged in (one ray per pixel steps the edges).
  const REFINE = 6;
  let refined = 0;
  function refine() {
    if (job || shown < 0 || !lastPose || refined >= REFINE) return false;
    startPicture(lastPose, shown, ++refined);
    return true;
  }
  let lastPose = null;
  function clayUniforms(p, n) {
    const P = new Float32Array(24);
    const set = (i, a, b, c, d) => { P[i * 4] = a; P[i * 4 + 1] = b; P[i * 4 + 2] = c; P[i * 4 + 3] = d; };
    let bound;
    switch (p.shape) {
      case 'ball':
        set(0, ...p.c, p.yaw); set(1, ...p.r, p.roll);
        bound = [...p.c, Math.max(...p.r) + 0.3]; break;
      case 'coil': {
        set(0, p.x0, p.z0, p.yaw, p.smoosh); set(1, p.w, p.s, p.wind, p.length); set(2, p.lift, p.stalks, p.wiggle, p.roll);
        const l = p.lump || { c: [0, 0, 0], r: [1, 1, 1] };
        set(3, ...l.c, p.rIn); set(4, ...l.r, 0);
        bound = [p.x0 + p.length * 0.5, 1.6, p.z0, p.length * 0.5 + p.w + 2.2]; break;
      }
      case 'split': {
        set(0, ...p.a, p.k); set(1, ...p.ra, 0); set(2, ...p.b, 0); set(3, ...p.rb, 0);
        const mid = p.a.map((v, i) => (v + p.b[i]) / 2), half = Math.hypot(...sub(p.a, p.b)) / 2;
        bound = [...mid, half + Math.max(...p.ra, ...p.rb) + 0.6]; break;
      }
      case 'tea': {
        set(0, p.a[0], p.a[1], p.yaw, p.grow); set(1, p.b[0], p.b[1], p.cupGrow, p.tilt); set(2, p.bodyR, p.cupR, p.pour, 0); set(3, ...p.tip, 0);
        const mid = [(p.a[0] + p.b[0]) / 2, 1.2, (p.a[1] + p.b[1]) / 2];
        bound = [...mid, Math.abs(p.a[0] - p.b[0]) / 2 + 2.9]; break;
      }
      case 'whale':
        set(0, ...p.c, p.yaw); set(1, p.pitch, p.grow, p.flap, p.length); set(2, p.R, p.lumpR, 0, 0);
        bound = [...p.c, p.length * 0.62 * p.grow + p.lumpR + 0.6]; break;
      case 'rocket': {
        set(0, ...p.c, p.yaw); set(1, p.pitch, p.grow, p.squash, p.puff); set(2, p.launch[0], p.launch[1], p.lumpR, 0);
        const rc = [p.c[0], p.c[1] + 1.5, p.c[2]];
        if (p.puff > 0.01) {
          const lc = [p.launch[0], 0.6, p.launch[1]];
          const mid = rc.map((v, i) => (v + lc[i]) / 2), half = Math.hypot(...sub(rc, lc)) / 2;
          bound = [...mid, half + 2.6];
        } else bound = [...rc, 2.3];
        break;
      }
    }
    return { uP: P, uShape: SHAPES[p.shape], uBound: bound, uSeed: p.seed, uPic: n };
  }
  function clayStep() {
    if (!job || job.slice >= job.slices) return false;
    const prog = clayProgs[job.u.uShape];
    if (!prog) return false;
    const y0 = Math.floor(H * job.slice / job.slices), y1 = Math.floor(H * (job.slice + 1) / job.slices);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y0, W, y1 - y0);
    bindTex(0, T.setDirect); bindTex(1, T.setRoom);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fPic); gl.viewport(0, 0, W, H);
    gl.useProgram(prog.program);
    if (job.pass > 0) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1 / (job.pass + 1)); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); }
    setUniforms(gl, prog, { ...base(), uJitter: job.pass > 0 ? JIT[job.pass % JIT.length] : [0, 0], uSetDirect: 0, uSetRoom: 1, uSetN: SET_PASSES, uBound: job.u.uBound, uSeed: job.u.uSeed, uPic: job.u.uPic });
    gl.uniform4fv(prog.uniforms.uP.loc, job.u.uP);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    job.slice++;
    if (job.slice >= job.slices) { finishPicture(); return true; }
    return false;
  }
  function finishPicture() {
    const p = job.pose;
    // focus on the clay; the lens is wide open, as for a macro shot
    const fc = job.u.uBound;
    const focus = Math.hypot(fc[0] - CAMERA.eye[0], Math.min(fc[1], 2.0) - CAMERA.eye[1], fc[2] - CAMERA.eye[2]);
    bindTex(0, T.pic);
    draw(progs.dof, { uSrc: 0, uTexel: [2 / W, 2 / H], uFocus: focus, uAperture: 1.0 }, T.fBlur, W >> 1, H >> 1);
    bindTex(0, T.pic); bindTex(1, T.blur);
    draw(progs.final, { uSharp: 0, uBlur: 1, uExposure: 1.15 * p.flicker, uPic: job.n }, T.fPresent, W, H);
    if (job.pass === 0) refined = 0;
    if (hold) { gl.deleteTexture(hold); hold = null; }
    stale = false;
    lastPose = p; shown = job.n; job = null;
  }
  let shown = -1;

  function present(cw, ch) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);   // (the set's slices leave these on between steps)
    bindTex(0, hold || T.present);
    gl.useProgram(progs.blit.program); setUniforms(gl, progs.blit, { uSrc: 0, uSharpen: Math.min(0.25, Math.max(0, (cw / W - 1) * 0.2)) });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    gl, resize, setStep, startPicture, clayStep, present, refine,
    get busy() { return !!job; }, get shown() { return shown; }, get stale() { return stale; }, get setReady() { return setPasses >= SET_PASSES; }, get setProgress() { return (setPasses * SET_SLICES + setSlice) / (SET_PASSES * SET_SLICES); },
    get size() { return [W, H]; },
    ready: (shape) => !!clayProgs[SHAPES[shape]], get refined() { return refined; }, get jobReady() { return !job || !!clayProgs[job.u.uShape]; }, get clayReady() { return clayProgs.filter(Boolean).length; }, get failed() { return clayFailed; },
    // wait for the graphics chip (read one pixel of the screen: a float target cannot be read as bytes)
    finish: () => { const px = new Uint8Array(4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); },
  };
}
