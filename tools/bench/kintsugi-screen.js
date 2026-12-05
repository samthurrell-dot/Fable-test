(() => { const k = __k, c = k.cam, M = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let m = 0; m < 4; m++) o[j * 4 + i] += a[m * 4 + i] * b[j * 4 + m]; return o; };
  const vp = M(c.proj, c.view), W = innerWidth, H = innerHeight;
  window.__scr = (p) => { const cx = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], cy = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], cw = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; return [Math.round((cx / cw * 0.5 + 0.5) * W), Math.round((0.5 - cy / cw * 0.5) * H)]; };
  const b = k.st.bowl, n = k.B.nodeIndex(Math.round(k.B.NT * 0.25), Math.round(k.B.NV * 0.7));
  return JSON.stringify(__scr(k.B.outerPoint(b, n))); })()
