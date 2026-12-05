(async () => {
  const { createRace } = await import('./src/race.js');
  const { FEATURES, LINE } = await import('./src/course.js');
  const { buildToys } = await import('./src/toys.js'); const toys = buildToys();
  const near = (s) => { let best = '', bd = 1e9; for (const f of FEATURES) { let d = ((s - f.s) % LINE.L + LINE.L) % LINE.L; if (d > LINE.L/2) d -= LINE.L; if (Math.abs(d) < bd) { bd = Math.abs(d); best = f.name + (d >= 0 ? '+' : '') + d.toFixed(2); } } return best; };
  const out = { hands: [], times: [], stall: [0,0,0,0] };
  for (let seed = 1; seed <= 6; seed++) {
    const r = createRace(toys, { seed });
    let t = 0;
    for (; t < 160; t += 1/60) {
      r.step(1/60);
      for (const e of r.events.splice(0)) if (e.type === 'handAt') out.hands.push(`${seed} ${toys[e.racer].id} ${e.why} ${near(e.s)} (${e.x.toFixed(2)},${e.z.toFixed(2)}) ${e.tag}`);
      r.racers.forEach((x, i) => { if (x.running && Math.hypot(x.body.v[0], x.body.v[2]) < 0.03) out.stall[i] += 1/60; });
      if (r.finishOrder.length === 4) break;
    }
    out.times.push(seed + ': ' + r.racers.map((x) => toys[x.index].id + ' ' + (x.finished ? x.finishTime.toFixed(1) : 'DNF ' + x.progress.toFixed(2))).join(', '));
  }
  out.stall = out.stall.map((v) => v.toFixed(1));
  return JSON.stringify(out, null, 1);
})()
