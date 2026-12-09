// src/os/sheets.js
// Sheets: a spreadsheet program on Studio OS, and inside it Cells XP, an XP-style desktop where
// every pixel is a cell. The room -> the computer -> Studio OS -> Sheets -> Cells XP.
// One canvas draws the whole grid: column letters, row numbers, the cells, gridlines and a
// selection box. Clicking a cell shows its address in the name box and its formula in the bar.
// Cells XP is drawn in "immediate mode" each frame: fill rectangles of cells and write text,
// back to front, then the gridlines go over everything so it still reads as a sheet.
// Fan-made and not affiliated with any software company; no real logos or wallpapers are used.

const COLS = 72, ROWS = 46, HW = 30, HH = 18, RH = 22;
const FONT = 'Tahoma, Verdana, "Segoe UI", Arial, sans-serif';
const MONO = 'ui-monospace, Consolas, Menlo, monospace';
const colName = (n) => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const ref = (c, r) => colName(c) + (r + 1);
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (x, y, s) => {
  const gx = x / s, gy = y / s, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
  const a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const mix = (a, b, t) => {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* full */ } };

// ---------------------------------------------------------------- wallpapers, made of cells
function makeWallpaper(kind) {
  const out = new Array(COLS * ROWS);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const hill = 26 + 3.5 * Math.sin(x * 0.065 + 0.4) - 2.2 * Math.sin(x * 0.14 + 1.3) + (x > 40 ? (x - 40) * 0.06 : 0);
    let c, f;
    if (kind === 'plain') { c = '#3a6ea5'; f = '=BACKGROUND("plain")'; }
    else if (kind === 'night') {
      if (y < hill) {
        c = mix('#0b1433', '#23376b', y / hill); f = `=SKY(${y + 1},"night")`;
        if (hash(x, y) > 0.975) { c = hash(y, x) > 0.5 ? '#fff6d0' : '#cfdcff'; f = '=STAR()'; }
        if (Math.hypot(x - 56, y - 7) < 2.6) { c = '#f4f0d8'; f = '=MOON()'; }
      } else { const n = smooth(x, y, 5); c = n > 0.55 ? '#1d3d22' : '#16311b'; f = `=HILL(${colName(x)})`; }
    } else {
      if (y < hill) {
        c = mix('#1f63d2', '#a9d1f7', Math.min(1, y / hill)); f = `=SKY(${y + 1})`;
        const n = smooth(x + 3, y * 2.2, 7) * 0.7 + smooth(x, y * 2, 3) * 0.3;
        const band = y < hill - 4 ? 1 : 0;
        if (band && n > 0.66) { c = n > 0.74 ? '#ffffff' : '#e3edf9'; f = '=CLOUD()'; }
      } else {
        const d = y - hill, n = smooth(x, y, 4);
        c = d < 1 ? '#7cc443' : n > 0.62 ? '#4f9e2c' : n > 0.35 ? '#5aae33' : '#448f27';
        if (d > 12) c = mix(c, '#2f6d1c', Math.min(1, (d - 12) / 10));
        f = `=HILL(${colName(x)})`;
      }
    }
    out[y * COLS + x] = [c, f];
  }
  return out;
}

// ---------------------------------------------------------------- desktop icons (4x4 cells)
const ICONS = {
  comp: { map: ['aaaa', 'abba', 'aaaa', '.cc.'], k: { a: '#d7dbe2', b: '#2f6fd0', c: '#8d939c' } },
  docs: { map: ['yy..', 'yyyy', 'yyyy', 'dddd'], k: { y: '#f3cf55', d: '#d4a22b' } },
  bin: { map: ['gggg', '.ww.', '.ww.', '.ww.'], k: { g: '#7d8794', w: '#dfe5ea' } },
  mines: { map: ['.k..', 'kkkk', 'kwkk', '.kk.'], k: { k: '#222222', w: '#ffffff' } },
  paint: { map: ['rrbb', 'rrbb', 'yygg', 'yygg'], k: { r: '#e0493a', b: '#2f6fd0', y: '#f3cf55', g: '#45a64a' } },
};
const DESK_ICONS = [
  { id: 'comp', label: 'My Computer', app: 'computer' },
  { id: 'docs', label: 'My Documents', app: 'notepad' },
  { id: 'bin', label: 'Recycle Bin', app: 'bin' },
  { id: 'mines', label: 'Minesweeper', app: 'mines' },
  { id: 'paint', label: 'Paint', app: 'paint' },
];

const NOTE = 'Welcome to Cells XP.\nEvery letter here lives in its own cell. Click a letter and look at the formula bar.\n\nType anything.';
const ABOUT_XP = [
  'Cells XP',
  'An XP-style desktop drawn in the cells of a',
  'spreadsheet, running on Studio OS, on the',
  'computer on the desk, in the studio.',
  '',
  'Fan-made. Not affiliated with any software',
  'company. Idea from a reel of XP running in',
  'a spreadsheet (justaspreadsheet).',
];
const PALETTE = ['#000000', '#7f7f7f', '#880015', '#ed1c24', '#ff7f27', '#fff200', '#22b14c', '#00a2e8', '#3f48cc', '#a349a4', '#ffffff', '#c3c3c3', '#b97a57', '#ffaec9', '#b5e61d', '#99d9ea'];

export const sheets = {
  title: 'Sheets', colour: '#1f7a4a', size: [940, 660], min: [340, 300],
  icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16M15 4v16"/></svg>',
  create(body, os) {
    body.classList.add('sheets');
    body.innerHTML = `
      <div class="sh-top"><span class="file">cells-xp.xlsm</span><span class="menu"><b>Home</b> Insert Formulas Data View</span><span class="sp"></span><button class="busy" aria-pressed="false">Look busy</button></div>
      <div class="sh-fx"><span class="name">A1</span><span class="fxl">fx</span><span class="fx"></span></div>
      <div class="sh-grid"><canvas tabindex="0" aria-label="Spreadsheet. The desktop sheet runs Cells XP: click cells to use it."></canvas><textarea class="keys" aria-label="Typing for Notepad" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea></div>
      <div class="sh-tabs"></div>`;
    const cv = body.querySelector('canvas'), g = cv.getContext('2d');
    const grid = body.querySelector('.sh-grid'), keys = body.querySelector('.keys');
    const nameEl = body.querySelector('.name'), fxEl = body.querySelector('.fx'), tabsEl = body.querySelector('.sh-tabs');
    const busyBtn = body.querySelector('.busy');
    const SHEETS = ['desktop', 'system', 'apps', 'registry', 'budget'];
    let sheet = 'desktop', beforeBusy = 'desktop';
    tabsEl.innerHTML = SHEETS.map((s) => `<button data-s="${s}">${s}</button>`).join('') + '<span class="status">Ready</span>';
    const statusEl = tabsEl.querySelector('.status');
    const setSheet = (s) => {
      sheet = s; sel = { c: 0, r: 0 };
      tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.s === s));
      busyBtn.setAttribute('aria-pressed', s === 'budget'); dirty = true;
    };
    tabsEl.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setSheet(b.dataset.s); });
    busyBtn.addEventListener('click', () => { if (sheet === 'budget') setSheet(beforeBusy); else { beforeBusy = sheet; setSheet('budget'); } });

    // ---- state
    const xp = {
      phase: 'boot', t0: performance.now(), wins: [], start: false, icon: null, iconT: 0,
      wp: load('cells-xp-wp', 'hill'), gridOn: true, balloon: null,
      note: load('cells-xp-note', NOTE), pix: load('cells-xp-pix', null) || new Array(36 * 21).fill(null), pen: '#000000',
      counts: load('cells-xp-counts', {}), last: {}, mines: null, cpu: {}, booted: performance.now(),
    };
    let wallpaper = makeWallpaper(xp.wp);
    let sel = { c: 0, r: 0 }, hover = null, dirty = true, alive = true;
    let cw = 10, ch = 10, u = 10, W = 0, H = 0, dpr = 1;
    let fm = new Array(COLS * ROWS), hits = [], table = null;
    const snd = (n) => os.sound?.play?.(n);

    // ---- drawing helpers (cells)
    function fill(x, y, w, h, c, f) {
      const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(COLS, x + w), y1 = Math.min(ROWS, y + h);
      if (x1 <= x0 || y1 <= y0) return;
      g.fillStyle = c; g.fillRect(HW + x0 * cw, HH + y0 * ch, (x1 - x0) * cw, (y1 - y0) * ch);
      if (f) for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) fm[yy * COLS + xx] = f;
    }
    function text(s, x, y, o = {}) {
      const size = Math.max(7, (o.size || 1.2) * u);
      g.font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${size}px ${o.mono ? MONO : FONT}`;
      g.textAlign = o.align || 'left'; g.textBaseline = 'middle';
      const px = HW + x * cw, py = HH + y * ch;
      if (o.max) { while (s.length > 1 && g.measureText(s).width > o.max * cw) s = s.slice(0, -2) + '…'; }
      if (o.shadow) { g.fillStyle = 'rgba(0,0,0,.65)'; g.fillText(s, px + 1, py + 1); }
      g.fillStyle = o.col || '#000'; g.fillText(s, px, py);
    }
    const hit = (x, y, w, h, o) => hits.push({ x, y, w, h, ...o });
    const inside = (p, r) => p && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

    // ---- Cells XP programs. Each has a size in cells and draw(win, inner).
    const balloon = (title, msg) => { xp.balloon = { title, msg, t: performance.now() }; dirty = true; };
    const APPS = {
      mines: { title: 'Minesweeper', w: 22, h: 24, mini: '#222222', draw: drawMines },
      notepad: { title: 'Notepad', w: 36, h: 20, mini: '#7ea6e0', draw: drawNotepad },
      paint: { title: 'Paint', w: 38, h: 26, mini: '#e0493a', draw: drawPaint },
      computer: { title: 'My Computer', w: 38, h: 17, mini: '#2f6fd0', draw: drawComputer },
      control: { title: 'Control Panel', w: 32, h: 15, mini: '#45a64a', draw: drawControl },
      bin: { title: 'Recycle Bin', w: 30, h: 9, mini: '#7d8794', draw: drawBin },
      about: { title: 'Help and Support', w: 34, h: 13, mini: '#f39a2b', draw: drawAbout },
    };
    function openApp(id) {
      xp.start = false;
      let w = xp.wins.find((v) => v.id === id);
      if (w) { w.min = false; focusWin(w); dirty = true; return; }
      const a = APPS[id], n = xp.wins.length;
      w = { id, w: a.w, h: a.h, min: false, x: Math.max(0, Math.min(COLS - a.w, 14 + n * 3)), y: Math.max(0, Math.min(ROWS - 3 - a.h, 3 + n * 2)) };
      xp.wins.push(w);
      xp.counts[id] = (xp.counts[id] || 0) + 1; xp.last[id] = new Date(); save('cells-xp-counts', xp.counts);
      xp.cpu[id] = 20 + Math.random() * 30;
      if (id === 'mines' && !xp.mines) xp.mines = mNew();
      snd('open'); dirty = true;
    }
    const focusWin = (w) => { xp.wins = xp.wins.filter((v) => v !== w).concat(w); };
    const closeWin = (w) => { xp.wins = xp.wins.filter((v) => v !== w); snd('close'); if (w.id === 'notepad') keys.blur(); dirty = true; };
    const front = () => [...xp.wins].reverse().find((w) => !w.min);

    function drawWindow(w, now) {
      const a = APPS[w.id], on = front() === w;
      const top = on ? '#3c86f3' : '#9db7ea', bar = on ? '#0b58d8' : '#7a96df', frame = on ? '#0b58d8' : '#7a96df';
      fill(w.x, w.y, w.w, 1, top, `=WINDOW("${a.title}")`);
      fill(w.x, w.y + 1, w.w, 1, bar, `=WINDOW("${a.title}")`);
      fill(w.x, w.y + 2, 1, w.h - 2, frame, '=BORDER()');
      fill(w.x + w.w - 1, w.y + 2, 1, w.h - 2, frame, '=BORDER()');
      fill(w.x, w.y + w.h - 1, w.w, 1, frame, '=BORDER()');
      fill(w.x + 1, w.y + 2, w.w - 2, w.h - 3, '#ece9d8', `=BODY("${a.title}")`);
      fill(w.x + 1, w.y + 0, 1, 1, a.mini);
      text(a.title, w.x + 2.4, w.y + 1, { bold: true, col: '#fff', size: 1.25, shadow: on, max: w.w - 8 });
      // minimise and close
      fill(w.x + w.w - 5, w.y, 2, 2, on ? '#2c6fe6' : '#8eaae6', '=MINIMISE()');
      text('_', w.x + w.w - 4, w.y + 0.8, { col: '#fff', bold: true, align: 'center', size: 1.4 });
      fill(w.x + w.w - 3, w.y, 2, 2, on ? '#e0502b' : '#d99a8a', '=CLOSE()');
      text('×', w.x + w.w - 2, w.y + 1.05, { col: '#fff', bold: true, align: 'center', size: 1.8 });
      const inner = { x: w.x + 1, y: w.y + 2, w: w.w - 2, h: w.h - 3 };
      // the whole window takes clicks first (so it comes to the front), then its parts on top
      hit(w.x, w.y, w.w, w.h, { win: w, down: () => { focusWin(w); dirty = true; } });
      hit(w.x, w.y, w.w - 5, 2, { win: w, down: (p) => {
        focusWin(w); const ox = p.x - w.x, oy = p.y - w.y;
        return { move: (q) => { w.x = Math.round(Math.max(-w.w + 6, Math.min(COLS - 4, q.x - ox))); w.y = Math.round(Math.max(0, Math.min(ROWS - 5, q.y - oy))); dirty = true; } };
      } });
      hit(w.x + w.w - 5, w.y, 2, 2, { win: w, click: () => { w.min = true; dirty = true; } });
      hit(w.x + w.w - 3, w.y, 2, 2, { win: w, click: () => closeWin(w) });
      a.draw(w, inner, now);
    }

    // ---- Minesweeper
    function mNew() { return { W: 9, H: 9, N: 10, c: Array.from({ length: 81 }, () => ({ m: 0, o: 0, f: 0, a: 0 })), started: 0, over: 0, won: 0, flag: 0, t0: 0, t1: 0, boom: -1 }; }
    function mPlace(s, safe) {
      const sx = safe % 9, sy = Math.floor(safe / 9);
      let k = 0;
      while (k < s.N) { const i = Math.floor(Math.random() * 81), x = i % 9, y = Math.floor(i / 9); if (s.c[i].m || (Math.abs(x - sx) <= 1 && Math.abs(y - sy) <= 1)) continue; s.c[i].m = 1; k++; }
      for (let i = 0; i < 81; i++) { let a = 0; const x = i % 9, y = Math.floor(i / 9); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && X < 9 && Y >= 0 && Y < 9 && s.c[Y * 9 + X].m) a++; } s.c[i].a = a; }
    }
    function mOpen(s, i) {
      const c = s.c[i]; if (s.over || c.o || c.f) return;
      if (!s.started) { mPlace(s, i); s.started = 1; s.t0 = performance.now(); }
      if (c.m) { c.o = 1; s.over = 1; s.boom = i; s.t1 = performance.now(); s.c.forEach((v) => { if (v.m) v.o = 1; }); snd('close'); return; }
      const st = [i];
      while (st.length) { const j = st.pop(), v = s.c[j]; if (v.o || v.f) continue; v.o = 1; if (v.a === 0) { const x = j % 9, y = Math.floor(j / 9); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && X < 9 && Y >= 0 && Y < 9) st.push(Y * 9 + X); } } }
      if (s.c.filter((v) => v.o).length === 81 - s.N) { s.over = 1; s.won = 1; s.t1 = performance.now(); s.c.forEach((v) => { if (v.m) v.f = 1; }); snd('boot'); }
    }
    const NUMC = ['', '#0000ff', '#008000', '#ff0000', '#000080', '#800000', '#008080', '#000000', '#808080'];
    function drawMines(w, I, now) {
      const s = xp.mines;
      fill(I.x, I.y, I.w, 3, '#c6c6c6', '=PANEL()');
      const flags = s.c.filter((v) => v.f).length;
      fill(I.x + 1, I.y + 0.5 | 0, 4, 2, '#000', `=${s.N}-COUNTIF(FLAGS,TRUE)`);
      text(String(Math.max(-99, s.N - flags)).padStart(3, '0'), I.x + 3, I.y + 1, { col: '#ff2a1a', mono: true, bold: true, align: 'center', size: 1.5 });
      const secs = s.started ? Math.min(999, Math.floor(((s.over ? s.t1 : now) - s.t0) / 1000)) : 0;
      fill(I.x + I.w - 5, I.y, 4, 2, '#000', '=NOW()-START');
      text(String(secs).padStart(3, '0'), I.x + I.w - 3, I.y + 1, { col: '#ff2a1a', mono: true, bold: true, align: 'center', size: 1.5 });
      const fx = I.x + 9;
      fill(fx, I.y, 2, 2, '#f3d23a', '=NEW_GAME()');
      text(s.won ? 'B)' : s.over ? 'X(' : ':)', fx + 1, I.y + 1, { bold: true, align: 'center', size: 1.1, mono: true });
      hit(fx, I.y, 2, 2, { win: w, click: () => { xp.mines = mNew(); xp.mines.flag = s.flag; dirty = true; } });
      fill(fx + 3, I.y, 3, 2, s.flag ? '#e0493a' : '#9a9a9a', '=FLAG_MODE()');
      text('flag', fx + 4.5, I.y + 1, { col: '#fff', bold: true, align: 'center', size: 0.95 });
      hit(fx + 3, I.y, 3, 2, { win: w, click: () => { s.flag = !s.flag; dirty = true; } });
      const ox = I.x + 1, oy = I.y + 3;
      for (let i = 0; i < 81; i++) {
        const x = ox + (i % 9) * 2, y = oy + Math.floor(i / 9) * 2, c = s.c[i], R = ref(i % 9 + 1, Math.floor(i / 9) + 1);
        if (!c.o) {
          const f = c.f ? '=FLAG()' : `=HIDDEN(${R})`;
          fill(x, y, 2, 2, '#bdbdbd', f); fill(x, y, 1, 1, '#f2f2f2', f); fill(x + 1, y + 1, 1, 1, '#8a8a8a', f);
          if (c.f) text('⚑', x + 1, y + 1, { col: '#d1201a', align: 'center', size: 1.4 });
        } else if (c.m) {
          fill(x, y, 2, 2, i === s.boom ? '#ff3b30' : '#d6d6d6', '=MINE()');
          text('●', x + 1, y + 1.05, { align: 'center', size: 1.3 });
        } else {
          fill(x, y, 2, 2, '#d6d6d6', c.a ? `=COUNTIF(NEIGHBOURS(${R}),"mine")` : '=0');
          if (c.a) text(String(c.a), x + 1, y + 1.05, { col: NUMC[c.a], bold: true, align: 'center', size: 1.4 });
        }
      }
      hit(ox, oy, 18, 18, { win: w, click: (p) => {
        const i = Math.floor((p.y - oy) / 2) * 9 + Math.floor((p.x - ox) / 2);
        if (i < 0 || i > 80) return;
        const c = s.c[i];
        if ((p.button === 2 || s.flag) && !c.o && !s.over) c.f = !c.f; else mOpen(s, i);
        dirty = true;
      } });
      if (s.over) text(s.won ? 'You win' : 'Boom. Press :) to play again.', I.x + I.w / 2, I.y + I.h - 0.6, { align: 'center', size: 1, col: s.won ? '#1a6b2a' : '#a01a12', bold: true });
    }

    // ---- Notepad: one character per cell
    function wrapNote(cols) {
      const out = [];
      for (const para of xp.note.split('\n')) {
        if (!para.length) { out.push(''); continue; }
        let line = '';
        for (const word of para.split(/(\s+)/)) {
          if ((line + word).length > cols) { if (line.trim()) out.push(line); line = word.trimStart(); while (line.length > cols) { out.push(line.slice(0, cols)); line = line.slice(cols); } }
          else line += word;
        }
        out.push(line);
      }
      return out;
    }
    function drawNotepad(w, I, now) {
      fill(I.x, I.y, I.w, 1, '#ece9d8', '=MENU()');
      text('File   Edit   Format   View   Help', I.x + 0.6, I.y + 0.55, { size: 1 });
      fill(I.x, I.y + 1, I.w, I.h - 1, '#ffffff', '=""');
      const cols = I.w - 1, rows = I.h - 1;
      const lines = wrapNote(cols), first = Math.max(0, lines.length - rows);
      const sizePx = Math.max(7, Math.min(cw * 1.25, ch * 0.95));
      g.font = `${sizePx}px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#111';
      lines.slice(first).forEach((ln, r) => {
        for (let k = 0; k < ln.length; k++) {
          const cx = I.x + k, cy = I.y + 1 + r, chr = ln[k];
          if (chr !== ' ') g.fillText(chr, HW + (cx + 0.5) * cw, HH + (cy + 0.55) * ch);
          if (cx < COLS && cy < ROWS) fm[cy * COLS + cx] = chr === ' ' ? '=CHAR(32)' : chr === '"' ? '=CHAR(34)' : `="${chr}"`;
        }
      });
      const last = lines.slice(first), lr = last.length - 1, lc = (last[lr] || '').length;
      if (front() === w && Math.floor(now / 530) % 2 === 0) { g.fillStyle = '#111'; g.fillRect(HW + (I.x + lc) * cw + 1, HH + (I.y + 1 + lr) * ch + 2, Math.max(1, cw * 0.12), ch - 4); }
      hit(I.x, I.y + 1, I.w, I.h - 1, { win: w, click: () => { focusWin(w); keys.focus({ preventScroll: true }); dirty = true; } });
    }
    keys.addEventListener('input', () => { if (keys.value) { xp.note += keys.value; keys.value = ''; save('cells-xp-note', xp.note); dirty = true; } });
    keys.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace') { e.preventDefault(); xp.note = xp.note.slice(0, -1); save('cells-xp-note', xp.note); dirty = true; }
      else if (e.key === 'Enter') { e.preventDefault(); xp.note += '\n'; save('cells-xp-note', xp.note); dirty = true; }
      e.stopPropagation();
    });

    // ---- Paint: the canvas is 36 x 21 cells
    function drawPaint(w, I) {
      fill(I.x, I.y, I.w, 2, '#ece9d8', '=TOOLS()');
      PALETTE.forEach((c, k) => {
        fill(I.x + 1 + k * 2, I.y, 2, 2, c, `=PEN("${c}")`);
        if (c === xp.pen) { g.strokeStyle = '#000'; g.lineWidth = 2; g.strokeRect(HW + (I.x + 1 + k * 2) * cw + 1, HH + I.y * ch + 1, 2 * cw - 2, 2 * ch - 2); }
      });
      hit(I.x + 1, I.y, 32, 2, { win: w, click: (p) => { xp.pen = PALETTE[Math.floor((p.x - I.x - 1) / 2)] || xp.pen; dirty = true; } });
      fill(I.x + 34, I.y, 2, 2, '#ffffff', '=CLEAR()'); text('new', I.x + 35, I.y + 1, { align: 'center', size: 0.8 });
      hit(I.x + 34, I.y, 2, 2, { win: w, click: () => { xp.pix.fill(null); save('cells-xp-pix', xp.pix); dirty = true; } });
      const ox = I.x, oy = I.y + 2;
      for (let y = 0; y < 21; y++) for (let x = 0; x < 36; x++) { const c = xp.pix[y * 36 + x]; fill(ox + x, oy + y, 1, 1, c || '#ffffff', c ? `=FILL("${c}")` : '=""'); }
      let lastP = null, rub = false;
      const put = (x, y) => { if (x >= 0 && x < 36 && y >= 0 && y < 21) xp.pix[y * 36 + x] = rub ? null : xp.pen; };
      const dab = (p) => {   // join the dots so fast strokes have no gaps
        const x = Math.floor(p.x - ox), y = Math.floor(p.y - oy), a = lastP || [x, y], n = Math.max(Math.abs(x - a[0]), Math.abs(y - a[1]), 1);
        for (let k = 0; k <= n; k++) put(Math.round(a[0] + (x - a[0]) * k / n), Math.round(a[1] + (y - a[1]) * k / n));
        lastP = [x, y]; dirty = true;
      };
      hit(ox, oy, 36, 21, { win: w, down: (p) => { focusWin(w); rub = p.button === 2; lastP = null; dab(p); return { move: dab, up: () => { lastP = null; save('cells-xp-pix', xp.pix); } }; } });
    }

    // ---- My Computer: drives lead outwards, one level at a time
    function drawComputer(w, I) {
      fill(I.x, I.y, I.w, 1, '#ffffff', '=ADDRESS()');
      text('Address:  The studio › Studio OS › Sheets › Cells XP', I.x + 0.5, I.y + 0.55, { size: 0.95, max: I.w - 1 });
      const drives = [
        ['Cells XP (C:)', 'This spreadsheet. You are here.', '#9aa3ad', () => balloon('Cells XP (C:)', 'You are already inside it.')],
        ['Studio OS (D:)', 'One level up: opens its Terminal.', '#e9a54c', () => os.open('terminal')],
        ['The studio (E:)', 'Two levels up: back to the room.', '#3f6f74', () => os.leave()],
        ['The real world (F:)', 'Not ready.', '#d2644e', () => balloon('Drive F: is not ready', 'Please insert reality and try again.')],
      ];
      drives.forEach(([n, d, col, go], k) => {
        const y = I.y + 2 + k * 3, r = { x: I.x + 1, y, w: I.w - 2, h: 3 };
        if (inside(hover, r)) fill(r.x, r.y, r.w, r.h, '#c9dcf7');
        fill(I.x + 2, y, 3, 2, '#d7dbe2', `=DRIVE("${n}")`); fill(I.x + 2, y + 1, 3, 1, col, `=DRIVE("${n}")`);
        text(n, I.x + 6.5, y + 0.6, { bold: true, size: 1.05 });
        text(d, I.x + 6.5, y + 1.8, { size: 0.95, col: '#444' });
        hit(r.x, r.y, r.w, r.h, { win: w, click: go });
      });
    }
    function drawControl(w, I) {
      text('Desktop background', I.x + 1, I.y + 1, { bold: true, size: 1.1 });
      ['hill', 'night', 'plain'].forEach((k, n) => {
        const x = I.x + 1 + n * 10, y = I.y + 3, wp = n === 0 ? wpHill : n === 1 ? wpNight : null;
        for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 8; xx++) {
          const src = k === 'plain' ? ['#3a6ea5'] : wp[Math.floor(yy * ROWS / 4 + 4) * COLS + Math.floor(xx * COLS / 8)];
          fill(x + xx, y + yy, 1, 1, src[0], `=BACKGROUND("${k}")`);
        }
        if (xp.wp === k) { g.strokeStyle = '#0b58d8'; g.lineWidth = 3; g.strokeRect(HW + x * cw - 2, HH + y * ch - 2, 8 * cw + 4, 4 * ch + 4); }
        text(k[0].toUpperCase() + k.slice(1), x + 4, y + 5, { align: 'center', size: 1 });
        hit(x, y, 8, 6, { win: w, click: () => { xp.wp = k; wallpaper = makeWallpaper(k); save('cells-xp-wp', k); dirty = true; } });
      });
      const y = I.y + 10;
      fill(I.x + 1, y, 1, 1, '#ffffff', '=GRIDLINES()'); if (xp.gridOn) text('✓', I.x + 1.5, y + 0.55, { align: 'center', bold: true, size: 1 });
      text('Show gridlines', I.x + 2.6, y + 0.55, { size: 1 });
      hit(I.x + 1, y, 14, 1, { win: w, click: () => { xp.gridOn = !xp.gridOn; dirty = true; } });
    }
    const wpHill = makeWallpaper('hill'), wpNight = makeWallpaper('night');
    function drawBin(w, I) {
      text('The Recycle Bin is empty.', I.x + 1, I.y + 1.5, { bold: true, size: 1.05 });
      text('Old spreadsheets go to a better place.', I.x + 1, I.y + 3.2, { size: 0.95, col: '#444' });
    }
    function drawAbout(w, I) { ABOUT_XP.forEach((l, k) => text(l, I.x + 1, I.y + 1 + k * 1.2, { size: k ? 0.95 : 1.2, bold: !k })); }

    // ---- the desktop sheet
    function drawDesktop(now) {
      fm = new Array(COLS * ROWS); hits = [];
      if (xp.phase === 'boot') {
        const t = (now - xp.t0) / 1000;
        fill(0, 0, COLS, ROWS, '#000000', '=BOOT()');
        text('Cells', 33, 17, { col: '#fff', bold: true, size: 4.2, align: 'right' });
        text('XP', 33.5, 15.6, { col: '#f0712b', bold: true, italic: true, size: 2.4 });
        text('Professional, in a spreadsheet', 36, 20.5, { col: '#cfcfcf', size: 1.2, align: 'center' });
        fill(29, 26, 14, 1, '#1b1b1b', '=PROGRESS()');
        const p = Math.floor(t * 9) % 17 - 3;
        for (let k = 0; k < 3; k++) if (p + k >= 0 && p + k < 14) fill(29 + p + k, 26, 1, 1, k === 1 ? '#6c9cf0' : '#2c64d8', '=PROGRESS()');
        text('Fan-made. Not affiliated with any software company.', 1, ROWS - 1.5, { col: '#777', size: 0.9 });
        if (t > 3.4) { xp.phase = 'desk'; snd('boot'); balloon('Welcome to Cells XP', 'Everything here is a cell. Click one.'); }
        return;
      }
      if (xp.phase === 'off') {
        fill(0, 0, COLS, ROWS, '#000000', '=OFF()');
        text('It is now safe to turn off', 36, 20, { col: '#f0a030', bold: true, size: 2, align: 'center' });
        text('your spreadsheet.', 36, 23, { col: '#f0a030', bold: true, size: 2, align: 'center' });
        text('Click anywhere to start it again', 36, 28, { col: '#666', size: 1, align: 'center' });
        hit(0, 0, COLS, ROWS, { click: () => { xp.phase = 'boot'; xp.t0 = performance.now(); dirty = true; } });
        return;
      }
      // wallpaper
      for (let i = 0; i < COLS * ROWS; i++) { const [c, f] = wallpaper[i]; g.fillStyle = c; g.fillRect(HW + (i % COLS) * cw, HH + Math.floor(i / COLS) * ch, cw, ch); fm[i] = f; }
      hit(0, 0, COLS, ROWS, { click: () => { xp.icon = null; dirty = true; } });
      // icons
      DESK_ICONS.forEach((ic, k) => {
        const x = 2, y = 2 + k * 7, I = ICONS[ic.id], on = xp.icon === ic.id;
        I.map.forEach((row, yy) => [...row].forEach((ch2, xx) => { if (ch2 !== '.') fill(x + xx, y + yy, 1, 1, on ? mix(I.k[ch2], '#316ac5', 0.45) : I.k[ch2], `=ICON("${ic.label}")`); }));
        if (on) fill(x - 2, y + 5, 8, 1, '#316ac5');
        text(ic.label, x + 2, y + 5.55, { col: '#fff', shadow: !on, align: 'center', size: 1 });
        hit(x - 2, y, 8, 6, { click: () => {
          const t = performance.now();
          if (xp.icon === ic.id && t - xp.iconT < 1600) { xp.icon = null; openApp(ic.app); } else { xp.icon = ic.id; xp.iconT = t; }
          dirty = true;
        } });
      });
      // windows, back to front
      for (const w of xp.wins) if (!w.min) drawWindow(w, now);
      // taskbar
      const ty = ROWS - 3;
      fill(0, ty, COLS, 1, '#3f86f0', '=TASKBAR()'); fill(0, ty + 1, COLS, 1, '#245edb', '=TASKBAR()'); fill(0, ty + 2, COLS, 1, '#1d4fc3', '=TASKBAR()');
      const sOn = xp.start;
      fill(0, ty, 9, 1, sOn ? '#3d8d3d' : '#5cb85c', '=START_MENU()'); fill(0, ty + 1, 9, 2, sOn ? '#2c752c' : '#3c9a3c', '=START_MENU()');
      text('start', 4.6, ty + 1.5, { col: '#fff', bold: true, italic: true, size: 1.9, align: 'center', shadow: true });
      hit(0, ty, 9, 3, { menu: true, click: () => { xp.start = !xp.start; dirty = true; } });
      let bx = 10;
      for (const w of xp.wins) {
        const on = front() === w && !w.min, a = APPS[w.id];
        if (bx + 11 > COLS - 11) break;
        fill(bx, ty, 11, 3, on ? '#1e52b7' : '#3c81f3', `=TASK("${a.title}")`);
        fill(bx + 1, ty + 1, 1, 1, a.mini);
        text(a.title, bx + 2.5, ty + 1.5, { col: '#fff', size: 1, max: 8.2 });
        hit(bx, ty, 11, 3, { click: () => { if (on) w.min = true; else { w.min = false; focusWin(w); } dirty = true; } });
        bx += 12;
      }
      fill(COLS - 10, ty, 10, 3, '#0f8ced', '=NOW()');
      fill(COLS - 10, ty, 1, 3, '#0a6cc0', '=NOW()');
      text(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), COLS - 4.5, ty + 1.5, { col: '#fff', size: 1.1, align: 'center' });
      // balloon
      if (xp.balloon) {
        if (now - xp.balloon.t > 6000) xp.balloon = null;
        else {
          const b = xp.balloon, bw = 30, x = COLS - bw - 1, y = ty - 6;
          fill(x, y, bw, 5, '#ffffe1', '=TIP()');
          text(b.title, x + 1, y + 1.4, { bold: true, size: 1.05, max: bw - 2 });
          text(b.msg, x + 1, y + 3.2, { size: 0.95, max: bw - 2 });
          hit(x, y, bw, 5, { click: () => { xp.balloon = null; dirty = true; } });
        }
      }
      if (xp.start) drawStart();
    }
    function drawStart() {
      const W2 = 28, y0 = ROWS - 3 - 30, x0 = 0;
      hit(x0, y0, W2, 30, { menu: true });   // first, so the items drawn later sit on top of it
      fill(x0, y0, W2, 1, '#3e86f2', '=START_MENU()'); fill(x0, y0 + 1, W2, 3, '#1d63d8', '=START_MENU()');
      fill(1, y0 + 1, 2, 2, '#f39a2b', '=USER()');
      text('Sam', 4, y0 + 2, { col: '#fff', bold: true, size: 1.6, shadow: true });
      fill(x0, y0 + 4, 16, 23, '#ffffff', '=PROGRAMS()'); fill(16, y0 + 4, 12, 23, '#d3e5fa', '=PLACES()');
      const item = (x, y, w, label, mini, go, bold) => {
        const r = { x, y, w, h: 2 }, on = inside(hover, r);
        if (on) fill(x, y, w, 2, '#316ac5', `=OPEN("${label}")`); else fm[y * COLS + x] = `=OPEN("${label}")`;
        if (mini) fill(x + 1, y + 0.5 | 0, 1, 1, mini);
        text(label, x + 2.6, y + 1, { col: on ? '#fff' : '#000', bold, size: 1.05, max: w - 3 });
        hit(x, y, w, 2, { menu: true, click: go });
      };
      const L = [['Paint', '#e0493a', () => openApp('paint')], ['Minesweeper', '#222222', () => openApp('mines')], ['Notepad', '#7ea6e0', () => openApp('notepad')], ['Command Prompt', '#111111', () => { xp.start = false; os.open('terminal'); }]];
      L.forEach(([l, m, go], k) => item(0, y0 + 5 + k * 2, 16, l, m, go, k < 2));
      fill(1, y0 + 14, 14, 1, '#ffffff'); g.fillStyle = '#d5d5d5'; g.fillRect(HW + 1 * cw, HH + (y0 + 14.5) * ch, 14 * cw, 1);
      text('(Command Prompt opens one level up)', 1, y0 + 15.6, { size: 0.8, col: '#777' });
      item(0, y0 + 24, 16, 'All Programs  ▶', '#45a64a', () => { xp.start = false; balloon('All Programs', 'They are all on this sheet. Try the icons.'); }, true);
      const R = [['My Documents', '#f3cf55', () => openApp('notepad')], ['My Computer', '#2f6fd0', () => openApp('computer')], ['Control Panel', '#45a64a', () => openApp('control')], ['Recycle Bin', '#7d8794', () => openApp('bin')], ['Help and Support', '#f39a2b', () => openApp('about')]];
      R.forEach(([l, m, go], k) => item(16, y0 + 5 + k * 2, 12, l, m, go, k < 2));
      fill(x0, y0 + 27, W2, 3, '#1d63d8', '=START_MENU()');
      fill(12, y0 + 28, 1, 1, '#e8a33a', '=LOG_OFF()'); text('Log Off', 13.4, y0 + 28.5, { col: '#fff', size: 1 });
      hit(12, y0 + 27, 7, 3, { menu: true, click: () => { xp.start = false; xp.wins = []; xp.phase = 'boot'; xp.t0 = performance.now(); dirty = true; } });
      fill(20, y0 + 28, 1, 1, '#d9452b', '=TURN_OFF()'); text('Turn Off', 21.4, y0 + 28.5, { col: '#fff', size: 1 });
      hit(20, y0 + 27, 8, 3, { menu: true, click: () => { xp.start = false; xp.wins = []; xp.phase = 'off'; snd('close'); dirty = true; } });
    }

    // ---- the other sheets: plain tables
    const C = (v, o = {}) => ({ v: String(v), ...o });
    const HEAD = { bg: '#1d5fb8', fg: '#fff', b: 1 };
    function buildTable(now) {
      if (sheet === 'system') {
        const procs = [{ id: 'explorer', n: 'explorer.exe' }].concat(xp.wins.map((w) => ({ id: w.id, n: w.id + '.exe', w })));
        const rows = [[C('active app', HEAD), C('cpu', HEAD), C('ram', HEAD), C('status', HEAD), C('formula', HEAD)]];
        for (const p of procs) {
          const v = xp.cpu[p.id] = Math.max(1, Math.min(97, (xp.cpu[p.id] ?? 6) + (Math.random() - 0.5) * 6));
          const ram = Math.round((p.id === 'explorer' ? 22 : 12) + v * 0.6);
          const st = !p.w ? 'running' : p.w.min ? 'minimised' : front() === p.w ? 'in front' : 'open';
          rows.push([C(p.n), C(Math.round(v) + '%', { bar: v / 100, barC: '#9cc3f5', align: 'right', f: `=CPU("${p.n}")` }), C(ram + ' MB', { bar: ram / 100, barC: '#7fd18b', align: 'right', f: `=RAM("${p.n}")` }), C(st, { bg: st === 'in front' ? '#fff2b3' : '#e8eef8' }), C(`=PROCESS("${p.n}")`, { fg: '#555' })]);
        }
        rows.push([]);
        rows.push([C('os', HEAD), C('formula', HEAD), C('', HEAD), C('mode', HEAD), C('', HEAD)]);
        rows.push([C('Cells XP'), C('=START_MENU()'), C(''), C(xp.phase === 'desk' ? 'desktop' : xp.phase, { bg: '#d9f2dc' }), C('')]);
        rows.push([C('nesting'), C('room › Studio OS › Sheets › Cells XP', { span: 2 }), C(''), C('depth 4', { b: 1 }), C('')]);
        const up = Math.floor((now - xp.booted) / 1000);
        rows.push([C('uptime'), C(`${Math.floor(up / 60)}m ${String(up % 60).padStart(2, '0')}s`, { f: '=NOW()-BOOTED' }), C(''), C(''), C('')]);
        return { cols: [150, 110, 110, 120, 200], rows };
      }
      if (sheet === 'apps') {
        const rows = [[C('program', HEAD), C('times opened', HEAD), C('last opened', HEAD), C('click a name to open it', HEAD)]];
        for (const [id, a] of Object.entries(APPS)) rows.push([C(a.title, { open: id, fg: '#0b58d8', u: 1, f: `=HYPERLINK("${id}")` }), C(xp.counts[id] || 0, { align: 'right', f: `=COUNTIF(LOG,"${id}")` }), C(xp.last[id] ? xp.last[id].toLocaleTimeString('en-GB') : '-'), C(`=OPEN("${id}")`, { fg: '#555' })]);
        return { cols: [170, 110, 120, 220], rows };
      }
      if (sheet === 'registry') {
        const R = [
          ['HKEY_CURRENT_ROOM\\Studio\\Lamp\\On', '1'], ['HKEY_CURRENT_ROOM\\Studio\\Plant\\LastWatered', '"not recently"'],
          ['HKEY_CURRENT_ROOM\\Monitor\\Program', '"Sheets"'], ['HKEY_LOCAL_SHEET\\CellsXP\\Wallpaper', `"${xp.wp}"`],
          ['HKEY_LOCAL_SHEET\\CellsXP\\Gridlines', xp.gridOn ? 'TRUE' : 'FALSE'], ['HKEY_LOCAL_SHEET\\CellsXP\\CellsUsed', String(COLS * ROWS)],
          ['HKEY_LOCAL_SHEET\\CellsXP\\Minesweeper\\Mines', '10'], ['HKEY_USERS\\Sam\\Depth', '4'],
          ['HKEY_USERS\\Sam\\NextLevel', '"a spreadsheet inside Cells XP (not yet)"'],
        ];
        return { cols: [360, 280], rows: [[C('key', HEAD), C('value', HEAD)]].concat(R.map(([k, v]) => [C(k, { mono: 1 }), C(v, { mono: 1 })])) };
      }
      const B = [['Groceries', 400, 362], ['Energy', 180, 191], ['Council tax', 160, 160], ['Travel', 120, 87], ['Plants', 20, 46], ['Phone', 25, 25]];
      const rows = [[C('item', HEAD), C('budget', HEAD), C('spent', HEAD), C('left', HEAD)]];
      B.forEach(([n, b, s], k) => rows.push([C(n), C('£' + b, { align: 'right' }), C('£' + s, { align: 'right' }), C((b - s < 0 ? '-£' : '£') + Math.abs(b - s), { align: 'right', fg: b - s < 0 ? '#c0392b' : '#1a6b2a', f: `=B${k + 2}-C${k + 2}` })]));
      const tb = B.reduce((a, r) => a + r[1], 0), ts = B.reduce((a, r) => a + r[2], 0);
      rows.push([C('Total', { b: 1 }), C('£' + tb, { b: 1, align: 'right', f: `=SUM(B2:B${B.length + 1})` }), C('£' + ts, { b: 1, align: 'right', f: `=SUM(C2:C${B.length + 1})` }), C('£' + (tb - ts), { b: 1, align: 'right', f: `=SUM(D2:D${B.length + 1})` })]);
      return { cols: [200, 110, 110, 110], rows };
    }
    function drawTable(now) {
      table = buildTable(now);
      g.fillStyle = '#ffffff'; g.fillRect(HW, HH, W - HW, H - HH);
      const nr = Math.ceil((H - HH) / RH), xs = [HW];
      table.cols.forEach((w) => xs.push(xs[xs.length - 1] + w));
      while (xs[xs.length - 1] < W) xs.push(xs[xs.length - 1] + 90);
      table.xs = xs;
      for (let r = 0; r < nr; r++) {
        const row = table.rows[r] || [];
        for (let c = 0; c < xs.length - 1; c++) {
          const cell = row[c]; if (!cell) continue;
          const x = xs[c], y = HH + r * RH, w = xs[c + 1] - x;
          if (cell.bg) { g.fillStyle = cell.bg; g.fillRect(x, y, w, RH); }
          if (cell.bar) { g.fillStyle = cell.barC; g.fillRect(x + 2, y + 3, (w - 4) * Math.min(1, cell.bar), RH - 6); }
          g.save(); g.beginPath(); g.rect(x, y, cell.span ? w * cell.span + 100 : w, RH); g.clip();
          g.font = `${cell.b ? 'bold ' : ''}12.5px ${cell.mono ? MONO : FONT}`; g.textBaseline = 'middle';
          g.fillStyle = cell.fg || '#222'; g.textAlign = cell.align === 'right' ? 'right' : 'left';
          g.fillText(cell.v, cell.align === 'right' ? x + w - 6 : x + 6, y + RH / 2 + 0.5);
          if (cell.u) { const tw = g.measureText(cell.v).width; g.fillRect(x + 6, y + RH / 2 + 7, tw, 1); }
          g.restore();
        }
      }
      g.strokeStyle = '#e1e1e1'; g.lineWidth = 1; g.beginPath();
      for (const x of xs) { g.moveTo(x + 0.5, HH); g.lineTo(x + 0.5, H); }
      for (let r = 0; r <= nr; r++) { g.moveTo(HW, HH + r * RH + 0.5); g.lineTo(W, HH + r * RH + 0.5); }
      g.stroke();
    }

    // ---- frame: cells, gridlines, headers, selection
    function draw(now) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
      const desk = sheet === 'desktop';
      let selRect, colOf, rowOf, nCols, nRows;
      if (desk) {
        drawDesktop(now);
        if (xp.gridOn) {
          g.strokeStyle = 'rgba(30,30,30,.13)'; g.lineWidth = 1; g.beginPath();
          for (let x = 0; x <= COLS; x++) { g.moveTo(HW + x * cw + 0.5, HH); g.lineTo(HW + x * cw + 0.5, HH + ROWS * ch); }
          for (let y = 0; y <= ROWS; y++) { g.moveTo(HW, HH + y * ch + 0.5); g.lineTo(HW + COLS * cw, HH + y * ch + 0.5); }
          g.stroke();
        }
        selRect = [HW + sel.c * cw, HH + sel.r * ch, cw, ch];
        nCols = COLS; nRows = ROWS; colOf = (c) => [HW + c * cw, cw]; rowOf = (r) => [HH + r * ch, ch];
      } else {
        drawTable(now);
        const xs = table.xs;
        nCols = xs.length - 1; nRows = Math.ceil((H - HH) / RH);
        sel.c = Math.min(sel.c, nCols - 1);
        colOf = (c) => [xs[c], xs[c + 1] - xs[c]]; rowOf = (r) => [HH + r * RH, RH];
        selRect = [...colOf(sel.c).slice(0, 1), HH + sel.r * RH, colOf(sel.c)[1], RH];
      }
      // headers
      g.fillStyle = '#f3f3f3'; g.fillRect(0, 0, W, HH); g.fillRect(0, 0, HW, H);
      g.fillStyle = '#d3f0e0'; { const [x, w] = colOf(sel.c); g.fillRect(x, 0, w, HH); const [y, h] = rowOf(sel.r); g.fillRect(0, y, HW, h); }
      g.fillStyle = '#555'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const colStep = desk ? Math.max(1, Math.ceil(18 / cw)) : 1, rowStep = desk ? Math.max(1, Math.ceil(12 / ch)) : 1;
      g.font = `${desk ? Math.min(10, Math.max(8, cw * 0.8)) : 11}px ${FONT}`;
      for (let c = 0; c < nCols; c += colStep) { const [x, w] = colOf(c); g.fillText(colName(c), x + w / 2, HH / 2 + 1); }
      g.font = `${desk ? Math.min(10, Math.max(8, ch * 0.85)) : 11}px ${FONT}`;
      for (let r = 0; r < nRows; r += rowStep) { const [y, h] = rowOf(r); g.fillText(String(r + 1), HW / 2, y + h / 2 + 1); }
      g.strokeStyle = '#d0d0d0'; g.beginPath(); g.moveTo(0, HH + 0.5); g.lineTo(W, HH + 0.5); g.moveTo(HW + 0.5, 0); g.lineTo(HW + 0.5, H); g.stroke();
      { const [x, w] = colOf(sel.c); g.fillStyle = '#1e7145'; g.fillRect(x, HH - 2, w, 2); const [y, h] = rowOf(sel.r); g.fillRect(HW - 2, y, 2, h); }
      // selection
      g.strokeStyle = '#1e7145'; g.lineWidth = 2; g.strokeRect(selRect[0] + 1, selRect[1] + 1, selRect[2] - 1, selRect[3] - 1);
      g.fillStyle = '#1e7145'; g.fillRect(selRect[0] + selRect[2] - 3, selRect[1] + selRect[3] - 3, 6, 6);
      // name box and formula bar
      nameEl.textContent = ref(sel.c, sel.r);
      let f;
      if (desk) f = fm[sel.r * COLS + sel.c] || '=""';
      else { const cell = table.rows[sel.r]?.[sel.c]; f = cell ? (cell.f || cell.v) : ''; }
      fxEl.textContent = f;
      statusEl.textContent = desk ? (xp.phase === 'boot' ? 'Calculating…' : `Ready  ·  ${COLS} × ${ROWS} cells`) : 'Ready';
    }

    // ---- sizing
    function fit() {
      const r = grid.getBoundingClientRect();
      W = Math.max(50, Math.floor(r.width)); H = Math.max(50, Math.floor(r.height));
      dpr = Math.min(2, devicePixelRatio || 1);
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
      cw = Math.max(3, Math.floor((W - HW) / COLS)); ch = Math.max(3, Math.floor((H - HH) / ROWS));
      u = Math.min(ch, cw * 1.3);
      dirty = true;
    }
    const ro = new ResizeObserver(fit); ro.observe(grid);

    // ---- input
    function toCell(e) {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (sheet === 'desktop') return { x: (x - HW) / cw, y: (y - HH) / ch, button: e.button, px: x, py: y };
      return { x, y, button: e.button, px: x, py: y };
    }
    let drag = null, downAt = null, downHit = null;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => {
      cv.focus({ preventScroll: true });
      const p = toCell(e);
      if (sheet !== 'desktop') {
        if (!table || p.px < HW || p.py < HH) return;
        const c = table.xs.findIndex((x, i) => p.px >= x && p.px < table.xs[i + 1]), r = Math.floor((p.py - HH) / RH);
        if (c >= 0) sel = { c, r };
        const cell = table.rows[r]?.[c];
        if (cell?.open) { setSheet('desktop'); if (xp.phase === 'desk') openApp(cell.open); }
        dirty = true; return;
      }
      if (p.x < 0 || p.y < 0 || p.x >= COLS || p.y >= ROWS) return;
      sel = { c: Math.floor(p.x), r: Math.floor(p.y) };
      const h = [...hits].reverse().find((h) => inside(p, h) && (h.click || h.down || h.menu));
      if (xp.start && !(h && h.menu)) xp.start = false;
      downAt = p; downHit = h; drag = null;
      if (h?.down) drag = h.down(p) || null;
      if (h?.win) { focusWin(h.win); }
      cv.setPointerCapture(e.pointerId);
      dirty = true;
    });
    cv.addEventListener('pointermove', (e) => {
      const p = toCell(e);
      if (sheet === 'desktop') { hover = p; if (drag?.move) drag.move(p); if (xp.start || hits.some((h) => h.win?.id === 'computer')) dirty = true; }
    });
    cv.addEventListener('pointerup', (e) => {
      const p = toCell(e);
      if (drag?.up) drag.up(p);
      if (downHit?.click && downAt && Math.hypot(p.x - downAt.x, p.y - downAt.y) < 1.2) downHit.click({ ...downAt, button: downAt.button });
      drag = null; downHit = null; downAt = null; dirty = true;
    });
    cv.addEventListener('pointerleave', () => { hover = null; });
    cv.addEventListener('keydown', (e) => {
      const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], Tab: [1, 0], Enter: [0, 1] }[e.key];
      if (!mv) return;
      e.preventDefault(); e.stopPropagation();
      const maxC = sheet === 'desktop' ? COLS - 1 : (table?.xs.length || 2) - 2, maxR = sheet === 'desktop' ? ROWS - 1 : 60;
      sel = { c: Math.max(0, Math.min(maxC, sel.c + mv[0])), r: Math.max(0, Math.min(maxR, sel.r + mv[1])) };
      dirty = true;
    });

    // ---- loop: draw when something changed; the boot, clock, caret and system sheet tick on their own
    let lastTick = 0;
    function loop(now) {
      if (!alive) return;
      if (now - lastTick > 500) { lastTick = now; if (sheet === 'system' || xp.wins.some((w) => w.id === 'notepad' || w.id === 'mines') || xp.balloon) dirty = true; }
      if (xp.phase === 'boot' && sheet === 'desktop') dirty = true;
      if (dirty && W) { dirty = false; draw(now); os.dirty = true; }
      requestAnimationFrame(loop);
    }
    setSheet('desktop');
    requestAnimationFrame(() => { fit(); requestAnimationFrame(loop); });

    // test handle for checks: window.__cellsxp
    window.__cellsxp = { xp, openApp, setSheet, get sel() { return sel; }, get formula() { return fxEl.textContent; } };

    return {
      onResize: fit,
      onClose: () => { alive = false; ro.disconnect(); },
      paintThumb: (gg, x, y, w, h) => { if (cv.width) gg.drawImage(cv, x, y, w, h); },
    };
  },
};
