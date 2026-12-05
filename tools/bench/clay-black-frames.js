(async () => {
  while (!window.__r || !__r() ) await new Promise((r) => setTimeout(r, 200));
  const r = __r(), gl = r.gl, orig = r.present;
  const log = []; let frames = 0, black = 0; const t0 = performance.now();
  const px = new Uint8Array(4);
  r.present = function (w, h) {
    orig.call(this, w, h);
    frames++;
    let dark = 0;
    for (const [fx, fy] of [[0.3, 0.4], [0.5, 0.5], [0.7, 0.6], [0.5, 0.3], [0.2, 0.7]]) { gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (px[0] + px[1] + px[2] < 12) dark++; }
    if (r.shown >= 0 && !window.__first) window.__first = performance.now() - t0; if (dark >= 4 && r.shown >= 0) { black++; if (log.length < 30) log.push(((performance.now() - t0) / 1000).toFixed(2) + 's shown ' + r.shown + ' size ' + r.size.join('x') + ' ready ' + r.setReady + '/' + r.clayReady); }
  };
  await new Promise((res) => setTimeout(res, 40000));
  return JSON.stringify({ first: window.__first, frames, black, log });
})()
