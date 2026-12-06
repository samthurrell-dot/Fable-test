// Build 02: watch the film play from page load, as a viewer does. For 45 s logs the page's loading
// note, every relayout of the desk, and (once the film has started) every picture held longer than
// 0.2 s. Run with --wait "window.__r && __r()".
(async () => {
  const r = __r(); const log = []; const t0 = performance.now();
  let last = -2, lastT = t0, set = true, startedAt = null, lt = '';
  while (performance.now() - t0 < 45000) {
    await new Promise((res) => setTimeout(res, 40));
    const now = performance.now(), sh = r.shown, L = document.getElementById('loading');
    const txt = L.hidden ? '' : L.textContent;
    if (txt !== lt) { log.push(`${(now/1000).toFixed(1)}s page: "${txt}" size ${r.size}`); lt = txt; }
    if (startedAt == null && L.hidden && r.shown > 0) startedAt = now;
    if (r.setReady !== set) { set = r.setReady; log.push(`${(now/1000).toFixed(1)}s set ${set ? 'ready' : 'relayout'} ${r.size}`); }
    if (sh !== last) {
      const gap = now - lastT;
      if (gap > 200 && startedAt) log.push(`${(now/1000).toFixed(1)}s HELD ${gap|0}ms on ${last} -> ${sh} ${__pose(sh).shot}`);
      last = sh; lastT = now;
    }
  }
  return JSON.stringify({ compile: window.__compileMs, startedAt: startedAt && +(startedAt/1000).toFixed(1), log }, null, 1);
})()
