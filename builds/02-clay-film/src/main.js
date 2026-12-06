// src/main.js
// Plays the film: picks the picture for the time, has the renderer draw it in slices, holds it,
// shows the script with the part that makes this moment marked, and plays the clay's sounds.
import { createRenderer } from './render.js';
import { pose, picture, cues, FPS, LENGTH, PICTURES, SHOTS, DIRECTOR } from './film.js';

// the director's numbers: how far each may go, and the moment of the film that shows it best
const DIRECT = {
  palm: { min: 0, max: 0.4, step: 0.01, at: 0.97 },
  turns: { min: 0.5, max: 1.4, step: 0.01, at: 3.3 },
  creep: { min: 0, max: 2.5, step: 0.05, at: 4.35 },
  tip: { min: 0.25, max: 0.58, step: 0.01, at: 7.2 },
  dive: { min: 0.4, max: 1.5, step: 0.01, at: 10.15 },
  throw: { min: 2.4, max: 7.5, step: 0.1, at: 11.85 },
};
for (const k in DIRECT) DIRECT[k].start = DIRECTOR[k];
let redraw = false;   // a number changed: draw the picture on screen again
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);
// (the first visit builds every clay from scratch, which a laptop's graphics chip takes a while
// over, and the page may not move meanwhile; later visits are quicker)
const MIXING = 'Mixing the clay… the first visit can take half a minute on a laptop';
const Q = new URLSearchParams(location.search);
const FIX_T = Q.has('t') ? parseFloat(Q.get('t')) : null;
const FIX_SCALE = Q.has('scale') ? parseFloat(Q.get('scale')) : null;
const SHOW_STATS = Q.get('stats') === '1';
if (Q.get('code') === '0') document.body.classList.add('nocode');

const canvas = $('film');
let renderer = null;
const sound = createSound();

let filmT = FIX_T ?? 0, paused = FIX_T != null, lastNow = performance.now();
// (a touch screen alone does not make a phone: this PC has one; a phone is touch and small)
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
let scale = FIX_SCALE || (PHONE ? 0.4 : 0.5);
let lastShown = -1, frameMs = 16, testHold = false;
let shownTotal = 0, picStart = -1, picMs = 0, picCount = 0, lastAdapt = 0, adapts = 0;
// The film's clock waits at the first picture until every clay is built and the resolution has
// settled. Played straight away, it stood still at each new shape while that clay was built, and
// again each time the resolution changed (the desk is laid out afresh), then jumped on.
let started = FIX_T != null, settled = false;
let fSum = 0, fN = 0;   // frame times since the last try, counting only frames that draw clay (not the desk)
const MAX_SCALE = PHONE ? 0.6 : 1;

function showError(e) {
  console.error(e);
  $('error').hidden = false;
  $('error').textContent = 'This film needs a browser with WebGL 2 and float render targets. ' + (e.message || e);
}

// ---------------------------------------------------------------- size: letterbox 16:9 into the film box
function layout() {
  const box = $('stage').getBoundingClientRect();
  let w = box.width, h = w * 9 / 16;
  if (h > box.height) { h = box.height; w = h * 16 / 9; }
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  canvas.style.left = `${(box.width - w) / 2}px`; canvas.style.top = `${(box.height - h) / 2}px`;
  $('scrub').style.left = canvas.style.left; $('scrub').style.width = `${w}px`;
  $('scrub').style.top = `${(box.height - h) / 2 + h - 26}px`;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  let iw = Math.round(cw * scale), ih = Math.round(ch * scale);
  if (iw > 1920) { ih = Math.round(ih * 1920 / iw); iw = 1920; }
  if (renderer && renderer.resize(Math.max(320, iw) & ~1, Math.max(180, ih) & ~1)) { lastShown = -1; picStart = -1; picMs = 0; picCount = 0; fSum = 0; fN = 0; }
}
addEventListener('resize', layout);

// ---------------------------------------------------------------- the script beside the film
let codeLines = [], shotLines = {};
async function loadScript() {
  const src = await (await fetch('src/film.js')).text();
  codeLines = src.split(/\r?\n/);   // (the file may have Windows line ends)
  const pre = $('code');
  pre.innerHTML = '';
  // the director's numbers are pinned to the top of the panel, so they stay in reach while the
  // script below follows the film (before, they scrolled away as soon as it played)
  let current = null, director = false, pin = null;
  codeLines.forEach((line, i) => {
    if (/── the director's numbers/.test(line)) { pin = document.createElement('div'); pin.id = 'pinned'; pre.appendChild(pin); }
    const m = line.match(/\/\/ ── shot: (.+)$/);
    if (m) { current = m[1].trim(); shotLines[current] = []; }
    if (current && /^\];/.test(line)) current = null;
    if (/^export const DIRECTOR/.test(line)) director = true;
    else if (director && /^\};/.test(line)) director = false;
    const div = document.createElement('div');
    div.className = 'ln';
    const d = director && line.match(/^(\s+)(\w+): (-?[\d.]+),(.*)$/);
    if (d && DIRECT[d[2]]) {
      // a live number: drag it sideways (or use the arrow keys) and the film follows
      div.innerHTML = `${d[1]}${d[2]}: <span class="n live" data-key="${d[2]}" tabindex="0" role="slider" aria-label="${d[2]}" aria-valuemin="${DIRECT[d[2]].min}" aria-valuemax="${DIRECT[d[2]].max}" aria-valuenow="${d[3]}">${d[3]}</span>,${colour(d[4])}`;
      div.classList.add('direct');
    } else div.innerHTML = colour(line) || '&nbsp;';
    if (current) { div.dataset.shot = current; shotLines[current].push(div); }
    (pin || pre).appendChild(div);
    if (pin && !director && /^\};/.test(line)) pin = null;
  });
}
function colour(line) {
  const esc = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ci = esc.indexOf('//');
  const code = ci >= 0 ? esc.slice(0, ci) : esc, com = ci >= 0 ? esc.slice(ci) : '';
  const c = code
    .replace(/('[^']*')/g, '<span class="s">$1</span>')
    .replace(/\b(const|let|return|function|export|import|from|if|for|of|new)\b/g, '<span class="k">$1</span>')
    .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="n">$1</span>');
  return c + (com ? `<span class="c">${com}</span>` : '');
}
let markedShot = null;
function markShot(name, n) {
  $('now').textContent = `${name} · picture ${n + 1} of ${PICTURES}`;
  if (name === markedShot) return;
  const lines = shotLines[name];
  if (!lines || !lines.length) return;        // the script has not loaded yet: try again next picture
  if (markedShot && shotLines[markedShot]) shotLines[markedShot].forEach((d) => d.classList.remove('on'));
  markedShot = name;
  lines.forEach((d) => d.classList.add('on'));
  // (the director's numbers are pinned above, so the one under your finger stays put)
  if (!document.body.classList.contains('nocode')) {
    const pane = $('codewrap');
    const pinH = $('pinned') ? $('pinned').offsetHeight : 0;
    const top = pane.scrollTop + lines[0].getBoundingClientRect().top - pane.getBoundingClientRect().top - pinH - (pane.clientHeight - pinH) * 0.12;
    pane.scrollTo({ top, behavior: 'smooth' });
  }
}

// ---------------------------------------------------------------- the director's numbers
function setNumber(key, value, el) {
  const d = DIRECT[key];
  const v = Math.max(d.min, Math.min(d.max, Math.round(value / d.step) * d.step));
  const dec = String(d.step).split('.')[1]?.length || 0;
  DIRECTOR[key] = +v.toFixed(dec);
  el.textContent = v.toFixed(Math.max(dec, String(d.start).split('.')[1]?.length || 0));
  el.setAttribute('aria-valuenow', el.textContent);
  el.classList.toggle('changed', Math.abs(DIRECTOR[key] - d.start) > 1e-9);
  redraw = true;
}
function showMoment(key) {
  // jump to the moment that shows this number, and hold it there
  paused = true; $('stage').classList.add('paused');
  filmT = DIRECT[key].at;
  redraw = true;
}
let dragNum = null;
$('code').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.live'); if (!el) return;
  e.preventDefault(); el.setPointerCapture(e.pointerId);
  const key = el.dataset.key;
  dragNum = { el, key, x: e.clientX, v: DIRECTOR[key] };
  el.classList.add('dragging'); showMoment(key);
});
$('code').addEventListener('pointermove', (e) => {
  if (!dragNum) return;
  const d = DIRECT[dragNum.key];
  setNumber(dragNum.key, dragNum.v + (e.clientX - dragNum.x) * (d.max - d.min) / 220, dragNum.el);
});
const endNum = () => { if (dragNum) { dragNum.el.classList.remove('dragging'); dragNum = null; } };
$('code').addEventListener('pointerup', endNum); $('code').addEventListener('pointercancel', endNum);
$('code').addEventListener('dblclick', (e) => { const el = e.target.closest('.live'); if (el) { setNumber(el.dataset.key, DIRECT[el.dataset.key].start, el); showMoment(el.dataset.key); } });
$('code').addEventListener('keydown', (e) => {
  const el = e.target.closest('.live'); if (!el) return;
  const k = el.dataset.key, sgn = e.code === 'ArrowUp' || e.code === 'ArrowRight' ? 1 : e.code === 'ArrowDown' || e.code === 'ArrowLeft' ? -1 : 0;
  if (!sgn) return;
  e.preventDefault(); e.stopPropagation();
  setNumber(k, DIRECTOR[k] + sgn * DIRECT[k].step * (e.shiftKey ? 10 : 1), el);
  showMoment(k);
});
$('resetnums').addEventListener('click', () => { for (const el of document.querySelectorAll('.live')) setNumber(el.dataset.key, DIRECT[el.dataset.key].start, el); });

// ---------------------------------------------------------------- input: Space pauses, C hides the code, the bar scrubs
function togglePause() { paused = !paused; $('stage').classList.toggle('paused', paused); if (!paused) markedShot = null; }
function step(by) { paused = true; $('stage').classList.add('paused'); filmT = ((picture(filmT) + by + PICTURES) % PICTURES) / FPS + 0.001; }
$('prevpic').addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
$('nextpic').addEventListener('click', (e) => { e.stopPropagation(); step(1); });
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('.live')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePause(); }
  else if (e.code === 'KeyC') { document.body.classList.toggle('nocode'); setTimeout(layout, 0); }
  else if (e.code === 'ArrowRight') step(1);
  else if (e.code === 'ArrowLeft') step(-1);
});
for (const id of ['codebtn', 'showcode']) $(id).addEventListener('click', (e) => { e.stopPropagation(); document.body.classList.toggle('nocode'); setTimeout(layout, 0); });
canvas.addEventListener('click', togglePause);
let scrubbing = false, wasPaused = false;
const track = $('track');
function scrubTo(e) {
  const r = track.getBoundingClientRect();
  filmT = Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width)) * LENGTH;
}
track.addEventListener('pointerdown', (e) => { scrubbing = true; wasPaused = paused; paused = true; track.setPointerCapture(e.pointerId); scrubTo(e); $('stage').classList.add('scrubbing'); });
track.addEventListener('pointermove', (e) => { if (scrubbing) scrubTo(e); });
const endScrub = () => { if (!scrubbing) return; scrubbing = false; paused = wasPaused; $('stage').classList.remove('scrubbing'); };
track.addEventListener('pointerup', endScrub); track.addEventListener('pointercancel', endScrub);
// on touch screens the bar shows for a while after a touch
$('stage').addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { $('stage').classList.add('touched'); clearTimeout(window.__tt); window.__tt = setTimeout(() => $('stage').classList.remove('touched'), 3000); } });
$('sound').addEventListener('click', (e) => {
  e.stopPropagation();
  if (sound.on) { sound.stop(); $('sound').textContent = 'Enable sound'; $('sound').setAttribute('aria-pressed', 'false'); }
  else { sound.start(); $('sound').textContent = 'Sound on'; $('sound').setAttribute('aria-pressed', 'true'); }
});

// ---------------------------------------------------------------- the loop
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.max(0, Math.min(0.1, (now - lastNow) / 1000));
  lastNow = now;
  frameMs = frameMs * 0.9 + dt * 1000 * 0.1;
  if (!paused && started) filmT = (filmT + dt) % LENGTH;
  if (!renderer || testHold) return;
  if (!started && renderer.clayReady >= 6 && renderer.setReady && settled) { started = true; $('loading').classList.remove('mixing'); }

  // the still set, drawn a few times at the start and added up
  if (!renderer.setReady) {
    renderer.setStep(); renderer.setStep();
    if (renderer.shown < 0) $('loading').textContent = `Setting out the desk… ${Math.round(renderer.setProgress * 100)}%`;
    if (renderer.setReady) document.body.classList.add('ready');
    // laying out again after a change of size: keep the last picture up (no black flash)
    if (renderer.shown >= 0) renderer.present(canvas.width, canvas.height);
    return;
  }
  // resolution follows the machine: a picture should take no more than a twelfth of a second
  if (renderer.busy && picStart < 0) picStart = now;
  // (only once every clay program is built: building them slows the page for a while)
  // Before the film starts it is tried every second on the opening picture, and may go up or
  // down. Once it plays it only ever comes down (if the machine cannot keep up), so a playing film
  // is not stopped to be made sharper.
  if (renderer.clayReady >= 6) { fSum += dt * 1000; fN++; }
  if (FIX_SCALE || (!started && settled) || renderer.clayReady < 6) { lastAdapt = now; }
  else if (now - lastAdapt > (started ? 2500 : 900) && picCount >= (started ? 6 : 4) && fN > 10) {
    const avg = picMs / picCount, frameMs = fSum / fN;
    // too slow: pictures late, or the page itself stutters. Room to spare: pictures on time and frames smooth
    const slow = avg > 95 || frameMs > 34, spare = avg < 70 && frameMs < 19;
    const next = slow ? scale * 0.82 : (spare && !started ? scale * 1.25 : scale);
    const clamped = Math.max(0.25, Math.min(MAX_SCALE, next));
    if (Math.abs(clamped - scale) > 0.01 && adapts < 8) { scale = clamped; adapts++; layout(); }
    else if (!started && renderer.clayReady >= 6) settled = true;
    lastAdapt = now; picMs = 0; picCount = 0; fSum = 0; fN = 0;
  }
  if (!started && !settled && adapts >= 8) settled = true;
  // a change of size just now: lay the set out again first (a picture drawn before it is ready
  // has no desk behind the clay and comes out black)
  if (!renderer.setReady) { renderer.present(canvas.width, canvas.height); return; }
  const want = picture(filmT);
  // a picture still waiting for its clay's program gives way to the one wanted now
  if ((!renderer.busy || !renderer.jobReady) && (renderer.shown !== want || redraw || (renderer.stale && !renderer.busy))) { renderer.startPicture(pose(want), want); redraw = false; }
  // waiting to start: draw the opening picture again and again, which times the machine
  if (!started && !paused && !renderer.busy && renderer.shown === want) redraw = true;
  if (renderer.shown < 0) {
    if (renderer.failed) { showError(renderer.failed); return; }
    $('loading').hidden = false; $('loading').textContent = MIXING;
  } else if (!started) {
    $('loading').hidden = false; $('loading').classList.add('mixing');
    $('loading').textContent = renderer.clayReady < 6 ? `Mixing the clay · ${renderer.clayReady} of 6` : 'Focusing…';
  } else if (!$('loading').hidden && renderer.jobReady) $('loading').hidden = true;
  // a picture is eight slices; draw enough each frame to keep up with 12 pictures a second
  const per = frameMs > 30 ? 4 : 3;
  // held still (paused, or a frozen ?t): use the spare time to sharpen the picture
  if (paused && !renderer.busy && renderer.shown === want) renderer.refine();
  for (let i = 0; i < per && renderer.busy; i++) renderer.clayStep();
  const shown = renderer.shown;
  if (!renderer.busy && picStart >= 0) { picMs += now - picStart; picCount++; picStart = -1; }
  if (shown !== lastShown && shown >= 0) {
    const p = pose(shown);
    markShot(p.shot, shown);
    if (!paused && sound.on) {
      // every cue between the last picture and this one (on twos some are passed over)
      let k = lastShown < 0 ? shown : (lastShown + 1) % PICTURES, guard = 0;
      while (guard++ < 12) { for (const c of cues(k)) sound.cue(c); if (k === shown) break; k = (k + 1) % PICTURES; }
    }
    lastShown = shown; shownTotal++;
    $('playhead').style.width = `${((shown + 1) / PICTURES) * 100}%`;
  }
  renderer.present(canvas.width, canvas.height);
  if (SHOW_STATS) { $('stats').hidden = false; $('stats').textContent = `${frameMs.toFixed(1)} ms · ${renderer.size.join('×')} · scale ${scale.toFixed(2)} · picture ${shown}`; }
}

// test handle: draw picture n now, all slices, however slow the page is
window.__still = (t) => {
  const n = picture(t);
  if (!renderer.ready(pose(n).shape)) return 'clay not compiled yet';
  renderer.startPicture(pose(n), n);
  while (renderer.busy) renderer.clayStep();
  renderer.present(canvas.width, canvas.height); renderer.finish();
  filmT = t; paused = true; $('stage').classList.add('paused');
  markShot(pose(n).shot, n);
  return pose(n);
};
window.__pose = pose;
window.__director = DIRECTOR;
window.__testHold = (v = true) => { testHold = v; };   // test handle: stop the live loop drawing
// test handle: lay out the whole set now (a hidden page gets no animation frames)
window.__set = () => { while (!renderer.setReady) { renderer.setStep(); renderer.finish(); } document.body.classList.add('ready'); return renderer.size; };
window.__r = () => renderer;
// test handle: let the film play live for a while, then report how it kept up
window.__live = async (secs = 20) => {
  while (!renderer || !renderer.setReady || renderer.clayReady < 6) await new Promise((r) => setTimeout(r, 200));
  const log = []; const t0 = performance.now(), c0 = shownTotal, p0 = [picMs, picCount];
  while (performance.now() - t0 < secs * 1000) {
    await new Promise((r) => setTimeout(r, 100));
    if (log.length < 40 && Math.round((performance.now() - t0) / 1000) > log.length / 2) log.push(`${frameMs.toFixed(0)}ms s${scale.toFixed(2)}`);
  }
  return JSON.stringify({ size: renderer.size, scale, frameMs, picturesPerSec: (shownTotal - c0) / secs, clay: renderer.clayReady, log: log.join(' ') });
};
// test handle: how long one slice of the set and of the clay take at this size (ms, longest)
window.__slices = async (times = [3, 6.2, 9.6, 11.6]) => {
  while (!renderer || renderer.clayReady < 6) await new Promise((r) => setTimeout(r, 200));
  testHold = true;
  const [w0, h0] = renderer.size; renderer.resize(w0 + 2, h0); // lay the set out again, timed
  const res = { size: renderer.size, set: 0, clay: {} };
  while (!renderer.setReady) { const t0 = performance.now(); renderer.setStep(); renderer.finish(); res.set = Math.max(res.set, performance.now() - t0); await breathe(); }
  for (const t of times) {
    const n = picture(t); let worst = 0, all = 0;
    renderer.startPicture(pose(n), n);
    while (renderer.busy) { const t0 = performance.now(); renderer.clayStep(); renderer.finish(); const d = performance.now() - t0; worst = Math.max(worst, d); all += d; await breathe(); }
    res.clay[pose(n).shot] = [Math.round(worst), Math.round(all)];
  }
  res.set = Math.round(res.set);
  return JSON.stringify(res);
};
// test handle: wait for every program, lay out the set, then make a sheet of stills (cols
// across; crop = [x, y, w, h] in canvas pixels: use scale=1 so the canvas is the picture). It gives the browser a
// moment between draws so the graphics chip is never kept busy for long.
const breathe = () => new Promise((r) => setTimeout(r, 30));
window.__sheet = async (times, cols = 3, crop = null) => {
  while (!renderer || renderer.clayReady < 6) await new Promise((r) => setTimeout(r, 200));
  testHold = true;
  while (!renderer.setReady) { renderer.setStep(); renderer.finish(); await breathe(); }
  document.body.classList.add('ready');
  const [W, H] = renderer.size, src = renderer.gl.canvas;
  const cw = crop ? crop[2] : (cols > 1 ? W / 2 | 0 : W), ch = crop ? crop[3] : (cols > 1 ? H / 2 | 0 : H);
  const sheet = document.createElement('canvas'); sheet.width = cw * cols; sheet.height = ch * Math.ceil(times.length / cols);
  const g = sheet.getContext('2d');
  for (let i = 0; i < times.length; i++) {
    const t = times[i], n = picture(t);
    renderer.startPicture(pose(n), n);
    while (renderer.busy) { renderer.clayStep(); renderer.finish(); await breathe(); }
    renderer.present(src.width, src.height);
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    if (crop) g.drawImage(src, crop[0], crop[1], crop[2], crop[3], x, y, cw, ch); else g.drawImage(src, x, y, cw, ch);
    g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(`${t}s ${pose(n).shot}`, x + 6, y + 16);
  }
  paused = true;
  return sheet.toDataURL('image/png');
};
window.__bench = (n = 4) => {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) { const k = (i * 37) % PICTURES; if (!renderer.ready(pose(k).shape)) continue; renderer.startPicture(pose(k), k); while (renderer.busy) renderer.clayStep(); renderer.finish(); }
  return (performance.now() - t0) / n;
};

layout();
loadScript().then(() => { if (FIX_T != null) $('stage').classList.add('paused'); if (lastShown >= 0) markShot(pose(lastShown).shot, lastShown); });
$('loading').textContent = MIXING;
createRenderer(canvas).then((r) => { renderer = r; layout(); requestAnimationFrame(loop); }).catch(showError);
