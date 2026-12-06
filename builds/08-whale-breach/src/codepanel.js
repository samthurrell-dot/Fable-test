// src/codepanel.js
// @scene page
// The code beside the film: the real source files of this page, fetched as text, with line
// numbers and a running count. It follows the shot: each part of the film scrolls the panel to
// the code that makes it (marked in the files with "@scene <name>") and lights those lines.
export const FILES = ['src/timeline.js', 'src/whale.js', 'src/spray.js', 'src/shaders.js', 'src/main.js', 'src/codepanel.js', 'src/sound.js', 'engine/post.js', 'engine/glkit.js', 'engine/mat4.js'];
// which part of the code goes with which stretch of the shot
const CUES = [[0, 'light'], [1.6, 'timeline'], [2.15, 'whale'], [4.1, 'spray'], [6.4, 'light'], [8.6, 'page']];

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// a light touch of colour: comments, strings, numbers, a few keywords
function paint(line) {
  const cm = line.indexOf('//');
  let code = cm >= 0 ? line.slice(0, cm) : line, comment = cm >= 0 ? line.slice(cm) : '';
  code = esc(code)
    .replace(/\b(const|let|function|return|if|else|for|export|import|from|new|while|vec2|vec3|vec4|float|int|mat3|mat4|uniform|in|out|void)\b/g, '<b>$1</b>')
    .replace(/(\b\d+\.?\d*\b)/g, '<i>$1</i>');
  return code + (comment ? `<em>${esc(comment)}</em>` : '');
}

export async function createCodePanel(el, base) {
  const texts = await Promise.all(FILES.map((f) => fetch(base + f).then((r) => (r.ok ? r.text() : '')).catch(() => '')));
  const list = el.querySelector('.lines'), count = el.querySelector('.count'), file = el.querySelector('.file');
  const rows = [], sections = {};
  let n = 0;
  texts.forEach((txt, k) => {
    const lines = txt.replace(/\r/g, '').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    rows.push(`<div class="fh">${FILES[k]}</div>`);
    lines.forEach((ln) => {
      n++;
      const m = ln.match(/@scene (\w+)/);
      if (m && !sections[m[1]]) sections[m[1]] = { row: rows.length, file: FILES[k] };
      rows.push(`<div class="ln" data-f="${k}"><span>${n}</span>${paint(ln) || ' '}</div>`);
    });
  });
  list.innerHTML = rows.join('');
  count.textContent = `${n.toLocaleString('en-GB')} lines`;
  const rowEls = list.children;
  let y = 0, lit = null;
  function rowTop(i) { return rowEls[Math.min(i, rowEls.length - 1)].offsetTop; }
  return {
    lines: n,
    // follow the shot: scroll to the code for this moment, a little further down as the cue runs on
    update(t, dt) {
      let cue = CUES[0], next = SHOT_END;
      for (let i = 0; i < CUES.length; i++) if (t >= CUES[i][0]) { cue = CUES[i]; next = CUES[i + 1] ? CUES[i + 1][0] : SHOT_END; }
      const sec = sections[cue[1]];
      if (!sec) return;
      const f = (t - cue[0]) / Math.max(0.1, next - cue[0]);
      const target = rowTop(sec.row) - 40 + f * 28 * 17;
      y += (target - y) * (1 - Math.exp(-dt * 4));
      list.style.transform = `translateY(${-y.toFixed(1)}px)`;
      if (lit !== cue[1]) {
        lit = cue[1];
        for (const r of list.querySelectorAll('.lit')) r.classList.remove('lit');
        for (let i = sec.row; i < Math.min(rowEls.length, sec.row + 30); i++) rowEls[i].classList.add('lit');
        file.textContent = sec.file;
      }
    },
  };
}
const SHOT_END = 10;
