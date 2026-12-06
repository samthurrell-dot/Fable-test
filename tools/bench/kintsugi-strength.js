// Build 03: does a careful mend hold better? Breaks a bowl, mends it at a given strength, breaks it
// again somewhere else, and counts how much of the old gold seam opens again. Twelve bowls per
// strength. Paste into the page from the build folder (it imports ./engine/bowl.js).
(async () => {
  const B = await import('./engine/bowl.js');
  const out = [];
  for (const strength of [0.15, 0.35, 0.5, 0.75, 1.0]) {
    let old = 0, opened = 0;
    for (let k = 0; k < 12; k++) {
      const bowl = B.createBowl({ seed: 40 + k });
      const r = B.rng(k * 97 + 5);
      const hit1 = B.nodeIndex(Math.floor(r() * B.NT), Math.floor(B.NV * (0.6 + 0.3 * r())));
      const fr1 = B.fracture(bowl, hit1, k * 7 + 1);
      B.mend(bowl, fr1, B.goldTimes(bowl, fr1), strength);
      // the second blow, half way round
      const i2 = (hit1 % B.NT + B.NT / 2 + Math.floor(r() * 30)) % B.NT;
      const fr2 = B.fracture(bowl, B.nodeIndex(i2, Math.floor(B.NV * (0.6 + 0.3 * r()))), k * 7 + 2);
      for (let e = 0; e < bowl.nCell * 2; e++) {
        if (Number.isNaN(bowl.seamT[e])) continue;
        old++;
        if (fr2.walls[e] === 2) opened++;
      }
    }
    out.push({ strength, oldSeamEdges: old, openedAgain: opened, share: +(opened / old).toFixed(3) });
  }
  return JSON.stringify(out);
})()
