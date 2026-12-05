(() => { const st = __k.st; const out = []; if (!st.meshes) return 'phase ' + st.phase;
  for (let i = 0; i < st.meshes.length; i++) { if (st.lost.has(i)) continue; out.push(__scr([st.poses[i*7], st.poses[i*7+1], st.poses[i*7+2]])); }
  return st.phase + ' hands ' + st.hands + ' n ' + st.meshes.length + ' lost ' + st.lost.size + ' ' + JSON.stringify(out); })()
