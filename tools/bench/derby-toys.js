// Build 01: how each toy does, over eight bots-only races. Per toy: finish times, wins, time spent
// on the sugar, time from the foot of the books to the far side, perfect winds and rescues.
// Paste into the page from the build folder (it imports ./src/*.js).
(async () => {
  const { createRace } = await import('./src/race.js');
  const { buildToys } = await import('./src/toys.js');
  const toys = buildToys();
  const out = toys.map((t) => ({ toy: t.id, times: [], wins: 0, sugar: 0, books: [], perfect: 0, hands: 0 }));
  for (let seed = 1; seed <= 8; seed++) {
    const r = createRace(toys, { seed });
    const enter = [null, null, null, null];
    for (let t = 0; t < 160; t += 1 / 60) {
      r.step(1 / 60);
      for (const e of r.events.splice(0)) {
        if (e.type === 'perfect') out[e.racer].perfect++;
        if (e.type === 'hand') out[e.racer].hands++;
      }
      r.racers.forEach((x, i) => {
        if (x.groundTag === 'sugar') out[i].sugar += 1 / 60;
        const px = x.body.pos[0], pz = x.body.pos[2];
        if (pz < -0.3 && px > 0.12 && px < 0.2 && enter[i] == null) enter[i] = t;
        if (pz < -0.3 && px > 0.8 && enter[i] != null) { out[i].books.push(t - enter[i]); enter[i] = null; }
        if (pz > -0.3) enter[i] = null;
      });
      if (r.finishOrder.length === 4) break;
    }
    r.racers.forEach((x, i) => out[i].times.push(x.finished ? +x.finishTime.toFixed(1) : 999));
    out[r.finishOrder[0]].wins++;
  }
  const avg = (a) => a.length ? +(a.reduce((p, q) => p + q, 0) / a.length).toFixed(2) : null;
  return JSON.stringify(out.map((o) => ({ toy: o.toy, wins: o.wins, mean: avg(o.times), times: o.times.join(' '), sugarPerLap: +(o.sugar / 24).toFixed(2), books: avg(o.books), perfect: o.perfect, hands: o.hands })), null, 1);
})()
