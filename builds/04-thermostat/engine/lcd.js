// engine/lcd.js
// A segment LCD: a list of fixed drawn shapes that are only on or off, each fading like a real
// twisted-nematic cell (on a little faster than off). No WebGL in here: it keeps two canvases,
//   on    – white where a segment is dark, scaled by how far on it is (redrawn when it changes),
//   ghost – every segment at full strength (drawn once): the faint pattern you see when all are off,
// which a renderer uploads as textures. Segments are drawn once each into their own small canvas
// (so a segment may cut holes in itself), then stamped each frame with drawImage.
//
//   const lcd = createLCD({ segments, units: 1000, res: 1536 });
//   lcd.set(['sun', 'ray-a']);          // which segments should be on (names or ids)
//   if (lcd.update(dt)) upload(lcd.on); // fades; true when the picture changed
//
// A segment is { name, draw(d) } where d is a drawer in art units (0..units, y down):
//   d.circle(x, y, r)  d.ring(x, y, r, w, a0, a1)  d.ellipse(x, y, rx, ry, rot)  d.poly([x, y, ...])
//   d.line([x, y, ...], w)  d.rect(x, y, w, h)  d.path(svg)  d.spath(svg, w)  d.text(s, x, y, px, align)
//   d.cut(() => { ...same calls... })   – removes what the calls inside would draw (holes, gaps)

export const RESPONSE = {
  on: 0.028,           // time constant going dark (s): about 90 ms to look fully on
  off: 0.05,           // time constant clearing (s): a little slower, as real cells are
};

const TAU = Math.PI * 2;

function makeDrawer(g, box) {
  // box: when given, calls only grow the bounding box (measure pass)
  const grow = (x0, y0, x1, y1) => { if (box) { box[0] = Math.min(box[0], x0); box[1] = Math.min(box[1], y0); box[2] = Math.max(box[2], x1); box[3] = Math.max(box[3], y1); } };
  const growPts = (p, pad) => { for (let i = 0; i < p.length; i += 2) grow(p[i] - pad, p[i + 1] - pad, p[i] + pad, p[i + 1] + pad); };
  let cutting = false;
  const d = {
    circle(x, y, r) { if (box) { if (!cutting) grow(x - r, y - r, x + r, y + r); return; } g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); },
    ring(x, y, r, w, a0 = 0, a1 = TAU) { if (box) { if (!cutting) grow(x - r - w, y - r - w, x + r + w, y + r + w); return; } g.lineWidth = w; g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke(); },
    ellipse(x, y, rx, ry, rot = 0) { if (box) { if (!cutting) { const m = Math.max(rx, ry); grow(x - m, y - m, x + m, y + m); } return; } g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill(); },
    poly(p) { if (box) { if (!cutting) growPts(p, 1); return; } g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.fill(); },
    line(p, w) { if (box) { if (!cutting) growPts(p, w); return; } g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); },
    rect(x, y, w, h) { if (box) { if (!cutting) grow(x, y, x + w, y + h); return; } g.fillRect(x, y, w, h); },
    // svg path data; for the box pass the numbers in the path are taken as points (good enough)
    path(s) { if (box) { if (!cutting) growPts(svgNums(s), 2); return; } g.fill(new Path2D(s)); },
    spath(s, w) { if (box) { if (!cutting) growPts(svgNums(s), w); return; } g.lineWidth = w; g.stroke(new Path2D(s)); },
    text(s, x, y, px, align = 'center') {
      const font = `700 ${px}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
      if (box) { if (!cutting) grow(x - px * s.length, y - px, x + px * s.length, y + px * 0.3); return; }
      g.font = font; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y);
    },
    cut(fn) {
      if (box) { cutting = true; fn(); cutting = false; return; }
      g.save(); g.globalCompositeOperation = 'destination-out'; fn(); g.restore();
    },
  };
  return d;
}
function svgNums(s) { const n = s.match(/-?\d*\.?\d+/g) || []; return n.map(Number).slice(0, n.length & ~1); }

function newCanvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c;
}
function setup(g) {
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
}

export function createLCD({ segments, units = 1000, res = 1536 }) {
  const k = res / units;
  const n = segments.length;
  const byName = new Map(segments.map((s, i) => [s.name, i]));
  if (byName.size !== n) throw new Error('lcd: two segments share a name');
  // each segment into its own small canvas
  const stamps = segments.map((s) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    s.draw(makeDrawer(null, box));
    if (!Number.isFinite(box[0])) return null;
    const x0 = Math.floor(box[0] * k) - 2, y0 = Math.floor(box[1] * k) - 2;
    const w = Math.max(1, Math.ceil(box[2] * k) + 2 - x0), h = Math.max(1, Math.ceil(box[3] * k) + 2 - y0);
    const c = newCanvas(w, h), g = c.getContext('2d');
    setup(g);
    g.setTransform(k, 0, 0, k, -x0, -y0);
    s.draw(makeDrawer(g, null));
    return { c, x: x0, y: y0, w, h };
  });
  const on = newCanvas(res, res), og = on.getContext('2d');
  const ghost = newCanvas(res, res), gg = ghost.getContext('2d');
  for (const s of stamps) if (s) gg.drawImage(s.c, s.x, s.y);
  const target = new Uint8Array(n), level = new Float32Array(n);
  let dirty = true;

  function ids(list) {
    const out = [];
    for (const v of list) {
      const i = typeof v === 'number' ? v : byName.get(v);
      if (i === undefined) throw new Error('lcd: no segment called ' + v);
      out.push(i);
    }
    return out;
  }
  return {
    segments, stamps, on, ghost, target, level, res, units, count: n,
    index: (name) => byName.get(name),
    has: (name) => byName.has(name),
    // which segments should be on now (anything not listed goes off)
    set(list) { target.fill(0); for (const i of ids(list)) target[i] = 1; },
    // jump straight to the targets (for stills and ?t=)
    settle() { for (let i = 0; i < n; i++) level[i] = target[i]; dirty = true; },
    // fade toward the targets; returns true when the 'on' canvas was redrawn
    update(dt) {
      let moved = dirty;
      const aOn = 1 - Math.exp(-dt / RESPONSE.on), aOff = 1 - Math.exp(-dt / RESPONSE.off);
      for (let i = 0; i < n; i++) {
        const t = target[i], l = level[i];
        if (l === t) continue;
        let v = l + (t - l) * (t > l ? aOn : aOff);
        if (Math.abs(t - v) < 0.004) v = t;
        level[i] = v; moved = true;
      }
      if (!moved) return false;
      og.globalAlpha = 1; og.clearRect(0, 0, res, res);
      for (let i = 0; i < n; i++) {
        const l = level[i], s = stamps[i];
        if (l <= 0.002 || !s) continue;
        og.globalAlpha = l;
        og.drawImage(s.c, s.x, s.y);
      }
      og.globalAlpha = 1;
      dirty = false;
      return true;
    },
  };
}

// Overlap check for art work: real LCD segments are one layer of electrodes, so no two may
// overlap. Returns [{ a, b, px }] for pairs that share more than minPx pixels at the given res.
export function findOverlaps(lcd, minPx = 6) {
  const { stamps, res } = lcd;
  const owner = new Int16Array(res * res).fill(-1);
  const pairs = new Map();
  stamps.forEach((s, i) => {
    if (!s) return;
    const data = s.c.getContext('2d').getImageData(0, 0, s.w, s.h).data;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      if (data[(y * s.w + x) * 4 + 3] < 100) continue;
      const X = s.x + x, Y = s.y + y;
      if (X < 0 || Y < 0 || X >= res || Y >= res) continue;
      const o = owner[Y * res + X];
      if (o >= 0 && o !== i) { const key = o * 4096 + i; pairs.set(key, (pairs.get(key) || 0) + 1); }
      owner[Y * res + X] = i;
    }
  });
  const out = [];
  for (const [key, px] of pairs) if (px >= minPx) out.push({ a: lcd.segments[Math.floor(key / 4096)].name, b: lcd.segments[key % 4096].name, px });
  return out.sort((p, q) => q.px - p.px);
}
