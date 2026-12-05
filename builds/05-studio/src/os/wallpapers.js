// src/os/wallpapers.js
// Desktop pictures painted in code (Canvas 2D), so the OS and the monitor in the room match.
export const WALLPAPERS = {
  dusk: { name: 'Dusk over the lake' },
  paper: { name: 'Cut paper' },
  grid: { name: 'Night grid' },
  stars: { name: 'Stars' },
};

function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

export function paintWallpaper(g, id, W, H) {
  const r = rng(11);
  if (id === 'dusk') {
    // the view from the studio's window: sky, layered hills, the lake mirroring it
    const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, '#1d2350'); sky.addColorStop(0.45, '#6a4a78'); sky.addColorStop(0.8, '#e0805a'); sky.addColorStop(1, '#f6b36d');
    g.fillStyle = sky; g.fillRect(0, 0, W, H * 0.62);
    const sun = g.createRadialGradient(W * 0.68, H * 0.62, 0, W * 0.68, H * 0.62, W * 0.35);
    sun.addColorStop(0, 'rgba(255,200,120,0.8)'); sun.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = sun; g.fillRect(0, 0, W, H * 0.62);
    const ridge = (base, amp, col, seed) => {
      const rr = rng(seed);
      g.fillStyle = col; g.beginPath(); g.moveTo(0, H * 0.62);
      let y = base;
      for (let x = 0; x <= W; x += W / 40) { y += (rr() - 0.5) * amp; y = Math.max(base - amp * 2, Math.min(base + amp, y)); g.lineTo(x, H * y); }
      g.lineTo(W, H * 0.62); g.closePath(); g.fill();
    };
    ridge(0.52, 0.02, '#5c4a74', 3); ridge(0.57, 0.025, '#2e2a45', 9);
    const lake = g.createLinearGradient(0, H * 0.62, 0, H);
    lake.addColorStop(0, '#c9755a'); lake.addColorStop(0.3, '#5b4370'); lake.addColorStop(1, '#141832');
    g.fillStyle = lake; g.fillRect(0, H * 0.62, W, H * 0.38);
    g.globalAlpha = 0.35;
    for (let k = 0; k < 70; k++) { g.fillStyle = r() < 0.5 ? '#f6b36d' : '#2a2a48'; const y = H * (0.63 + r() * 0.35); g.fillRect(r() * W, y, 30 + r() * 160, 1.5 + (y / H - 0.6) * 4); }
    g.globalAlpha = 1;
  } else if (id === 'paper') {
    g.fillStyle = '#efe7d8'; g.fillRect(0, 0, W, H);
    const cols = ['#e9a54c', '#d2644e', '#3f6f74', '#24343c', '#c9b48e'];
    for (let k = 0; k < 9; k++) {
      g.fillStyle = cols[k % cols.length];
      g.shadowColor = 'rgba(0,0,0,0.18)'; g.shadowBlur = 18; g.shadowOffsetY = 6;
      g.beginPath();
      const cx = r() * W, cy = r() * H, rad = 80 + r() * 260;
      if (k % 3 === 0) g.arc(cx, cy, rad, 0, Math.PI * 2);
      else { g.moveTo(cx, cy - rad); g.quadraticCurveTo(cx + rad * 1.3, cy, cx, cy + rad); g.quadraticCurveTo(cx - rad * 0.6, cy, cx, cy - rad); }
      g.fill();
    }
    g.shadowColor = 'transparent';
  } else if (id === 'grid') {
    const bg = g.createRadialGradient(W * 0.5, H * 0.55, 0, W * 0.5, H * 0.55, W * 0.7);
    bg.addColorStop(0, '#22304a'); bg.addColorStop(1, '#0b0e16');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(120,170,255,0.12)'; g.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const glow = g.createRadialGradient(W * 0.3, H * 0.35, 0, W * 0.3, H * 0.35, 380);
    glow.addColorStop(0, 'rgba(233,165,76,0.35)'); glow.addColorStop(1, 'rgba(233,165,76,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
  } else {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#05060f'); bg.addColorStop(1, '#1a1838');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 900; k++) { const b = r(); g.fillStyle = `rgba(255,255,255,${0.2 + b * 0.8})`; const s = b > 0.97 ? 2.2 : 1.1; g.fillRect(r() * W, r() * H, s, s); }
    const band = g.createLinearGradient(0, H, W, 0);
    band.addColorStop(0.3, 'rgba(160,140,255,0)'); band.addColorStop(0.5, 'rgba(160,140,255,0.12)'); band.addColorStop(0.7, 'rgba(160,140,255,0)');
    g.fillStyle = band; g.fillRect(0, 0, W, H);
  }
}
