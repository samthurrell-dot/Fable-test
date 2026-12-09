// src/os/os.js
// Studio OS: the little computer inside the monitor. Plain DOM at full resolution, so text is
// sharp: a boot, a desktop, a dock, and windows that drag, resize and stack. The same desktop is
// also painted onto a canvas for the monitor in the room, so the flight in ends on the same picture.
import { APPS } from './apps.js';
import { WALLPAPERS, paintWallpaper } from './wallpapers.js';

export function createOS({ sound, onLeave }) {
  const root = document.getElementById('os');
  const desk = root.querySelector('.desk');
  const dock = root.querySelector('.dock');
  const boot = root.querySelector('.boot');
  const clock = root.querySelector('.clock');
  const soundBtn = root.querySelector('.os-sound');
  const state = JSON.parse(localStorage.getItem('studio-os') || '{}');
  let wallpaper = state.wallpaper || 'dusk', accent = state.accent || '#e9a54c';
  let booted = false, visible = false, z = 10, soundCbs = [];
  const wins = new Map();          // app id -> { el, app }
  const api = {
    dirty: true, drawnOnce: false,
    visible: () => visible,
    busy: () => !boot.hidden,
    sound,
    save() { localStorage.setItem('studio-os', JSON.stringify({ wallpaper, accent, painted: state.painted })); },
    setWallpaper(id, dataURL) {
      wallpaper = id;
      if (dataURL) state.painted = dataURL;
      applyWallpaper(); api.save(); api.dirty = true;
    },
    get wallpaper() { return wallpaper; },
    setAccent(c) { accent = c; root.style.setProperty('--accent', c); api.save(); api.dirty = true; },
    get accent() { return accent; },
    open, close: (id) => closeWin(id),
    leave: () => onLeave(),
    setSound(on) { soundBtn.textContent = on ? 'Sound on' : 'Sound off'; soundBtn.setAttribute('aria-pressed', on); for (const w of wins.values()) w.app.onSound?.(on); },
    onSound(cb) { soundCbs.push(cb); },
    toggleSound() { const on = sound.toggle(); api.setSound(on); soundCbs.forEach((cb) => cb(on)); return on; },
  };
  root.style.setProperty('--accent', accent);

  // ---- wallpaper: painted once to a canvas, used as the desktop's background and on the monitor
  const wpCanvas = document.createElement('canvas');
  let painted = null;
  function applyWallpaper() {
    wpCanvas.width = 1600; wpCanvas.height = 900;
    const g = wpCanvas.getContext('2d');
    if (wallpaper === 'painted' && state.painted) {
      if (!painted || painted.src !== state.painted) { painted = new Image(); painted.onload = () => { applyWallpaper(); }; painted.src = state.painted; }
      if (painted.complete && painted.naturalWidth) { g.fillStyle = '#f3efe6'; g.fillRect(0, 0, 1600, 900); g.drawImage(painted, 0, 0, 1600, 900); }
    } else paintWallpaper(g, WALLPAPERS[wallpaper] ? wallpaper : 'dusk', 1600, 900);
    desk.style.backgroundImage = `url(${wpCanvas.toDataURL('image/jpeg', 0.9)})`;
    api.dirty = true;
  }
  applyWallpaper();

  // ---- dock
  for (const [id, app] of Object.entries(APPS)) {
    const b = document.createElement('button');
    b.className = 'dock-app'; b.dataset.app = id; b.title = app.title; b.setAttribute('aria-label', 'Open ' + app.title);
    b.innerHTML = `<span class="icon" style="background:${app.colour}">${app.icon}</span><span class="dot"></span>`;
    b.addEventListener('click', () => open(id));
    dock.appendChild(b);
  }
  root.querySelector('.leave').addEventListener('click', () => onLeave());
  soundBtn.addEventListener('click', () => api.toggleSound());

  // ---- windows
  const phone = () => innerWidth < 640;
  function open(id) {
    sound.play('open');
    if (wins.has(id)) { focus(wins.get(id).el); return wins.get(id); }
    const app = APPS[id];
    const el = document.createElement('section');
    el.className = 'win'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', app.title);
    el.innerHTML = `<header><span class="title">${app.title}</span><span class="btns"><button class="max" aria-label="Make bigger"></button><button class="x" aria-label="Close"></button></span></header><div class="body"></div><div class="grip" aria-hidden="true"></div>`;
    const W = Math.min(app.size[0], innerWidth - 40), H = Math.min(app.size[1], innerHeight - 140);
    const n = wins.size;
    el.style.width = W + 'px'; el.style.height = H + 'px';
    el.style.left = Math.max(10, Math.min(innerWidth - W - 10, (innerWidth - W) / 2 + (n - 1) * 34 + (app.offset?.[0] || 0))) + 'px';
    el.style.top = Math.max(44, Math.min(innerHeight - H - 90, (innerHeight - H) / 2 - 30 + (n - 1) * 28 + (app.offset?.[1] || 0))) + 'px';
    desk.appendChild(el);
    const inst = app.create(el.querySelector('.body'), api);
    const w = { el, app: inst, id };
    wins.set(id, w);
    dock.querySelector(`[data-app="${id}"]`).classList.add('running');
    el.querySelector('.x').addEventListener('click', () => closeWin(id));
    el.querySelector('.max').addEventListener('click', () => { el.classList.toggle('maxed'); inst.onResize?.(); api.dirty = true; });
    el.addEventListener('pointerdown', () => focus(el), true);
    // drag by the title bar
    const head = el.querySelector('header');
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || el.classList.contains('maxed') || phone()) return;
      const r = el.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (ev) => {
        el.style.left = Math.max(-r.width + 80, Math.min(innerWidth - 80, ev.clientX - ox)) + 'px';
        el.style.top = Math.max(36, Math.min(innerHeight - 60, ev.clientY - oy)) + 'px';
      };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); api.dirty = true; };
      head.addEventListener('pointermove', move); head.addEventListener('pointerup', up);
    });
    head.addEventListener('dblclick', () => { el.classList.toggle('maxed'); inst.onResize?.(); });
    // resize from the corner
    const grip = el.querySelector('.grip');
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
      grip.setPointerCapture(e.pointerId);
      const move = (ev) => {
        el.style.width = Math.max(app.min?.[0] || 240, r.width + ev.clientX - sx) + 'px';
        el.style.height = Math.max(app.min?.[1] || 160, r.height + ev.clientY - sy) + 'px';
        inst.onResize?.();
      };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); api.dirty = true; };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
    });
    focus(el);
    requestAnimationFrame(() => el.classList.add('in'));
    api.dirty = true;
    return w;
  }
  function focus(el) {
    if (el.style.zIndex == z) return;
    el.style.zIndex = ++z;
    for (const w of wins.values()) w.el.classList.toggle('front', w.el === el);
    wins.forEach((w) => { if (w.el === el) w.app.onFocus?.(); });
    api.dirty = true;
  }
  function closeWin(id) {
    const w = wins.get(id); if (!w) return;
    sound.play('close');
    w.app.onClose?.();
    w.el.classList.remove('in');
    setTimeout(() => w.el.remove(), 160);
    wins.delete(id);
    dock.querySelector(`[data-app="${id}"]`).classList.remove('running');
    api.dirty = true;
  }

  // ?app=<id> opens that program first (e.g. ?view=os&app=sheets)
  function firstApp() { const a = new URLSearchParams(location.search).get('app'); return APPS[a] ? a : 'notes'; }

  // ---- clock
  const tick = () => { clock.textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
  tick(); setInterval(tick, 10000);

  // ---- boot, show, hide
  function runBoot() {
    boot.hidden = false;
    const bar = boot.querySelector('.bar i'), lines = boot.querySelector('.lines');
    const msgs = ['Warming the valves', 'Finding the desk', 'Loading the work', 'Tuning the drum pad', 'Studio OS is ready'];
    let k = 0;
    lines.textContent = msgs[0];
    const iv = setInterval(() => {
      k++;
      bar.style.width = Math.min(100, k * 22) + '%';
      if (k < msgs.length) lines.textContent = msgs[k];
      if (k >= msgs.length) {
        clearInterval(iv);
        setTimeout(() => {
          boot.classList.add('gone'); sound.play('boot');
          setTimeout(() => { boot.hidden = true; boot.classList.remove('gone'); }, 400);
          if (!wins.size) open(firstApp());
        }, 250);
      }
    }, 230);
  }
  api.show = (instant = false) => {
    visible = true;
    root.hidden = false;
    requestAnimationFrame(() => root.classList.add('on'));
    if (!booted) { booted = true; if (instant) { boot.hidden = true; open(firstApp()); } else runBoot(); }
    root.querySelector('.leave').focus({ preventScroll: true });
  };
  api.hide = () => {
    visible = false;
    root.classList.remove('on');
    setTimeout(() => { if (!visible) root.hidden = true; }, 300);
  };

  // ---- the same desktop, painted for the monitor in the room. The window's own shape maps to
  // the middle of the (wider) screen, because that is the part the flight in ends on.
  api.drawDesktop = (cv) => {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    const aspect = innerWidth / innerHeight, sw = Math.min(W, H * aspect), sx = (W - sw) / 2, k = sw / innerWidth;
    // wallpaper, stretched to the whole screen (cover)
    const ia = wpCanvas.width / wpCanvas.height, ca = W / H;
    let dw = W, dh = H;
    if (ia > ca) dw = H * ia; else dh = W / ia;
    g.drawImage(wpCanvas, (W - dw) / 2, (H - dh) / 2, dw, dh);
    // top bar
    g.fillStyle = 'rgba(20,20,24,0.55)'; g.fillRect(0, 0, W, 34 * k);
    g.fillStyle = '#f2efe8'; g.font = `${Math.round(13 * k)}px Helvetica, Arial, sans-serif`; g.textBaseline = 'middle';
    g.fillText('Studio OS', sx + 14 * k, 17 * k);
    // windows (as boxes with title bars), back to front
    const list = [...wins.values()].sort((a, b) => a.el.style.zIndex - b.el.style.zIndex);
    for (const w of list) {
      const r = w.el.getBoundingClientRect();
      const x = sx + r.left * k, y = r.top * k, ww = r.width * k, hh = r.height * k;
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 4 * k, y + 8 * k, ww, hh);
      g.fillStyle = '#f7f4ee'; g.fillRect(x, y, ww, hh);
      g.fillStyle = '#e6e1d7'; g.fillRect(x, y, ww, 30 * k);
      g.fillStyle = '#3a3833'; g.fillText(w.app.title || APPS[w.id].title, x + 12 * k, y + 15 * k);
      w.app.paintThumb?.(g, x, y + 30 * k, ww, hh - 30 * k);
    }
    // dock
    const ids = Object.keys(APPS), dw2 = (ids.length * 58 + 16) * k, dx = sx + (sw - dw2) / 2, dy = H - 70 * k;
    g.fillStyle = 'rgba(245,242,235,0.35)'; roundRect(g, dx, dy, dw2, 60 * k, 16 * k); g.fill();
    ids.forEach((id, i) => { g.fillStyle = APPS[id].colour; roundRect(g, dx + (12 + i * 58) * k, dy + 8 * k, 44 * k, 44 * k, 11 * k); g.fill(); });
    api.dirty = false; api.drawnOnce = true;
  };
  return api;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
