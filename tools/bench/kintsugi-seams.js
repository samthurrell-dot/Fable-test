(() => { const st = __k.st; if (!st.seams) return 'no seams, phase ' + st.phase; const L = __k.cycle.LIFT;
  // brush half of the seams that face the camera, through the real brush call
  let n = 0; st.seams.forEach((s, i) => { if (i % 2 === 0) { if (__k.cycle.brush(s.o)) n++; } });
  return 'brushed ' + n + ' dabs ' + st.dabs.length + ' seams ' + st.seams.length; })()
