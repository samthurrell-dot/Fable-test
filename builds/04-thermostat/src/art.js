// src/art.js
// Every segment of the thermostat's LCD, drawn in code in a 1000 x 1000 square (the round glass
// is the circle of radius 500 round the middle; the picture keeps inside radius 470).
// Rules of the medium kept here:
//   - a segment is one flat dark shape in one fixed place; it is on or off, nothing between;
//   - shapes are bold and simple, lines about 6-9 units, round ends, gaps of 4+ units between
//     parts of a figure (the cut lines you see in real LCD art);
//   - motion is a figure drawn again in the next place, never moved.
// Segment names are used by src/world.js.

const segs = [];
const S = (name, draw) => { segs.push({ name, draw }); };
const rad = (a) => (a * Math.PI) / 180;
const TAU = Math.PI * 2;

// ---- shared shapes

function wedge(cx, cy, r1, r2, a0, a1, n = 6) {
  const p = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; p.push(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); }
  for (let i = n; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / n; p.push(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); }
  return p;
}
// a cloud as an outline: the union of bumps, with the same union shrunk cut out of it
function cloud(d, x, y, w, line = 6) {
  const bumps = [[-0.28, 0.02, 0.16], [-0.05, -0.08, 0.24], [0.24, 0.02, 0.16], [0.08, -0.02, 0.18]];
  const shape = (inset) => {
    for (const [bx, by, br] of bumps) d.circle(x + bx * w, y + by * w, br * w - inset);
    d.rect(x - 0.28 * w, y + 0.02 * w, 0.52 * w, 0.16 * w - inset);
  };
  shape(0);
  d.cut(() => shape(line));
}
function flake(d, x, y, r) {
  for (let k = 0; k < 3; k++) {
    const a = rad(90 + k * 60), c = Math.cos(a) * r, s = Math.sin(a) * r;
    d.line([x - c, y - s, x + c, y + s], 4.2);
    for (const sg of [-1, 1]) {
      const bx = x + sg * c * 0.58, by = y + sg * s * 0.58;
      const b1 = a + rad(sg * 40), b2 = a - rad(sg * 40);
      d.line([bx + Math.cos(b1) * r * 0.32 * sg, by + Math.sin(b1) * r * 0.32 * sg, bx, by, bx + Math.cos(b2) * r * 0.32 * sg, by + Math.sin(b2) * r * 0.32 * sg], 3.4);
    }
  }
}
function drops(d, x0, y0, cols, rows, dx, dy, len) {
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = x0 + i * dx + (j % 2) * dx * 0.5, y = y0 + j * dy;
    d.line([x, y, x - len * 0.3, y + len], 5);
  }
}
// a flying bird: wings up or down
function flier(d, x, y, s, up) {
  if (up) d.spath(`M${x - 16 * s} ${y + 2 * s} Q${x - 8 * s} ${y - 12 * s} ${x} ${y} Q${x + 8 * s} ${y - 12 * s} ${x + 16 * s} ${y + 2 * s}`, 5.5 * Math.max(0.8, s));
  else d.spath(`M${x - 16 * s} ${y - 6 * s} Q${x - 8 * s} ${y + 6 * s} ${x} ${y} Q${x + 8 * s} ${y + 6 * s} ${x + 16 * s} ${y - 6 * s}`, 5.5 * Math.max(0.8, s));
}
// a small sitting bird facing right
function perchBird(d, x, y) {
  d.ellipse(x, y - 9, 13, 9, -0.15);
  d.circle(x + 12, y - 20, 7);
  d.poly([x + 18, y - 22, x + 27, y - 19, x + 18, y - 17]);
  d.poly([x - 11, y - 12, x - 24, y - 4, x - 10, y - 4]);
  d.cut(() => { d.circle(x + 13, y - 21, 1.8); d.line([x - 6, y - 10, x + 4, y - 6], 2.4); });
  d.line([x - 2, y - 1, x - 3, y + 4], 3); d.line([x + 4, y - 1, x + 5, y + 4], 3);
}
function smallFish(d, x, y, s, rot) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  const P = (px, py) => [x + (px * c - py * sn) * s, y + (px * sn + py * c) * s];
  d.poly([...P(-12, 0), ...P(-2, -7), ...P(9, -5), ...P(14, 0), ...P(9, 5), ...P(-2, 7)]);
  d.poly([...P(-14, 0), ...P(-22, -7), ...P(-21, 7)]);
  d.cut(() => { const [ex, ey] = P(8, -1.5); d.circle(ex, ey, 1.8 * s); const g = [...P(2, -5), ...P(0, 0), ...P(2, 5)]; d.line(g, 2 * s); });
}

// ---- the dial: a 270 degree bar of 40 steps round the edge
const GAUGE0 = 135, GAUGE_SWEEP = 270;
export const GAUGE = { start: GAUGE0, sweep: GAUGE_SWEEP };
for (let i = 0; i < 40; i++) {
  const step = GAUGE_SWEEP / 40;
  const a0 = rad(GAUGE0 + i * step + 0.9), a1 = rad(GAUGE0 + (i + 1) * step - 0.9);
  const big = (i + 1) % 5 === 0;
  S('gauge-' + (i + 1), (d) => d.poly(wedge(500, 500, 438, big ? 470 : 459, a0, a1, 3)));
}

// ---- seven-segment digits
const DIG = { W: 66, H: 118, t: 14, gap: 3.2, slant: 0.1 };
function sevenSeg(prefix, x0, y0) {
  const { W, H, t, gap, slant } = DIG, h = t / 2;
  const sl = (p) => p.map((v, i) => (i % 2 === 0 ? v + slant * (y0 + H - p[i + 1]) : v));
  const hor = (yc) => sl([x0 + h + gap, yc, x0 + t + gap, yc - h, x0 + W - t - gap, yc - h, x0 + W - h - gap, yc, x0 + W - t - gap, yc + h, x0 + t + gap, yc + h]);
  const ver = (xc, ya, yb) => sl([xc, ya + gap, xc + h, ya + h + gap, xc + h, yb - h - gap, xc, yb - gap, xc - h, yb - h - gap, xc - h, ya + h + gap]);
  const m = y0 + H / 2;
  const parts = {
    a: hor(y0 + h), g: hor(m), d: hor(y0 + H - h),
    f: ver(x0 + h, y0 + h, m), b: ver(x0 + W - h, y0 + h, m),
    e: ver(x0 + h, m, y0 + H - h), c: ver(x0 + W - h, m, y0 + H - h),
  };
  for (const k of 'abcdefg') S(`${prefix}-${k}`, (d) => d.poly(parts[k]));
}
sevenSeg('d1', 402, 784);
sevenSeg('d2', 484, 784);
export const DIGIT_PARTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
S('degc', (d) => { d.ring(574, 798, 8, 5); d.ring(604, 832, 21, 9, rad(40), rad(320)); });
S('label-set', (d) => d.text('SET', 318, 878, 30));
S('label-auto', (d) => d.text('AUTO', 682, 878, 30));
S('icon-frost', (d) => flake(d, 352, 818, 17));
S('icon-sun', (d) => {
  d.circle(650, 818, 9);
  for (let k = 0; k < 8; k++) { const a = rad(k * 45); d.line([650 + Math.cos(a) * 14, 818 + Math.sin(a) * 14, 650 + Math.cos(a) * 20, 818 + Math.sin(a) * 20], 4); }
});

// ---- the ground: one line, broken where things in front cross it
const GY = 604;
S('ground-1', (d) => d.line([96, GY, 184, GY], 6));
S('ground-1b', (d) => d.line([272, GY, 274, GY], 6));
S('ground-2', (d) => d.line([284, GY, 713, GY], 6));
S('ground-3', (d) => d.line([757, GY, 806, GY], 6));
S('ground-4', (d) => d.line([812, GY, 904, GY], 6));

// ---- the hill at the back
const HILL = [360, 596, 495, 414, 630, 596];
const hillAt = (t) => {
  const u = 1 - t;
  return [u * u * HILL[0] + 2 * u * t * HILL[2] + t * t * HILL[4], u * u * HILL[1] + 2 * u * t * HILL[3] + t * t * HILL[5]];
};
S('hill', (d) => d.spath(`M${HILL[0]} ${HILL[1]} Q${HILL[2]} ${HILL[3]} ${HILL[4]} ${HILL[5]}`, 7));
S('hill-snow', (d) => {
  // a cap under the hill line, with a jagged lower edge
  const top = [], bot = [];
  for (let i = 0; i <= 12; i++) {
    const t = 0.3 + (0.4 * i) / 12, [x, y] = hillAt(t);
    top.push(x, y + 9);
  }
  for (let i = 12; i >= 0; i--) {
    const t = 0.3 + (0.4 * i) / 12, [x, y] = hillAt(t);
    const zig = i % 2 ? 16 : 26;
    bot.push(x, Math.min(y + 9 + zig + Math.abs(i - 6) * 0.6, 588));
  }
  d.poly([...top, ...bot]);
});

// ---- the house
S('house-walls', (d) => d.line([150, 489, 150, 594, 300, 594, 300, 489], 7));
S('house-roof', (d) => d.poly([118, 480, 225, 404, 332, 480]));
S('house-chimney', (d) => d.poly([262, 410, 285, 410, 285, 444, 262, 428]));
S('house-door', (d) => { d.rect(209, 540, 32, 50); d.cut(() => d.circle(234, 566, 3)); });
S('house-windows', (d) => {
  for (const x of [162, 255]) { d.line([x, 506, x + 33, 506, x + 33, 532, x, 532, x, 506], 5); d.line([x + 16.5, 506, x + 16.5, 532], 4); }
});
S('house-curtains', (d) => {
  for (const x of [162, 255]) {
    d.poly([x + 5, 511, x + 12, 511, x + 9, 528, x + 5, 528]);
    d.poly([x + 21, 511, x + 28, 511, x + 28, 528, x + 24, 528]);
  }
});
S('roof-snow', (d) => {
  // lumps on the roof slopes, kept clear of the ridge (a bird sits there in summer)
  const lumps = (x0, y0, x1, y1, n) => {
    const p = [];
    let nx = -(y1 - y0), ny = x1 - x0; if (ny > 0) { nx = -nx; ny = -ny; } const nl = Math.hypot(nx, ny), ux = -nx / nl, uy = -ny / nl;
    for (let i = 0; i <= n; i++) { const t = i / n; p.push(x0 + (x1 - x0) * t - ux * 6, y0 + (y1 - y0) * t - uy * 6); }
    for (let i = n; i >= 0; i--) { const t = i / n, h = 12 + (i % 2 ? 5 : 0); p.push(x0 + (x1 - x0) * t - ux * h, y0 + (y1 - y0) * t - uy * h); }
    return p;
  };
  d.poly(lumps(125, 475, 195, 425, 6).map((v, i) => (i % 2 ? v : v)));
  d.poly(lumps(325, 475, 290, 450, 3).map((v) => v));
});
const SMOKE = [[296, 392, 8], [309, 364, 11], [324, 330, 14]];
SMOKE.forEach(([x, y, r], i) => S('smoke-' + (i + 1), (d) => { d.circle(x, y, r); d.cut(() => d.circle(x + r * 0.3, y - r * 0.3, r * 0.45)); }));
const ICICLES = [124, 139, 311, 326];
ICICLES.forEach((x, i) => {
  S('icicle-' + (i + 1), (d) => d.poly([x - 5, 486, x + 5, 486, x, 503]));
  S('icicle-long-' + (i + 1), (d) => d.poly([x - 2.6, 508, x + 2.6, 508, x, 526]));
});
S('drip-1', (d) => { d.circle(139, 536, 3.6); d.poly([135.6, 535, 139, 528, 142.4, 535]); });
S('drip-2', (d) => { d.circle(311, 548, 3.6); d.poly([307.6, 547, 311, 540, 314.4, 547]); });

// ---- birds on perches: the chimney, the roof ridge, the hilltop
S('bird-chimney', (d) => perchBird(d, 271, 403));
S('bird-roof', (d) => perchBird(d, 222, 397));
S('bird-hill', (d) => perchBird(d, 493, 497));

// ---- the sky
S('cloud-snow', (d) => cloud(d, 300, 205, 104));
S('cloud-rain', (d) => cloud(d, 410, 192, 100));
S('cloud-storm', (d) => cloud(d, 716, 230, 100));
S('rain-a', (d) => drops(d, 382, 228, 4, 2, 22, 34, 16));
S('rain-b', (d) => drops(d, 393, 245, 3, 2, 22, 34, 16));
S('rain-storm', (d) => drops(d, 726, 262, 3, 1, 18, 0, 22));
S('lightning', (d) => d.poly([694, 258, 707, 258, 697, 280, 709, 280, 682, 320, 690, 290, 680, 290]));
// sun
const SUN = [565, 205];
S('sun', (d) => {
  d.ring(SUN[0], SUN[1], 27, 7);
  d.ring(SUN[0], SUN[1] + 2, 12, 4.5, rad(25), rad(155));
});
S('sun-eyes', (d) => { d.circle(SUN[0] - 8, SUN[1] - 7, 3.2); d.circle(SUN[0] + 8, SUN[1] - 7, 3.2); });
S('sun-shades', (d) => {
  d.poly([SUN[0] - 19, SUN[1] - 13, SUN[0] - 3, SUN[1] - 13, SUN[0] - 5, SUN[1] - 2, SUN[0] - 16, SUN[1] - 2]);
  d.poly([SUN[0] + 3, SUN[1] - 13, SUN[0] + 19, SUN[1] - 13, SUN[0] + 16, SUN[1] - 2, SUN[0] + 5, SUN[1] - 2]);
  d.cut(() => { d.circle(SUN[0] - 8, SUN[1] - 7, 4.6); d.circle(SUN[0] + 8, SUN[1] - 7, 4.6); });
});
const rays = (d, a0, r0, r1, w) => { for (let k = 0; k < 8; k++) { const a = rad(a0 + k * 45); d.line([SUN[0] + Math.cos(a) * r0, SUN[1] + Math.sin(a) * r0, SUN[0] + Math.cos(a) * r1, SUN[1] + Math.sin(a) * r1], w); } };
S('rays-a', (d) => rays(d, 0, 40, 55, 7));
S('rays-b', (d) => rays(d, 22.5, 40, 63, 6));
S('rays-c', (d) => { for (let k = 0; k < 8; k++) { const a = rad(k * 45); d.circle(SUN[0] + Math.cos(a) * 71, SUN[1] + Math.sin(a) * 71, 4.5); } });
// geese, swallows
S('geese-1', (d) => { flier(d, 330, 145, 0.8, true); flier(d, 352, 132, 0.7, true); flier(d, 352, 158, 0.7, true); });
S('geese-2', (d) => { flier(d, 410, 132, 0.8, false); flier(d, 432, 119, 0.7, false); flier(d, 432, 145, 0.7, false); });
S('swallow-1', (d) => flier(d, 360, 332, 1, true));
S('swallow-2', (d) => flier(d, 440, 306, 1, false));
S('swallow-3', (d) => flier(d, 512, 338, 1, true));
// snowflakes, in two sets that take turns (the snow falls)
export const FLAKES = [[205, 365], [150, 400], [250, 300], [330, 255], [470, 255], [415, 380], [500, 395], [595, 320],
  [560, 395], [800, 300], [850, 380], [780, 186], [880, 340], [380, 420], [220, 240], [640, 280]];
FLAKES.forEach(([x, y], i) => S('flake-' + (i + 1), (d) => flake(d, x, y + (i % 2 ? 6 : -6), i % 3 === 0 ? 12 : 10)));
// rainbow and balloon (secrets)
S('rainbow', (d) => { for (const r of [140, 155, 170]) d.ring(495, 600, r, 6, rad(207), rad(333)); });
// a hot-air balloon drawn at scale m round (x, y): envelope with gore lines cut in, ropes, basket
const balloon = (d, x, y, m = 1.25) => {
  const X = (v) => x + v * m, Y = (v) => y + v * m;
  d.path(`M${X(0)} ${Y(26)} C${X(-30)} ${Y(4)} ${X(-26)} ${Y(-26)} ${X(0)} ${Y(-26)} C${X(26)} ${Y(-26)} ${X(30)} ${Y(4)} ${X(0)} ${Y(26)} Z`);
  d.cut(() => { d.line([X(0), Y(-22), X(0), Y(20)], 3); d.spath(`M${X(-10)} ${Y(-20)} Q${X(-18)} ${Y(0)} ${X(-5)} ${Y(20)}`, 3); d.spath(`M${X(10)} ${Y(-20)} Q${X(18)} ${Y(0)} ${X(5)} ${Y(20)}`, 3); });
  d.line([X(-6), Y(29), X(-5), Y(36)], 2.6); d.line([X(6), Y(29), X(5), Y(36)], 2.6);
  d.rect(X(-7), Y(37), 14 * m, 9 * m);
};
// it drifts up and across the sky in three steps, clear of the sun's rays and the tree
export const BALLOON = [[651, 262], [688, 222], [726, 186]];
BALLOON.forEach(([x, y], i) => S('balloon-' + (i + 1), (d) => balloon(d, x, y)));

// ---- the tree: trunk and branches, then for each of eight clusters a bud, a ring of petals
// round it and a ring of leaves round that (all three on: a full summer cluster)
S('tree-trunk', (d) => d.poly([721, 598, 749, 598, 742, 524, 728, 524]));
S('tree-branches', (d) => {
  d.line([731, 512, 700, 478, 674, 454], 8);
  d.line([739, 512, 772, 480, 798, 457], 8);
  d.line([735, 506, 736, 466, 735, 432], 8);
});
export const CLUSTERS = [[654, 426], [821, 425], [735, 393], [735, 335], [686, 365], [784, 365], [592, 412], [864, 476]];
CLUSTERS.forEach(([x, y], i) => {
  S('bud-' + (i + 1), (d) => d.circle(x, y, 4.5));
  S('blossom-' + (i + 1), (d) => {
    for (let k = 0; k < 5; k++) { const a = rad(k * 72 - 90 + i * 17); d.circle(x + Math.cos(a) * 9.5, y + Math.sin(a) * 9.5, 4.2); }
  });
  S('leaves-' + (i + 1), (d) => {
    // a puff of foliage: a body with a scalloped edge of small lumps of uneven size, and a few
    // curved cuts for the shapes of leaves inside it
    const r = (k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    d.circle(x, y, 18);
    for (let k = 0; k < 11; k++) {
      const a = rad(k * 32.7 + i * 23), rr = 17 + r(k) * 5, br = 6.5 + r(k + 20) * 3.5;
      d.circle(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.92, br);
    }
    d.cut(() => {
      for (let k = 0; k < 4; k++) {
        const a = rad(k * 90 + i * 37 + 20), r0 = 6 + r(k + 40) * 4;
        const x0 = x + Math.cos(a) * r0, y0 = y + Math.sin(a) * r0;
        d.spath(`M${x0} ${y0} Q${x0 + Math.cos(a + 0.9) * 9} ${y0 + Math.sin(a + 0.9) * 9} ${x0 + Math.cos(a) * 14} ${y0 + Math.sin(a) * 14}`, 2.2);
      }
    });
  });
});
// apples hang under the outer clusters in late summer
const APPLES = [[650, 462], [828, 461], [586, 459], [870, 511]];
APPLES.forEach(([x, y], i) => S('apple-' + (i + 1), (d) => { d.circle(x, y, 6.5); d.line([x, y - 7, x + 2, y - 11], 2.4); d.cut(() => d.circle(x - 2, y - 2, 1.6)); }));
// falling leaves under the tree (autumn: turning the dial down)
const FALL = [[668, 532], [690, 548], [662, 585], [790, 520], [818, 556], [775, 585]];
FALL.forEach(([x, y], i) => S('fall-' + (i + 1), (d) => {
  const a = rad(i * 50 - 30);
  d.ellipse(x, y, 8.5, 4.2, a);
  d.cut(() => d.line([x - Math.cos(a) * 8, y - Math.sin(a) * 8, x + Math.cos(a) * 8, y + Math.sin(a) * 8], 1.6));
}));

// ---- the pond. Bands inside it: skaters on the left in the cold, ducks on the right in
// summer; ripples, the crack and the lily pad along the bottom; the fish jumps on the left.
const POND = [520, 698, 128, 40];
S('pond', (d) => { d.ellipse(POND[0], POND[1], POND[2] + 3, POND[3] + 3); d.cut(() => d.ellipse(POND[0], POND[1], POND[2] - 3, POND[3] - 3)); });
S('ice', (d) => {
  for (const [x, y] of [[574, 681], [606, 678], [632, 699]]) d.line([x - 6, y + 6, x + 6, y - 6], 3.6);
});
S('ice-crack', (d) => d.line([428, 718, 446, 712, 462, 720, 484, 714, 502, 722, 526, 716], 3.4));
S('figure-eight', (d) => {
  for (const x of [474, 514]) { d.ellipse(x, 717, 21, 8.5); d.cut(() => d.ellipse(x, 717, 18, 5.5)); }
});
// a skater in four poses along the ice
const skater = (d, x, k) => {
  const y = 708, lean = [-1, 1, -1, 1][k];
  d.circle(x + lean * 3, y - 35, 5.5);
  d.line([x + lean * 2, y - 27, x, y - 13], 6);
  if (k % 2 === 0) { d.line([x - 2, y - 24, x - 14, y - 29], 4); d.line([x + 3, y - 23, x + 13, y - 17], 4); }
  else { d.line([x - 3, y - 23, x - 13, y - 17], 4); d.line([x + 2, y - 24, x + 14, y - 29], 4); }
  if (k % 2 === 0) { d.line([x, y - 11, x - 2, y - 1], 4.5); d.line([x + 2, y - 11, x + 12, y - 6], 4.5); d.line([x - 8, y + 2, x + 4, y + 2], 3); }
  else { d.line([x, y - 11, x + 2, y - 1], 4.5); d.line([x - 2, y - 11, x - 12, y - 6], 4.5); d.line([x - 4, y + 2, x + 8, y + 2], 3); }
};
[447, 480, 513, 546].forEach((x, k) => S('skater-' + (k + 1), (d) => skater(d, x, k)));
S('fish-under-ice', (d) => smallFish(d, 590, 705, 1.05, 0.05));
S('ripple-1', (d) => d.ring(444, 726, 13, 3.4, rad(200), rad(340)));
S('ripple-2', (d) => d.ring(508, 730, 16, 3.4, rad(205), rad(335)));
S('ripple-3', (d) => d.ring(616, 722, 12, 3.4, rad(200), rad(340)));
const duck = (d, x, y) => {
  d.path(`M${x - 17} ${y} Q${x - 18} ${y + 10} ${x} ${y + 10} Q${x + 14} ${y + 10} ${x + 15} ${y - 2} L${x + 4} ${y - 2} Q${x - 4} ${y - 6} ${x - 17} ${y} Z`);
  d.circle(x + 9, y - 13, 6.5);
  d.poly([x + 14, y - 15, x + 23, y - 12, x + 14, y - 10]);
  d.cut(() => { d.circle(x + 10, y - 15, 1.6); d.spath(`M${x - 9} ${y + 2} Q${x - 1} ${y + 6} ${x + 7} ${y + 1}`, 2.2); });
};
S('duck-1', (d) => duck(d, 566, 690));
S('duck-2', (d) => duck(d, 598, 690));
S('fish-1', (d) => smallFish(d, 442, 650, 0.9, -0.7));
S('fish-2', (d) => smallFish(d, 472, 626, 0.9, 0.05));
S('fish-3', (d) => smallFish(d, 506, 642, 0.9, 0.8));
S('lilypad', (d) => { d.ellipse(562, 726, 17, 5.5); d.cut(() => d.poly([562, 726, 579, 720, 579, 727])); });
S('frog', (d) => {
  d.ellipse(562, 713, 9, 6); d.circle(556, 706, 3.4); d.circle(568, 706, 3.4);
  d.cut(() => { d.circle(556, 706, 1.3); d.circle(568, 706, 1.3); d.line([557, 715, 567, 715], 1.6); });
  d.line([553, 717, 548, 720], 3); d.line([571, 717, 576, 720], 3);
});
S('pond-dry', (d) => {
  d.line([430, 702, 462, 694, 494, 705, 526, 694, 562, 703, 604, 694], 3);
  d.line([462, 694, 470, 682], 3); d.line([494, 705, 500, 718], 3); d.line([562, 703, 568, 716], 3); d.line([526, 694, 530, 681], 3);
});
// reeds at the back left of the pond
const REED = [383, 391, 399];
REED.forEach((x, i) => {
  S('reed-' + (i + 1), (d) => d.line([x, 674, x + (i - 1) * 2, 652], 4));
  S('reed-tall-' + (i + 1), (d) => d.line([x + (i - 1) * 2.2, 645, x + (i - 1) * 3.6, 630], 4));
  S('cattail-' + (i + 1), (d) => d.ellipse(x + (i - 1) * 4, 618 - (i === 1 ? 2 : 0), 3.4, 6));
});
// ---- the person, standing at the front left
const PX = 215;
S('person-head', (d) => d.ring(PX, 652, 12, 6));
S('person-shades', (d) => { d.ellipse(PX - 5, 651, 4.2, 3.2); d.ellipse(PX + 5, 651, 4.2, 3.2); });
S('person-scarf', (d) => d.line([PX - 11, 672, PX + 11, 672], 6.5));
S('scarf-tail-1', (d) => d.line([PX - 17, 674, PX - 32, 684], 6));
S('scarf-tail-2', (d) => d.line([PX + 17, 674, PX + 32, 679], 6));
S('person-body', (d) => d.poly([PX - 15, 680, PX + 15, 680, PX + 21, 731, PX - 21, 731]));
S('person-legs', (d) => { d.line([PX - 8, 738, PX - 11, 770], 8); d.line([PX + 8, 738, PX + 11, 770], 8); });
S('person-arm-left', (d) => d.line([PX - 22, 688, PX - 31, 722], 7));
S('person-arm-down', (d) => d.line([PX + 25, 691, PX + 34, 722], 7));
S('person-arm-up', (d) => d.line([PX + 23, 680, PX + 33, 660], 7));
S('umbrella', (d) => {
  d.path(`M${PX - 22} 630 Q${PX - 18} 604 ${PX + 14} 603 Q${PX + 46} 604 ${PX + 50} 630 Q${PX + 41} 624 ${PX + 32} 630 Q${PX + 23} 624 ${PX + 14} 630 Q${PX + 5} 624 ${PX - 4} 630 Q${PX - 13} 624 ${PX - 22} 630 Z`);
});
S('umbrella-handle', (d) => d.line([PX + 31, 636, PX + 32, 650], 4));
// the ice cream, in the right hand: a cone, a scoop in two parts, drips, a drop, a puddle
const IX = PX + 40, IY = 718;
S('ice-cone', (d) => { d.poly([IX - 9, IY - 18, IX + 9, IY - 18, IX, IY + 6]); d.cut(() => { d.line([IX - 6, IY - 12, IX + 2, IY - 3], 1.4); d.line([IX + 6, IY - 12, IX - 2, IY - 3], 1.4); }); });
S('ice-scoop-top', (d) => d.path(`M${IX - 8} ${IY - 32} Q${IX - 7} ${IY - 43} ${IX} ${IY - 43} Q${IX + 7} ${IY - 43} ${IX + 8} ${IY - 32} Z`));
S('ice-scoop-base', (d) => d.path(`M${IX - 11} ${IY - 21} Q${IX - 12} ${IY - 29} ${IX - 6} ${IY - 29} L${IX + 6} ${IY - 29} Q${IX + 12} ${IY - 29} ${IX + 11} ${IY - 21} Z`));
S('ice-drip-1', (d) => { d.line([IX + 14, IY - 20, IX + 14, IY - 12], 4); d.circle(IX + 14, IY - 9, 3); });
S('ice-drip-2', (d) => { d.line([IX + 15, IY - 4, IX + 15, IY + 4], 4); d.circle(IX + 15, IY + 7, 3); });
S('ice-drop', (d) => { d.circle(IX + 16, IY + 30, 3.4); d.poly([IX + 13, IY + 29, IX + 16, IY + 22, IX + 19, IY + 29]); });
S('ice-puddle', (d) => d.ellipse(IX + 17, 772, 14, 3.6));
S('sweat-1', (d) => { d.circle(PX + 26, 660, 3); d.poly([PX + 23, 659, PX + 26, 651, PX + 29, 659]); });
S('sweat-2', (d) => { d.circle(PX + 21, 640, 3); d.poly([PX + 18, 639, PX + 21, 631, PX + 24, 639]); });
S('fan', (d) => {
  d.path(`M${PX - 34} 724 L${PX - 58} 700 A34 34 0 0 1 ${PX - 34} 690 Z`);
  d.cut(() => { for (const a of [-125, -105, -85]) { const r = rad(a); d.line([PX - 34, 724, PX - 34 + Math.cos(r) * 32, 724 + Math.sin(r) * 32], 1.6); } });
});
S('fan-wave', (d) => { d.ring(PX - 40, 712, 28, 3, rad(195), rad(240)); d.ring(PX - 40, 712, 36, 3, rad(198), rad(232)); });
// the heartbeat: a big heart and a small one take turns (lub, dub), with a pulse round the big one
const heart = (d, x, y, m) => d.path(`M${x} ${y + 17 * m} C${x - 4 * m} ${y + 12 * m} ${x - 18 * m} ${y + 4 * m} ${x - 18 * m} ${y - 6 * m} C${x - 18 * m} ${y - 14 * m} ${x - 8 * m} ${y - 17 * m} ${x} ${y - 8 * m} C${x + 8 * m} ${y - 17 * m} ${x + 18 * m} ${y - 14 * m} ${x + 18 * m} ${y - 6 * m} C${x + 18 * m} ${y + 4 * m} ${x + 4 * m} ${y + 12 * m} ${x} ${y + 17 * m} Z`);
const HX = PX - 62, HY = 648;
S('heart', (d) => heart(d, HX, HY, 1.0));
S('heart-small', (d) => heart(d, HX, HY + 1, 0.62));
S('heart-beat', (d) => { d.ring(HX, HY, 27, 2.6, rad(140), rad(220)); d.ring(HX, HY, 27, 2.6, rad(-40), rad(40)); });

// ---- flowers in a bed at the front: leaves, stem, bud, petals round the bud, a drooped head
const FLOWER = [304, 330, 356];
FLOWER.forEach((x, i) => {
  const b = 652;
  S(`flower-${i + 1}-leaves`, (d) => { d.ellipse(x - 6, b - 4, 6, 2.6, -0.5); d.ellipse(x + 6, b - 4, 6, 2.6, 0.5); });
  S(`flower-${i + 1}-stem`, (d) => d.line([x, b - 10, x, b - 22], 3.4));
  S(`flower-${i + 1}-bud`, (d) => d.circle(x, b - 33, 4));
  S(`flower-${i + 1}-petals`, (d) => { for (let k = 0; k < 6; k++) { const a = rad(k * 60); d.circle(x + Math.cos(a) * 9, b - 33 + Math.sin(a) * 9, 3.6); } });
  S(`flower-${i + 1}-droop`, (d) => { d.line([x + 3, b - 21, x + 9, b - 18], 3); d.ellipse(x + 13, b - 15, 3.2, 4.4, -0.4); });
});

// ---- grass tufts
const TUFT = [[290, 768], [420, 762], [612, 766], [868, 690]];
TUFT.forEach(([x, y], i) => S('tuft-' + (i + 1), (d) => { d.line([x - 8, y, x - 11, y - 12], 3.4); d.line([x, y, x, y - 15], 3.4); d.line([x + 8, y, x + 11, y - 12], 3.4); }));

// ---- the right front: snowman (cold), parasol and deckchair (hot), cactus (hottest)
const SX = 795;
S('snow-base', (d) => d.ring(SX, 749, 28, 7));
S('snow-middle', (d) => d.ring(SX, 691, 19, 7));
S('snow-head', (d) => d.ring(SX, 649, 13, 7));
S('snow-eyes', (d) => { d.circle(SX - 4.5, 646, 2.4); d.circle(SX + 4.5, 646, 2.4); });
S('snow-shades', (d) => { d.poly([SX - 7.2, 643, SX - 1.2, 643, SX - 2, 649, SX - 6.6, 649]); d.poly([SX + 1.2, 643, SX + 7.2, 643, SX + 6.6, 649, SX + 2, 649]); });
S('snow-hat', (d) => { d.rect(SX - 16, 626, 32, 5); d.rect(SX - 10, 612, 20, 11); });
S('snow-nose', (d) => d.poly([SX + 20, 648, SX + 37, 652, SX + 20, 655]));
S('snow-arms', (d) => { d.line([SX - 25, 691, SX - 44, 678, SX - 50, 665], 4.5); d.line([SX - 44, 678, SX - 54, 676], 3.4); d.line([SX + 25, 691, SX + 45, 676], 4.5); d.line([SX + 38, 681, SX + 44, 690], 3.4); });
S('snow-puddle', (d) => d.ellipse(SX, 791, 33, 4.5));
const PARX = 678;
S('parasol', (d) => {
  d.path(`M${PARX - 50} 645 Q${PARX - 44} 617 ${PARX} 615 Q${PARX + 44} 617 ${PARX + 50} 645 Q${PARX + 34} 637 ${PARX + 17} 645 Q${PARX} 637 ${PARX - 17} 645 Q${PARX - 34} 637 ${PARX - 50} 645 Z`);
  d.cut(() => { d.line([PARX - 17, 643, PARX - 6, 620], 2); d.line([PARX + 17, 643, PARX + 6, 620], 2); });
});
S('parasol-pole', (d) => d.line([PARX, 652, PARX, 772], 4.5));
S('deckchair', (d) => { d.line([700, 722, 722, 772], 6); d.line([708, 750, 748, 744, 752, 772], 6); d.line([712, 740, 741, 733], 3.4); });
const CX = 352;
S('cactus', (d) => {
  d.path(`M${CX - 9} 772 L${CX - 9} 694 Q${CX - 9} 684 ${CX} 684 Q${CX + 9} 684 ${CX + 9} 694 L${CX + 9} 772 Z`);
  d.line([CX - 14, 734, CX - 25, 734, CX - 25, 710], 9);
  d.line([CX + 14, 724, CX + 25, 724, CX + 25, 703], 9);
  d.cut(() => { d.line([CX - 3, 690, CX - 3, 768], 1.6); d.line([CX + 3, 690, CX + 3, 768], 1.6); });
});
S('cactus-bud', (d) => d.ellipse(CX - 25, 697, 3.6, 5));
S('cactus-flower', (d) => { for (let k = 0; k < 5; k++) { const a = rad(k * 72 - 90); d.circle(CX + Math.cos(a) * 6, 672 + Math.sin(a) * 6, 3.6); } });

// ---- secrets on the ground
// the hedgehog: asleep as a ball of spines, then uncurled, then two steps toward the edge
S('hedgehog', (d) => {
  d.circle(852, 586, 15);
  for (let k = 0; k < 9; k++) { const a = rad(-180 + k * 22.5); d.poly([852 + Math.cos(a - 0.12) * 14, 586 + Math.sin(a - 0.12) * 14, 852 + Math.cos(a) * 21, 586 + Math.sin(a) * 21, 852 + Math.cos(a + 0.12) * 14, 586 + Math.sin(a + 0.12) * 14]); }
  d.cut(() => { d.spath('M842 590 Q852 597 862 590', 1.6); });
});
const hog = (d, dx, step) => {
  d.path(`M${830 + dx} 596 Q${828 + dx} 572 ${852 + dx} 569 Q${872 + dx} 569 ${877 + dx} 588 L${884 + dx} 592 L${876 + dx} 596 Z`);
  d.cut(() => { for (let k = 0; k < 5; k++) d.line([836 + dx + k * 7, 592, 838 + dx + k * 7 + 4, 574 + Math.abs(k - 2) * 2], 1.6); d.circle(869 + dx, 584, 1.5); });
  d.circle(885 + dx, 591, 2.2);
  if (step) { d.line([838 + dx, 595, 835 + dx, 598.5], 3); d.line([866 + dx, 595, 869 + dx, 598.5], 3); }
  else { d.line([840 + dx, 595, 841 + dx, 598.5], 3); d.line([864 + dx, 595, 863 + dx, 598.5], 3); }
};
S('hedgehog-up', (d) => hog(d, 0, 0));
S('hedgehog-walk-1', (d) => hog(d, 14, 1));
S('hedgehog-walk-2', (d) => hog(d, 28, 0));
const cat = (d, x, k) => {
  const y = 646;
  d.path(`M${x - 17} ${y - 18} Q${x} ${y - 25} ${x + 12} ${y - 19} L${x + 14} ${y - 10} Q${x} ${y - 9} ${x - 15} ${y - 11} Z`);
  d.circle(x + 18, y - 24, 6.5);
  d.poly([x + 13, y - 28, x + 14, y - 36, x + 18, y - 30]);
  d.poly([x + 20, y - 30, x + 24, y - 36, x + 24, y - 27]);
  d.spath(`M${x - 17} ${y - 16} Q${x - 28} ${y - 22} ${x - 26} ${y - 34}`, 3.4);
  if (k % 2) { d.line([x - 12, y - 11, x - 16, y], 3.4); d.line([x + 9, y - 11, x + 13, y], 3.4); }
  else { d.line([x - 11, y - 11, x - 7, y], 3.4); d.line([x + 8, y - 11, x + 4, y], 3.4); }
  d.cut(() => d.circle(x + 20, y - 25, 1.4));
};
S('cat-1', (d) => cat(d, 500, 0));
S('cat-2', (d) => cat(d, 556, 1));
S('cat-3', (d) => cat(d, 612, 0));

export const SEGMENTS = segs;

// ---- the printed mask round the LCD (not segments: ink on the inside of the glass)
// Drawn into a square for the whole face disc; LCD radius and the face radius in device units are
// passed so the scale lines up with the ring's pointer.
export function drawPrint(g, size, { faceR, lcdR }) {
  const k = size / (2 * faceR), c = size / 2;
  g.clearRect(0, 0, size, size);
  g.save();
  g.translate(c, c);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round';
  const r0 = (lcdR + 0.035) * k, r1 = (lcdR + 0.06) * k, rN = (lcdR + 0.105) * k;
  for (let t = 0; t <= 40; t++) {
    const a = rad(GAUGE0 + (t / 40) * GAUGE_SWEEP), big = t % 10 === 0, mid = t % 5 === 0;
    g.lineWidth = (big ? 0.008 : 0.005) * k;
    const r = big ? r1 + 0.012 * k : mid ? r1 : r0 + (r1 - r0) * 0.55;
    g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); g.stroke();
    if (big) {
      g.font = `600 ${0.052 * k}px "Helvetica Neue", Arial, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(t), Math.cos(a) * rN, Math.sin(a) * rN);
    }
  }
  g.font = `500 ${0.036 * k}px "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('°C', 0, (lcdR + 0.09) * k);
  g.restore();
}
