// Build 04: sweep the whole screen every 6 px and ask the page what a tap there would hit. Gives,
// for each tappable thing, the middle of its area (aim real clicks there) and its size in taps.
(() => { const k = __k, acc = {}; for (let sx = 3; sx < innerWidth; sx += 6) for (let sy = 3; sy < innerHeight; sy += 6) { const w = k.sceneAt(sx, sy); if (!w) continue; (acc[w] = acc[w] || []).push([sx, sy]); }
 const out = {}; for (const [z, l] of Object.entries(acc)) { const xs = l.map(p => p[0]).sort((a,b)=>a-b), ys = l.map(p => p[1]).sort((a,b)=>a-b); out[z] = [xs[xs.length>>1], ys[ys.length>>1], l.length]; } return JSON.stringify(out); })()
