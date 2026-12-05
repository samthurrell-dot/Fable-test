// src/main.js
// Plays the film: picks the picture for the time, has the renderer draw it in slices, holds it,
// shows the script with the part that makes this moment marked, and plays the clay's sounds.
import { createRenderer } from './render.js';
import { pose, picture, cues, FPS, LENGTH, PICTURES, SHOTS } from './film.js';
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const FIX_T = Q.has('t') ? parseFloat(Q.get('t')) : null;
const FIX_SCALE = Q.has('scale') ? parseFloat(Q.get('scale')) : null;
const SHOW_STATS = Q.get('stats') === '1';
if (Q.get('code') === '0') document.body.classList.add('nocode');

const canvas = $('film');
let renderer = null;
const sound = createSound();

let filmT = FIX_T ?? 0, paused = FIX_T != null, lastNow = performance.now();
let scale = FIX_SCALE || (matchMedia('(pointer: coarse)').matches ? 0.4 : 0.5);
let lastShown = -1, frameMs = 16;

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
  if (renderer && renderer.resize(Math.max(320, iw) & ~1, Math.max(180, ih) & ~1)) { lastShown = -1; $('loading').hidden = false; }
}
addEventListener('resize', layout);

// ---------------------------------------------------------------- the script beside the film
let codeLines = [], shotLines = {};
async function loadScript() {
  const src = await (await fetch('src/film.js')).text();
  codeLines = src.split('\n');
  const pre = $('code');
  pre.innerHTML = '';
  let current = null;
  codeLines.forEach((line, i) => {
    const m = line.match(/\/\/ ── shot: (.+)$/);
    if (m) { current = m[1].trim(); shotLines[current] = []; }
    if (current && /^\];/.test(line)) current = null;
    const div = document.createElement('div');
    div.className = 'ln';
    div.innerHTML = colour(line) || '&nbsp;';
    if (current) { div.dataset.shot = current; shotLines[current].push(div); }
    pre.appendChild(div);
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
  if (markedShot && shotLines[markedShot]) shotLines[markedShot].forEach((d) => d.classList.remove('on'));
  markedShot = name;
  const lines = shotLines[name];
  if (!lines || !lines.length) return;
  lines.forEach((d) => d.classList.add('on'));
  if (!document.body.classList.contains('nocode')) {
    const pane = $('codewrap');
    const top = lines[0].offsetTop - pane.clientHeight * 0.22;
    pane.scrollTo({ top, behavior: 'smooth' });
  }
}

// ---------------------------------------------------------------- input: Space pauses, C hides the code, the bar scrubs
function togglePause() { paused = !paused; $('stage').classList.toggle('paused', paused); }
addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); togglePause(); }
  else if (e.code === 'KeyC') { document.body.classList.toggle('nocode'); setTimeout(layout, 0); }
  else if (e.code === 'ArrowRight') { paused = true; $('stage').classList.add('paused'); filmT = ((picture(filmT) + 1) % PICTURES) / FPS + 0.001; }
  else if (e.code === 'ArrowLeft') { paused = true; $('stage').classList.add('paused'); filmT = ((picture(filmT) - 1 + PICTURES) % PICTURES) / FPS + 0.001; }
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
  if (!paused) filmT = (filmT + dt) % LENGTH;
  if (!renderer) return;

  // the still set, drawn a few times at the start and added up
  if (!renderer.setReady) {
    renderer.setStep(); renderer.setStep();
    $('loading').textContent = `Setting out the desk… ${Math.round(renderer.setProgress * 100)}%`;
    if (renderer.setReady) document.body.classList.add('ready');
    return;
  }
  const want = picture(filmT);
  // a picture still waiting for its clay's program gives way to the one wanted now
  if ((!renderer.busy || !renderer.jobReady) && renderer.shown !== want) renderer.startPicture(pose(want), want);
  if (renderer.shown < 0) {
    if (renderer.failed) { showError(renderer.failed); return; }
    $('loading').hidden = false; $('loading').textContent = 'Mixing the clay…';
  } else if (!$('loading').hidden && renderer.jobReady) $('loading').hidden = true;
  // a picture takes four slices; draw as many slices this frame as keep up with 12 pictures a second
  const per = frameMs > 30 ? 4 : 2;
  for (let i = 0; i < per && renderer.busy; i++) renderer.clayStep();
  const shown = renderer.shown;
  if (shown !== lastShown && shown >= 0) {
    const p = pose(shown);
    markShot(p.shot, shown);
    if (!paused && sound.on) {
      // every cue between the last picture and this one (on twos some are passed over)
      let k = lastShown < 0 ? shown : (lastShown + 1) % PICTURES, guard = 0;
      while (guard++ < 12) { for (const c of cues(k)) sound.cue(c); if (k === shown) break; k = (k + 1) % PICTURES; }
    }
    lastShown = shown;
    $('playhead').style.width = `${((shown + 1) / PICTURES) * 100}%`;
  }
  renderer.present(canvas.width, canvas.height);
  if (SHOW_STATS) { $('stats').hidden = false; $('stats').textContent = `${frameMs.toFixed(1)} ms · ${renderer.size.join('×')} · picture ${shown}`; }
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
// test handle: lay out the whole set now (a hidden page gets no animation frames)
window.__set = () => { while (!renderer.setReady) { renderer.setStep(); renderer.finish(); } document.body.classList.add('ready'); return renderer.size; };
window.__r = () => renderer;
window.__bench = (n = 4) => {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) { const k = (i * 37) % PICTURES; if (!renderer.ready(pose(k).shape)) continue; renderer.startPicture(pose(k), k); while (renderer.busy) renderer.clayStep(); renderer.finish(); }
  return (performance.now() - t0) / n;
};

layout();
loadScript().then(() => { if (FIX_T != null) $('stage').classList.add('paused'); });
$('loading').textContent = 'Mixing the clay…';
createRenderer(canvas).then((r) => { renderer = r; layout(); requestAnimationFrame(loop); }).catch(showError);
