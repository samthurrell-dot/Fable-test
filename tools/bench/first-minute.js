// Any build: watch the page the way a newcomer meets it, from a cold load, with no test handles.
// For window.__fmSecs seconds (default 60) it samples the biggest canvas every 100 ms (shrunk to
// 48x27) and logs:
//   - black: samples where nearly the whole picture is dark (after the first real picture)
//   - still: spans where the picture did not change at all for over 0.5 s (a film should never
//     have one; an interactive piece at rest may, so read them against what should be moving)
//   - gaps: animation frames more than 100 ms apart (the page itself froze)
//   - status: every change of text in loading notes and live regions (what the viewer is told)
//   - errors: uncaught errors and failed promises
// The canvas must keep its picture (preserveDrawingBuffer: true in WebGL), or it reads as blank:
// the result says so. Run it straight after load, with no other steps first:
//   python tools/cdp.py URL --step "eval:$(cat tools/bench/first-minute.js)"
// Add --mobile --size 390x844 for a phone. Set window.__fmSecs first with another eval step if needed.
(async () => {
  const secs = window.__fmSecs || 60, t0 = performance.now(), at = () => +((performance.now() - t0) / 1000).toFixed(1);
  const out = { secs, firstPicture: null, black: [], still: [], gaps: [], status: [], errors: [], unreadable: false };
  addEventListener('error', (e) => out.errors.push(`${at()}s ${e.message}`));
  addEventListener('unhandledrejection', (e) => out.errors.push(`${at()}s ${e.reason}`));
  // frame gaps
  let lastF = performance.now(), running = true;
  const frame = (t) => { if (t - lastF > 100) out.gaps.push(`${at()}s ${Math.round(t - lastF)}ms`); lastF = t; if (running) requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  // what the viewer is told: loading notes, live regions, role=status
  const watched = () => [...document.querySelectorAll('[role=status], [aria-live], #loading, #load, .loading')];
  const said = new Map();
  const readStatus = () => { for (const el of watched()) { const txt = el.hidden || getComputedStyle(el).display === 'none' ? '' : el.textContent.trim(); if (said.get(el) !== txt) { said.set(el, txt); out.status.push(`${at()}s ${el.id || el.className || el.tagName}: "${txt.slice(0, 80)}"`); } } };
  // the picture
  const small = document.createElement('canvas'); small.width = 48; small.height = 27;
  const g = small.getContext('2d', { willReadFrequently: true });
  const biggest = () => [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  let lastSig = null, stillFrom = null, blackRun = null, samples = 0, blank = 0;
  while (performance.now() - t0 < secs * 1000) {
    await new Promise((r) => setTimeout(r, 100));
    readStatus();
    const c = biggest(); if (!c || !c.width) continue;
    let px;
    try { g.clearRect(0, 0, 48, 27); g.drawImage(c, 0, 0, 48, 27); px = g.getImageData(0, 0, 48, 27).data; } catch (e) { out.unreadable = String(e); break; }
    samples++;
    let dark = 0, alpha = 0, sig = 0;
    for (let i = 0; i < px.length; i += 4) {
      const l = px[i] + px[i + 1] + px[i + 2];
      if (l < 36) dark++;
      alpha += px[i + 3];
      sig = (sig * 31 + (px[i] >> 2) * 7 + (px[i + 1] >> 2) * 3 + (px[i + 2] >> 2)) | 0;
    }
    const n = px.length / 4;
    if (alpha === 0) { blank++; continue; }
    const isBlack = dark > n * 0.92;
    if (!isBlack && out.firstPicture == null) out.firstPicture = at();
    if (out.firstPicture != null) {
      if (isBlack) { if (blackRun == null) blackRun = at(); }
      else if (blackRun != null) { out.black.push(`${blackRun}s for ${(at() - blackRun).toFixed(1)}s`); blackRun = null; }
      if (sig === lastSig) { if (stillFrom == null) stillFrom = at() - 0.1; }
      else { if (stillFrom != null && at() - stillFrom > 0.5) out.still.push(`${stillFrom.toFixed(1)}s for ${(at() - stillFrom).toFixed(1)}s`); stillFrom = null; }
    }
    lastSig = sig;
  }
  if (stillFrom != null && at() - stillFrom > 0.5) out.still.push(`${stillFrom.toFixed(1)}s for ${(at() - stillFrom).toFixed(1)}s (to the end)`);
  if (blackRun != null) out.black.push(`${blackRun}s to the end`);
  running = false;
  if (samples && blank === samples) out.unreadable = 'the canvas reads as blank: it does not keep its picture (preserveDrawingBuffer)';
  out.samples = samples;
  for (const k of ['gaps', 'still']) if (out[k].length > 25) out[k] = [...out[k].slice(0, 25), `…and ${out[k].length - 25} more`];
  return JSON.stringify(out, null, 1);
})()
