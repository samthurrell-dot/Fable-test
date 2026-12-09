// src/os/apps.js
// The programs on Studio OS. Each: { title, colour, icon (inline SVG), size, create(body, os) }.
// create() fills the window's body and may return hooks: onResize, onClose, onSound, paintThumb
// (a small picture of itself for the monitor in the room).
import { WORKS } from '../room.js';
import { WALLPAPERS, paintWallpaper } from './wallpapers.js';
import { sheets } from './sheets.js';

const svg = (inner) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ABOUT = `About this studio

I make showpieces: small worlds that run in a web page, each built from one long prompt and then improved round by round. The shelves out there hold the work. Click any of it for a card.

What is here
- A wind-up toy race, a clay film, a mended tea bowl, a thermostat with an LCD face, a tree through the seasons, a pop-up book and a bunker game.
- Each one is made in code: no downloaded models, and light made by the page itself.

Try this computer
- Sheets: a spreadsheet running Cells XP, an XP-style desktop made of cells.
- Terminal: type help.
- Paint: draw, then make it your wallpaper.
- Drum pad: keys 1 to 4, Q to R, A to F, Z to V.
- Patch cable: a little game with the arrow keys.

This note is yours to edit. It is kept in this browser.`;

// ------------------------------------------------------------------ notes
const notes = {
  title: 'Notes', colour: '#e9a54c', size: [460, 420],
  icon: svg('<path d="M6 3h9l3 3v15H6z"/><path d="M9 9h6M9 13h6M9 17h4"/>'),
  create(body) {
    body.classList.add('notes');
    const ta = document.createElement('textarea');
    ta.value = localStorage.getItem('studio-notes') || ABOUT;
    ta.spellcheck = false; ta.setAttribute('aria-label', 'Notes');
    ta.addEventListener('input', () => localStorage.setItem('studio-notes', ta.value));
    const reset = document.createElement('button'); reset.className = 'small'; reset.textContent = 'Put the about text back';
    reset.addEventListener('click', () => { ta.value = ABOUT; localStorage.removeItem('studio-notes'); });
    body.append(ta, reset);
    return {
      paintThumb(g, x, y, w, h) {
        g.fillStyle = '#3a3833'; g.font = `${Math.max(6, h / 22)}px Helvetica, Arial`;
        ta.value.split('\n').slice(0, 14).forEach((l, i) => g.fillText(l.slice(0, 48), x + 10, y + 14 + i * h / 16));
      },
    };
  },
};

// ------------------------------------------------------------------ terminal
const FILES = {
  'about.txt': ABOUT,
  'builds.txt': WORKS.map((w) => `${w.id}  ${w.title}`).join('\n'),
  'todo.txt': '- water the plant by the window\n- buy a new bulb for the floor lamp\n- stop tidying the shelf and make the next build\n- find out who keeps moving the chair',
  'secrets.txt': 'Nothing here. The real secrets are in the thermostat (nine of them).',
};
const FORTUNES = [
  'The first version is for finding out what the second version should be.',
  'If it looks right with the sound off, it is nearly done.',
  'Every great studio has one cable nobody can explain.',
  'Measure the frame rate before you add the sparkle.',
  'Bake the light, not the deadline.',
  'A plant in the corner is worth two filters.',
];
const terminal = {
  title: 'Terminal', colour: '#2b2f38', size: [560, 360],
  icon: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>'),
  create(body, os) {
    body.classList.add('term');
    body.innerHTML = '<div class="out" aria-live="polite"></div><label class="line"><span class="ps">studio:~$</span><input spellcheck="false" autocomplete="off" aria-label="Command"></label>';
    const out = body.querySelector('.out'), input = body.querySelector('input');
    const hist = []; let hi = 0;
    const print = (s, cls = '') => { const d = document.createElement('div'); d.className = cls; d.textContent = s; out.appendChild(d); body.scrollTop = body.scrollHeight; };
    print('Studio OS 1.0. Type help to see what this does.');
    const apps = { paint: 'paint', drums: 'drums', 'drum': 'drums', game: 'game', cable: 'game', notes: 'notes', videos: 'videos', settings: 'settings', sheets: 'sheets', xp: 'sheets', excel: 'sheets' };
    const CMD = {
      help: () => 'help, ls, cat <file>, open <program>, builds, whoami, date, echo <words>, clear,\nhistory, fortune, weather, uptime, wallpaper <name>, sudo <anything>, coffee, leave',
      ls: () => Object.keys(FILES).join('   '),
      cat: (a) => (a[0] ? FILES[a[0]] ?? `cat: ${a[0]}: no such file` : 'cat: which file? (try ls)'),
      open: (a) => { const id = apps[a[0]]; if (!id) return `open: try ${Object.keys(apps).filter((k, i, l) => l.indexOf(k) === i).join(', ')}`; os.open(id); return `Opening ${id}…`; },
      builds: () => WORKS.map((w) => `${w.id}  ${w.title.padEnd(26)} ${w.href}`).join('\n'),
      whoami: () => 'a visitor, sitting in the good chair',
      date: () => new Date().toLocaleString('en-GB'),
      echo: (a) => a.join(' '),
      clear: () => { out.textContent = ''; return null; },
      history: () => hist.map((h, i) => `${i + 1}  ${h}`).join('\n') || '(nothing yet)',
      fortune: () => FORTUNES[Math.floor(Math.random() * FORTUNES.length)],
      weather: () => 'Outside: dusk, no wind, the lake is flat. Inside: one lamp, warm.',
      uptime: () => `up ${Math.round(performance.now() / 1000)} seconds, 1 visitor, load: one plant`,
      wallpaper: (a) => { if (!WALLPAPERS[a[0]]) return 'wallpaper: dusk, paper, grid or stars'; os.setWallpaper(a[0]); return 'Done. Look behind this window.'; },
      sudo: (a) => (a.join(' ').includes('sandwich') ? 'Okay. (There is no kitchen.)' : `sudo: you are already in charge of ${a.join(' ') || 'nothing'}.`),
      coffee: () => '  ( (\n   ) )\n ........\n |      |]\n \\      /\n  `----\'\nA flat white. The mug on the desk is empty, though.',
      rm: () => 'rm: the work stays on the shelves.',
      cd: () => 'There is only one room here, and you are in it.',
      pwd: () => '/studio/desk',
      exit: () => { setTimeout(() => os.close('terminal'), 200); return 'Bye.'; },
      leave: () => { setTimeout(() => os.leave(), 300); return 'Back to the room…'; },
      ping: () => 'pong',
      hello: () => 'Hello. Try fortune.',
    };
    input.addEventListener('keydown', (e) => {
      os.sound.play('key');
      if (e.key === 'Enter') {
        const line = input.value.trim(); input.value = '';
        print('studio:~$ ' + line, 'cmd');
        if (!line) return;
        hist.push(line); hi = hist.length;
        const [c, ...a] = line.split(/\s+/);
        const f = CMD[c.toLowerCase()];
        const res = f ? f(a) : `${c}: not a command here. Try help.`;
        if (res !== null) print(res);
      } else if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); input.value = hist[hi] || ''; e.preventDefault(); }
      else if (e.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); input.value = hist[hi] || ''; e.preventDefault(); }
      else if (e.key === 'Tab') {
        e.preventDefault();
        const m = Object.keys(CMD).filter((k) => k.startsWith(input.value));
        if (m.length === 1) input.value = m[0] + ' '; else if (m.length) print(m.join('  '));
      }
    });
    body.addEventListener('click', () => input.focus());
    setTimeout(() => input.focus(), 50);
    return {
      onFocus: () => setTimeout(() => input.focus(), 0),
      paintThumb(g, x, y, w, h) {
        g.fillStyle = '#16181d'; g.fillRect(x, y, w, h);
        g.fillStyle = '#9fe39a'; g.font = `${Math.max(6, h / 18)}px monospace`;
        [...out.children].slice(-10).forEach((d, i) => g.fillText(d.textContent.split('\n')[0].slice(0, 60), x + 8, y + 12 + i * h / 12));
      },
    };
  },
};

// ------------------------------------------------------------------ paint
const paint = {
  title: 'Paint', colour: '#d2644e', size: [620, 460], min: [320, 260],
  icon: svg('<path d="M14 4l6 6-9 9H5v-6z"/><path d="M12 6l6 6"/>'),
  create(body, os) {
    body.classList.add('paint');
    const cols = ['#24343c', '#d2644e', '#e9a54c', '#f2d16b', '#5fbf77', '#3f6f74', '#5aa6e0', '#9b7be0', '#ffffff'];
    body.innerHTML = `<div class="tools">${cols.map((c, i) => `<button class="sw${i === 0 ? ' on' : ''}" style="background:${c}" data-c="${c}" aria-label="Colour ${i + 1}"></button>`).join('')}
      <label class="size">Size <input type="range" min="2" max="48" value="8"></label>
      <button class="small eraser">Eraser</button><button class="small clear">Clear</button><button class="small wall">Make it the wallpaper</button></div>
      <div class="sheet"><canvas aria-label="Drawing area"></canvas></div>`;
    const cv = body.querySelector('canvas'), g = cv.getContext('2d');
    let col = cols[0], size = 8, erase = false, last = null;
    const saved = localStorage.getItem('studio-paint');
    function fit() {
      const r = body.querySelector('.sheet').getBoundingClientRect();
      const keep = document.createElement('canvas'); keep.width = cv.width; keep.height = cv.height; keep.getContext('2d').drawImage(cv, 0, 0);
      cv.width = Math.max(10, Math.round(r.width)); cv.height = Math.max(10, Math.round(r.height));
      g.fillStyle = '#fbf9f4'; g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(keep, 0, 0);
    }
    requestAnimationFrame(() => {
      fit();
      if (saved) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, cv.width, cv.height); im.src = saved; }
      else {
        // a first mark so the page is not blank: a small sun over the lake
        g.fillStyle = '#e9a54c'; g.beginPath(); g.arc(cv.width * 0.7, cv.height * 0.42, 26, 0, 7); g.fill();
        g.strokeStyle = '#3f6f74'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(30, cv.height * 0.62); g.bezierCurveTo(cv.width * 0.3, cv.height * 0.55, cv.width * 0.6, cv.height * 0.66, cv.width - 30, cv.height * 0.6); g.stroke();
      }
    });
    body.querySelectorAll('.sw').forEach((b) => b.addEventListener('click', () => { body.querySelectorAll('.sw').forEach((x) => x.classList.remove('on')); b.classList.add('on'); col = b.dataset.c; erase = false; body.querySelector('.eraser').classList.remove('on'); }));
    body.querySelector('input').addEventListener('input', (e) => { size = +e.target.value; });
    body.querySelector('.eraser').addEventListener('click', (e) => { erase = !erase; e.target.classList.toggle('on', erase); });
    body.querySelector('.clear').addEventListener('click', () => { g.fillStyle = '#fbf9f4'; g.fillRect(0, 0, cv.width, cv.height); store(); });
    body.querySelector('.wall').addEventListener('click', () => { os.setWallpaper('painted', cv.toDataURL('image/jpeg', 0.85)); os.sound.play('card'); });
    const store = () => { try { localStorage.setItem('studio-paint', cv.toDataURL('image/jpeg', 0.8)); } catch (e) { /* full */ } };
    const P = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); last = P(e); stroke(last, last, e); });
    cv.addEventListener('pointermove', (e) => { if (!last) return; const p = P(e); stroke(last, p, e); last = p; });
    cv.addEventListener('pointerup', () => { last = null; store(); os.dirty = true; });
    function stroke(a, b, e) {
      g.strokeStyle = erase ? '#fbf9f4' : col; g.lineCap = 'round'; g.lineJoin = 'round';
      g.lineWidth = size * (e.pressure && e.pointerType === 'pen' ? 0.4 + e.pressure : 1);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0] + 0.01, b[1]); g.stroke();
    }
    return { onResize: fit, paintThumb: (gg, x, y, w, h) => gg.drawImage(cv, x, y + 30, w, h - 30) };
  },
};

// ------------------------------------------------------------------ drums
const PADS = [
  ['kick', 'Kick', '1'], ['snare', 'Snare', '2'], ['hat', 'Hat', '3'], ['open_hat', 'Open hat', '4'],
  ['clap', 'Clap', 'Q'], ['tom_low', 'Low tom', 'W'], ['tom_high', 'High tom', 'E'], ['rim', 'Rim', 'R'],
  ['cowbell', 'Cowbell', 'A'], ['b:55', 'Bass A', 'S'], ['b:65.41', 'Bass C', 'D'], ['b:73.42', 'Bass D', 'F'],
  ['c:220,277.18,329.63', 'A minor', 'Z'], ['c:196,246.94,293.66', 'G', 'X'], ['c:174.61,220,261.63', 'F', 'C'], ['c:164.81,207.65,246.94', 'E', 'V'],
];
const drums = {
  title: 'Drum pad', colour: '#9b7be0', size: [560, 470], min: [320, 360],
  icon: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  create(body, os) {
    body.classList.add('drums');
    const rows = ['kick', 'snare', 'hat', 'clap'];
    body.innerHTML = `<p class="mute" ${os.sound.on ? 'hidden' : ''}>Sound is off. <button class="small en">Enable sound</button></p>
      <div class="pads">${PADS.map(([id, name, key], i) => `<button class="pad p${Math.floor(i / 4)}" data-id="${id}"><b>${name}</b><span>${key}</span></button>`).join('')}</div>
      <div class="seq"><div class="seqhead"><button class="small play">Play</button><label>Tempo <input type="range" min="80" max="150" value="112"></label></div>
      ${rows.map((r) => `<div class="row" data-r="${r}"><span>${r}</span>${Array.from({ length: 16 }, (_, k) => `<button class="step${k % 4 === 0 ? ' beat' : ''}" data-k="${k}" aria-label="${r} step ${k + 1}"></button>`).join('')}</div>`).join('')}</div>`;
    const hit = (id) => {
      const el = body.querySelector(`.pad[data-id="${id}"]`);
      if (el) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
      if (id.startsWith('b:')) os.sound.note(+id.slice(2), { dur: 0.45, type: 'sawtooth', cut: 500, peak: 0.35 });
      else if (id.startsWith('c:')) id.slice(2).split(',').forEach((f) => os.sound.note(+f, { dur: 0.6, type: 'sawtooth', cut: 1600, peak: 0.12 }));
      else os.sound.play(id);
    };
    body.querySelectorAll('.pad').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); hit(b.dataset.id); }));
    body.querySelector('.en').addEventListener('click', () => { os.toggleSound(); });
    const keyMap = {}; PADS.forEach(([id, , k]) => { keyMap[k.toLowerCase()] = id; });
    const onKey = (e) => { if (!body.isConnected || e.repeat || e.target.tagName === 'INPUT' && e.target.type !== 'range' || e.target.tagName === 'TEXTAREA') return; const id = keyMap[e.key.toLowerCase()]; if (id && body.closest('.win').classList.contains('front')) hit(id); };
    addEventListener('keydown', onKey);
    // the step sequencer: a starting groove
    const pattern = { kick: [0, 6, 8, 11], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], clap: [12] };
    body.querySelectorAll('.row').forEach((row) => row.querySelectorAll('.step').forEach((s) => { if (pattern[row.dataset.r].includes(+s.dataset.k)) s.classList.add('on'); s.addEventListener('click', () => s.classList.toggle('on')); }));
    let timer = null, step = 0;
    const tempo = body.querySelector('input[type=range]');
    function tickSeq() {
      body.querySelectorAll('.step.now').forEach((s) => s.classList.remove('now'));
      body.querySelectorAll('.row').forEach((row) => { const s = row.querySelectorAll('.step')[step]; s.classList.add('now'); if (s.classList.contains('on')) hit(row.dataset.r); });
      step = (step + 1) % 16;
      timer = setTimeout(tickSeq, 60000 / tempo.value / 4);
    }
    body.querySelector('.play').addEventListener('click', (e) => {
      if (timer) { clearTimeout(timer); timer = null; e.target.textContent = 'Play'; body.querySelectorAll('.step.now').forEach((s) => s.classList.remove('now')); }
      else { step = 0; tickSeq(); e.target.textContent = 'Stop'; }
    });
    return {
      onSound: (on) => { body.querySelector('.mute').hidden = on; },
      onClose: () => { clearTimeout(timer); removeEventListener('keydown', onKey); },
      paintThumb(g, x, y, w, h) {
        const cs = ['#d2644e', '#e9a54c', '#5fbf77', '#5aa6e0'];
        for (let i = 0; i < 16; i++) { g.fillStyle = cs[Math.floor(i / 4)]; g.fillRect(x + 10 + (i % 4) * (w - 20) / 4, y + 10 + Math.floor(i / 4) * (h * 0.55) / 4, (w - 20) / 4 - 6, (h * 0.55) / 4 - 6); }
      },
    };
  },
};

// ------------------------------------------------------------------ game: patch cable
const game = {
  title: 'Patch cable', colour: '#5fbf77', size: [520, 470], min: [300, 340],
  icon: svg('<path d="M4 18c4 0 4-12 8-12s4 12 8 12"/><circle cx="4" cy="18" r="1.6"/><circle cx="20" cy="18" r="1.6"/>'),
  create(body, os) {
    body.classList.add('game');
    body.innerHTML = `<div class="hud"><span class="score">Plugged in: 0</span><span class="best"></span></div><canvas aria-label="Patch cable game"></canvas>
      <p class="msg">Plug the cable into the sockets. Arrow keys or swipe. Do not tangle it. <button class="small go">Start</button></p>
      <div class="arrows"><button data-d="up" aria-label="Up"></button><button data-d="left" aria-label="Left"></button><button data-d="down" aria-label="Down"></button><button data-d="right" aria-label="Right"></button></div>`;
    const cv = body.querySelector('canvas'), g = cv.getContext('2d');
    const C = 20, Rr = 15;
    let snake, dir, next, food, score, alive = false, timer = null, best = +(localStorage.getItem('studio-cable') || 0);
    const bestEl = body.querySelector('.best'), scoreEl = body.querySelector('.score'), msg = body.querySelector('.msg');
    const showBest = () => { bestEl.textContent = best ? `Best: ${best}` : ''; };
    showBest();
    function place() { do { food = [Math.floor(Math.random() * C), Math.floor(Math.random() * Rr)]; } while (snake.some((s) => s[0] === food[0] && s[1] === food[1])); }
    function reset() { snake = [[5, 7], [4, 7], [3, 7]]; dir = [1, 0]; next = [1, 0]; score = 0; place(); scoreEl.textContent = 'Plugged in: 0'; }
    function draw() {
      const w = cv.width, h = cv.height, s = Math.min(w / C, h / Rr), ox = (w - s * C) / 2, oy = (h - s * Rr) / 2;
      g.fillStyle = '#1a1d22'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#20242b';
      for (let x = 0; x < C; x++) for (let y = 0; y < Rr; y++) if ((x + y) % 2 === 0) g.fillRect(ox + x * s, oy + y * s, s, s);
      // the socket
      g.fillStyle = '#e9a54c'; g.beginPath(); g.arc(ox + (food[0] + 0.5) * s, oy + (food[1] + 0.5) * s, s * 0.38, 0, 7); g.fill();
      g.fillStyle = '#1a1d22'; g.beginPath(); g.arc(ox + (food[0] + 0.5) * s, oy + (food[1] + 0.5) * s, s * 0.14, 0, 7); g.fill();
      // the cable: a thick rounded line, the plug at its head
      g.strokeStyle = '#5fbf77'; g.lineWidth = s * 0.5; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); snake.forEach((p, i) => { const X = ox + (p[0] + 0.5) * s, Y = oy + (p[1] + 0.5) * s; if (i === 0) g.moveTo(X, Y); else g.lineTo(X, Y); }); g.stroke();
      const hd = snake[0]; g.fillStyle = '#c8d0d8'; g.fillRect(ox + (hd[0] + 0.2) * s, oy + (hd[1] + 0.2) * s, s * 0.6, s * 0.6);
    }
    function fit() { const r = cv.getBoundingClientRect(); cv.width = Math.max(10, Math.round(r.width)); cv.height = Math.max(10, Math.round(r.height)); if (snake) draw(); }
    function step() {
      dir = next;
      const h = [(snake[0][0] + dir[0] + C) % C, (snake[0][1] + dir[1] + Rr) % Rr];
      if (snake.some((s) => s[0] === h[0] && s[1] === h[1])) {
        alive = false; os.sound.play('lose');
        if (score > best) { best = score; localStorage.setItem('studio-cable', best); showBest(); }
        msg.innerHTML = `Tangled after ${score}. <button class="small go">Again</button>`; msg.hidden = false; msg.querySelector('.go').addEventListener('click', start);
        draw(); return;
      }
      snake.unshift(h);
      if (h[0] === food[0] && h[1] === food[1]) { score++; scoreEl.textContent = 'Plugged in: ' + score; os.sound.play('eat'); place(); } else snake.pop();
      draw();
      timer = setTimeout(step, Math.max(70, 150 - score * 4));
    }
    function start() { clearTimeout(timer); reset(); alive = true; msg.hidden = true; fit(); step(); cv.focus?.(); }
    const turn = (d) => { const m = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[d]; if (m && (m[0] !== -dir[0] || m[1] !== -dir[1])) next = m; };
    const onKey = (e) => {
      if (!body.isConnected || !body.closest('.win').classList.contains('front')) return;
      const d = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' }[e.key];
      if (d && alive) { e.preventDefault(); turn(d); } else if ((e.key === ' ' || e.key === 'Enter') && !alive) { e.preventDefault(); start(); }
    };
    addEventListener('keydown', onKey);
    let t0 = null;
    cv.addEventListener('pointerdown', (e) => { t0 = [e.clientX, e.clientY]; });
    cv.addEventListener('pointerup', (e) => { if (!t0) return; const dx = e.clientX - t0[0], dy = e.clientY - t0[1]; if (Math.hypot(dx, dy) > 20) turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')); t0 = null; });
    body.querySelectorAll('.arrows button').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); turn(b.dataset.d); }));
    body.querySelector('.go').addEventListener('click', start);
    reset();
    requestAnimationFrame(fit);
    return { onResize: fit, onClose: () => { clearTimeout(timer); removeEventListener('keydown', onKey); }, paintThumb: (gg, x, y, w, h) => gg.drawImage(cv, x, y + 20, w, h - 20) };
  },
};

// ------------------------------------------------------------------ videos
const videos = {
  title: 'Videos', colour: '#5aa6e0', size: [640, 470], min: [300, 300],
  icon: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z" fill="#fff"/>'),
  create(body) {
    body.classList.add('videos');
    body.innerHTML = `<p class="lead">Each build, to watch and play with. They open in a new tab.</p><ul>${WORKS.map((w) => `
      <li><a href="${w.href}" target="_blank" rel="noopener"><img src="${w.href}share/og.jpg" alt="" loading="lazy" width="160" height="84"><span><b>${esc(w.title)}</b><small>${esc(w.text)}</small></span></a></li>`).join('')}</ul>`;
    const thumbs = [...body.querySelectorAll('img')];
    return {
      paintThumb(g, x, y, w, h) {
        thumbs.slice(0, 4).forEach((im, i) => { if (im.complete && im.naturalWidth) g.drawImage(im, x + 10, y + 10 + i * (h - 20) / 4, (w - 20) * 0.35, (h - 20) / 4 - 6); });
      },
    };
  },
};

// ------------------------------------------------------------------ settings
const settings = {
  title: 'Settings', colour: '#6f7480', size: [480, 430], min: [300, 320],
  icon: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>'),
  create(body, os) {
    body.classList.add('settings');
    const ids = Object.keys(WALLPAPERS);
    body.innerHTML = `<h3>Wallpaper</h3><div class="walls">${ids.map((id) => `<button class="wp" data-id="${id}" aria-label="${WALLPAPERS[id].name}"><canvas width="160" height="90"></canvas><span>${WALLPAPERS[id].name}</span></button>`).join('')}</div>
      <p class="hint">Or draw one in Paint and press "Make it the wallpaper".</p>
      <h3>Accent</h3><div class="accents">${['#e9a54c', '#d2644e', '#5fbf77', '#5aa6e0', '#9b7be0'].map((c) => `<button class="ac" data-c="${c}" style="background:${c}" aria-label="Accent ${c}"></button>`).join('')}</div>
      <h3>Sound</h3><button class="small snd">${os.sound.on ? 'Turn sound off' : 'Enable sound'}</button>
      <h3>Room</h3><button class="small out">Back to the studio</button>`;
    body.querySelectorAll('.wp').forEach((b) => {
      paintWallpaper(b.querySelector('canvas').getContext('2d'), b.dataset.id, 160, 90);
      b.classList.toggle('on', os.wallpaper === b.dataset.id);
      b.addEventListener('click', () => { os.setWallpaper(b.dataset.id); body.querySelectorAll('.wp').forEach((x) => x.classList.toggle('on', x === b)); });
    });
    body.querySelectorAll('.ac').forEach((b) => b.addEventListener('click', () => os.setAccent(b.dataset.c)));
    const snd = body.querySelector('.snd');
    snd.addEventListener('click', () => { os.toggleSound(); });
    body.querySelector('.out').addEventListener('click', () => os.leave());
    return { onSound: (on) => { snd.textContent = on ? 'Turn sound off' : 'Enable sound'; } };
  },
};

export const APPS = { notes, terminal, sheets, paint, drums, game, videos, settings };
