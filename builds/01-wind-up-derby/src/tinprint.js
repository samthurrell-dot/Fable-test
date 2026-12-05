// src/tinprint.js
// Lithographed tinplate, painted in code. The rules of the medium, as used here:
//  - The sheet is tinplate (bright, a little grey). A white coat is printed first where colours go.
//  - Each colour is its own plate, laid flat and solid. Plates sit slightly off register: every
//    plate has one fixed offset for the whole sheet (as on a real press), so colour slips past
//    the dark key line by a fraction of a millimetre, always the same way.
//  - Tints are halftone dots of a plate, not blends.
//  - A clear varnish over everything. Some areas are a transparent lacquer straight on the tin
//    (gold, copper): those read as coloured metal.
//  - Embossed lines are pressed into the metal, so they line up with the key plate, not the colours.
//  - Wear takes the print off to bare tin at edges, rims, tabs and where parts rub.
// Output: two canvases. colour (RGB); data (R emboss height, G bare tin, B lacquer on tin).

export const SHEET = 1024;

// Per-plate offsets in pixels (the press is a little out on two plates).
const REG = { white: [0, 0], red: [2.2, -1.3], yellow: [-1.6, 1.1], blue: [1.0, 2.0], green: [-1.2, -1.8], key: [0, 0] };

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function createSheet(seed = 1) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = SHEET; return c; };
  const colour = mk(), emboss = mk(), wear = mk(), lacq = mk();
  const cx = colour.getContext('2d'), ex = emboss.getContext('2d'), wx = wear.getContext('2d'), lx = lacq.getContext('2d');
  // bare tinplate everywhere to start
  cx.fillStyle = '#b9bcbd'; cx.fillRect(0, 0, SHEET, SHEET);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, SHEET, SHEET);
  wx.fillStyle = '#000'; wx.fillRect(0, 0, SHEET, SHEET);
  lx.fillStyle = '#000'; lx.fillRect(0, 0, SHEET, SHEET);
  const rand = rng(seed);

  const sheet = {
    colour, rand,
    // Run fn(ctx) on every layer with the transform of a part: part units (0..w, 0..h) to the rect.
    // fn receives a painter p for that part.
    part(rect, w, h, fn) {
      const px = rect[0] * SHEET, py = rect[1] * SHEET, pw = (rect[2] - rect[0]) * SHEET, ph = (rect[3] - rect[1]) * SHEET;
      const sx = pw / w, sy = ph / h;
      const at = (ctx, plate) => {
        ctx.save();
        ctx.beginPath(); ctx.rect(px, py, pw, ph); ctx.clip();
        const o = REG[plate] || [0, 0];
        ctx.translate(px + o[0], py + o[1]);
        ctx.scale(sx, sy);
      };
      const done = (ctx) => ctx.restore();
      const p = {
        w, h, rand, unit: 1 / sx,
        // a colour plate: fill style and a drawing function that builds paths and fills
        plate(name, style, draw) { at(cx, name); cx.fillStyle = style; cx.strokeStyle = style; draw(cx); done(cx); },
        // white coat (no offset) under the colours of this part
        coat(draw, style = '#f3eee2') { at(cx, 'white'); cx.fillStyle = style; draw(cx); done(cx); },
        // dark key line, aligned with the emboss
        key(style, draw) { at(cx, 'key'); cx.fillStyle = style; cx.strokeStyle = style; draw(cx); done(cx); },
        // halftone tint of a plate inside a path made by clipDraw
        dots(name, style, clipDraw, pitch, radius) {
          at(cx, name);
          clipDraw(cx); cx.clip();
          cx.fillStyle = style;
          const step = pitch * this.unit * 7;
          for (let y = -step; y < h + step; y += step) for (let x = -step; x < w + step; x += step) {
            const ox = (Math.round(y / step) % 2) * step / 2;
            cx.beginPath(); cx.arc(x + ox, y, step * radius, 0, Math.PI * 2); cx.fill();
          }
          done(cx);
        },
        emboss(draw, width = 1) { at(ex, 'key'); ex.strokeStyle = '#fff'; ex.fillStyle = '#fff'; ex.lineWidth = width; draw(ex); done(ex); },
        lacquer(style, draw) { at(cx, 'key'); cx.fillStyle = style; draw(cx); done(cx); at(lx, 'key'); lx.fillStyle = '#fff'; draw(lx); done(lx); },
        wear(draw) { at(wx, 'key'); wx.fillStyle = '#fff'; wx.strokeStyle = '#fff'; draw(wx); done(wx); },
        // bare-tin scuffs along the edges of the part (fraction e of the size) and a few scratches
        scuffEdges(e = 0.04, count = 60, sides = 'tblr') {
          at(wx, 'key');
          wx.fillStyle = '#fff'; wx.strokeStyle = '#fff';
          for (let i = 0; i < count; i++) {
            const side = sides[Math.floor(rand() * sides.length)];
            const t = rand(), len = (0.01 + rand() * 0.05) * (side === 't' || side === 'b' ? w : h), dep = rand() * e * (side === 't' || side === 'b' ? h : w);
            wx.globalAlpha = 0.5 + rand() * 0.5;
            if (side === 't') wx.fillRect(t * w, 0, len, dep);
            if (side === 'b') wx.fillRect(t * w, h - dep, len, dep);
            if (side === 'l') wx.fillRect(0, t * h, dep, len);
            if (side === 'r') wx.fillRect(w - dep, t * h, dep, len);
          }
          wx.globalAlpha = 1;
          done(wx);
        },
        scratches(count = 12, len = 0.15) {
          at(wx, 'key');
          wx.strokeStyle = '#fff';
          for (let i = 0; i < count; i++) {
            const x = rand() * w, y = rand() * h, a = rand() * Math.PI * 2, l = (0.3 + rand()) * len * Math.min(w, h);
            wx.globalAlpha = 0.35 + rand() * 0.5;
            wx.lineWidth = (0.5 + rand() * 1.2) * this.unit;
            wx.beginPath(); wx.moveTo(x, y);
            wx.quadraticCurveTo(x + Math.cos(a + 0.3) * l * 0.5, y + Math.sin(a + 0.3) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
            wx.stroke();
          }
          wx.globalAlpha = 1;
          done(wx);
        },
      };
      fn(p);
    },
    // Combine into the two images the renderer reads. Emboss is softened so it reads as pressed metal.
    finish() {
      const blurred = document.createElement('canvas'); blurred.width = blurred.height = SHEET;
      const bx = blurred.getContext('2d');
      bx.filter = 'blur(2.2px)'; bx.drawImage(emboss, 0, 0); bx.filter = 'none';
      bx.globalAlpha = 0.5; bx.drawImage(emboss, 0, 0); bx.globalAlpha = 1;
      const e = bx.getImageData(0, 0, SHEET, SHEET).data;
      const w = wx.getImageData(0, 0, SHEET, SHEET).data;
      const l = lx.getImageData(0, 0, SHEET, SHEET).data;
      const data = document.createElement('canvas'); data.width = data.height = SHEET;
      const dx = data.getContext('2d'), img = dx.createImageData(SHEET, SHEET);
      for (let i = 0; i < img.data.length; i += 4) { img.data[i] = e[i]; img.data[i + 1] = w[i]; img.data[i + 2] = l[i]; img.data[i + 3] = 255; }
      dx.putImageData(img, 0, 0);
      // where tin is bare, the colour sheet shows the metal
      cx.save();
      cx.globalCompositeOperation = 'source-over';
      const wc = document.createElement('canvas'); wc.width = wc.height = SHEET;
      const wcx = wc.getContext('2d');
      wcx.drawImage(wear, 0, 0);
      wcx.globalCompositeOperation = 'source-in';
      wcx.fillStyle = '#c4c7c8'; wcx.fillRect(0, 0, SHEET, SHEET);
      // wear canvas is white-on-black: turn black to transparent first
      const wd = wcx.getImageData(0, 0, SHEET, SHEET);
      for (let i = 0; i < wd.data.length; i += 4) { const a = w[i]; wd.data[i] = 196; wd.data[i + 1] = 199; wd.data[i + 2] = 200; wd.data[i + 3] = a; }
      wcx.putImageData(wd, 0, 0);
      cx.drawImage(wc, 0, 0);
      cx.restore();
      return { colour, data };
    },
  };
  return sheet;
}

// Handy path makers in part units.
export const path = {
  ellipse(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); },
  rect(ctx, x, y, w, h) { ctx.beginPath(); ctx.rect(x, y, w, h); },
  star(ctx, x, y, r, n = 5, inner = 0.45) {
    ctx.beginPath();
    for (let i = 0; i <= n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, rr = i % 2 ? r * inner : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath();
  },
};

// Text set in a bold slab face, as tin printers used. Size in part units.
export function letter(ctx, text, x, y, size, opts = {}) {
  ctx.save();
  ctx.translate(x, y);
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.scale(opts.sx || 1, 1);
  ctx.font = `${opts.weight || 800} ${size}px ${opts.face || '"Rockwell", "Roboto Slab", "Georgia", serif'}`;
  ctx.textAlign = opts.align || 'center';
  ctx.textBaseline = 'middle';
  if (opts.stroke) { ctx.lineWidth = opts.stroke; ctx.lineJoin = 'round'; ctx.strokeText(text, 0, 0); }
  else ctx.fillText(text, 0, 0);
  ctx.restore();
}
