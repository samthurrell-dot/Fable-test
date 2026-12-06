// Build 02: every director's number at both ends of its range, at the moment that shows it best,
// on one sheet (a broken shape or a gap in the clay shows up here). Returns a PNG data URL.
(async () => {
  const r = __r(), D = __director, keep = { ...D };
  __testHold(true);   // the live loop must not start pictures of its own meanwhile
  const cases = [['palm', 0, 0.97], ['palm', 0.4, 0.97], ['turns', 0.5, 3.3], ['turns', 1.6, 3.3], ['creep', 0, 4.35], ['creep', 2.5, 4.35],
    ['tip', 0.25, 7.2], ['tip', 0.62, 7.2], ['dive', 0.4, 10.15], ['dive', 1.5, 10.15], ['throw', 2.4, 11.85], ['throw', 7.5, 11.85]];
  while (!r.setReady) { r.setStep(); r.finish(); await new Promise((q) => setTimeout(q, 30)); }
  const [W, H] = r.size, src = r.gl.canvas, cols = 4, cw = W / 2 | 0, ch = H / 2 | 0;
  const sheet = document.createElement('canvas'); sheet.width = cw * cols; sheet.height = ch * Math.ceil(cases.length / cols);
  const g = sheet.getContext('2d');
  for (let i = 0; i < cases.length; i++) {
    const [k, v, t] = cases[i];
    Object.assign(D, keep); D[k] = v;
    const n = Math.floor(t * 12);
    r.startPicture(__pose(n), n);
    while (r.busy) { r.clayStep(); r.finish(); await new Promise((q) => setTimeout(q, 30)); }
    r.present(src.width, src.height);
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    g.drawImage(src, x, y, cw, ch);
    g.fillStyle = '#fff'; g.font = '15px sans-serif'; g.fillText(`${k} ${v}`, x + 8, y + 20);
  }
  Object.assign(D, keep);
  __testHold(false);
  return sheet.toDataURL('image/jpeg', 0.85);
})()
