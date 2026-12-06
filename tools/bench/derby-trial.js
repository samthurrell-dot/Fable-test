// Build 01: play a whole time trial through the real game loop, as a player would: hold to wind
// until the needle is in the gold band, let go, wind again when the spring runs low. Reports perfect
// winds, the finish time, what the result card says and whether a ghost was saved.
// Needs the page loaded with the table ready. Pass the toy with window.__trialToy (default 0).
(async () => {
  const sel = window.__trialToy || 0;
  for (let i = 0; i < sel; i++) document.getElementById('next').click();
  document.getElementById(window.__trialMode === 'race' ? 'go' : 'trial').click();
  const race = __race(), p = race.racers[sel];
  let holding = false, steps = 0;
  const log = [];
  const stopAt = window.__trialStop || 1e9;   // stop early (seconds of race time) to look at the run
  while (!document.body.classList.contains('results') && steps < 60 * 150 && !(race.phase === 'race' && race.time - race.startTime > stopAt)) {
    if (!holding && (p.wind < 0.18) && !p.finished) holding = true;
    if (holding && p.wind >= (window.__windTo || 0.94)) holding = false;
    race.setHold(sel, holding);
    __pump(1 / 60); steps++;
    if (steps % 600 === 0) log.push(document.getElementById('status').textContent);
    if (document.getElementById('toast').textContent === 'Perfect wind!' && !window.__sawPerfect) { window.__sawPerfect = 1; }
  }
  return JSON.stringify({ solo: race.solo, active: race.active.length, finished: p.finished, time: p.finishTime && +p.finishTime.toFixed(2), sawPerfect: !!window.__sawPerfect,
    card: document.getElementById('order').textContent, best: document.getElementById('best').textContent,
    statusNow: document.getElementById('status').textContent, ghost: !!localStorage.getItem('windup-derby-ghost-' + p.toy.id), status: log });
})()
