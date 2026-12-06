// src/cycle.js
// The life of a bowl: rest, struck, cracks run, shards fall and settle, time runs back and they
// gather, gold flows along the seams, rest again. After three mends the bowl goes to the bench at
// the back and a new bowl is made. A state machine advanced by fixed steps, so ?t=<seconds>
// lands on the same moment every time.
import * as B from '../engine/bowl.js';
import { createShardSim } from '../engine/shardsim.js';
import { quat, v3 } from '../engine/rigid.js';
import { BOARD, FLOOR_Y } from './scene.js';

export const TIMING = {
  rest: 6.5,           // seconds the whole bowl sits before the next strike (with no input)
  restFirst: 2.2,      // the first strike after load comes sooner
  crack: 0.42,         // cracks run out from the hit
  fallMax: 3.2,        // the fall is cut off after this
  broken: 1.6,         // the pieces lie still before time runs back
  gather: 3.4,         // time runs back
  hold: 0.5,           // the pieces sit home, still bare, before the gold
  mend: 4.6,           // the gold flows along the seams
  retireAfter: 3,      // mends before the bowl goes to the bench
  retire: 3.2,         // the old bowl is carried to the bench and a new one set down
};
export const STRIKE = {
  burst: 0.5,          // outward speed of pieces at the hit (m/s)
  push: 0.35,          // speed along the blow at the hit (m/s)
  reach: 0.035,        // how far from the hit the blow is felt (m)
  spin: 22,            // spin at the hit (rad/s)
  lostSpeed: 1.6,      // a lost chip flies off at this speed
};
const LIFT = 0.0006;
// when the viewer breaks the bowl by hand, they also gather it and brush the gold on
export const HANDS = {
  flyHome: 0.85,       // seconds for a tapped piece to fly home
  waitGather: 14,      // left alone this long with pieces lying about: they gather by themselves
  waitPaint: 12,       // ...and the gold runs in by itself
  dab0: 0.006,         // the lacquer under the brush (m)
  run: 0.012,          // ...then runs along the crack at this speed (m/s)
  dabMax: 0.022,       // ...up to this far from the touch
  maxDabs: 48,
  enough: 0.88,        // share of the cracks brushed before the rest fills by itself
  flowRest: 1.6,       // seconds for the rest to fill
  // the brush is lacquer: a slow stroke lays a fat bead, a quick one a thin one, and held still
  // the lacquer pools and keeps running
  slowSpeed: 120,      // pointer speed (px/s) for the fattest bead...
  fastSpeed: 1400,     // ...and for the thinnest
  fat: 1.45, thin: 0.5,// bead size at those speeds, times dab0 and dabMax
  poolRate: 0.014,     // held still, the bead grows this fast (m/s)...
  poolMax: 0.03,       // ...up to this far from the touch
};
// how well a hand mend was done sets how strong its seams are (0..1); a mend left to itself is 0.5
export function mendStrength(setShare, brushShare) {
  return Math.max(0, Math.min(1, 0.15 + 0.35 * setShare + 0.5 * brushShare));
}   // the bowl stands on its contact points' radius

// ground for the pieces: the board's top, and the paper floor beyond it
function ground(x, z) {
  return Math.abs(x) < BOARD.x && Math.abs(z) < BOARD.z ? { h: 0, n: [0, 1, 0] } : { h: FLOOR_Y, n: [0, 1, 0] };
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createCycle({ seed = 1, onEvent = () => {} } = {}) {
  const st = {
    phase: 'rest', t: 0, seed, bowlSeed: seed, bowl: B.createBowl({ seed }), strikes: 0,
    fr: null, gold: null, meshes: null, sim: null, homes: null, lost: new Set(),
    poses: null, flow: -0.5, crack: -1, fillShow: 0, version: 1, moving: false,
    pending: null, retired: [], leaving: null, firstRest: true, restT: TIMING.restFirst, hitDir: [0, 0, -1],
  };

  // the work of a break, in pieces so the page never stalls long (a generator: one step a frame)
  function* breakJob(hitNode, dir, force) {
    const bowl = st.bowl, s = st.bowlSeed * 101 + st.strikes * 17 + 3;
    // a light tap breaks the bowl into a few big pieces; a hard blow into many, with chips lost
    const opts = force == null ? {} : { seeds: Math.round(7 + 15 * force), chips: Math.round(1 + 4 * force) };
    const fr = B.fracture(bowl, hitNode, s, opts); yield;
    B.smoothCracks(bowl, fr, 3);
    const gold = B.goldTimes(bowl, fr); yield;
    const meshes = B.shardMeshes(bowl, fr, { goldT: gold }); yield;
    const defs = meshes.map((m, i) => B.shardBodyDef(bowl, fr, i, m.centre)); yield;
    return { fr, gold, meshes, defs, dir, force };
  }

  function startBreak(job) {
    const { fr, gold, meshes, defs, dir, force } = job;
    const k = force == null ? 1 : 0.55 + 0.6 * force;
    st.fr = fr; st.gold = gold; st.meshes = meshes;
    st.homes = meshes.map((m) => [m.centre[0], m.centre[1] + LIFT, m.centre[2]]);
    st.sim = createShardSim(defs, st.homes, { ground });
    st.lost = new Set(fr.lost);
    const H = fr.hit;
    meshes.forEach((m, i) => {
      const c = m.centre, d = v3.len(v3.sub(c, H));
      const f = Math.exp(-d / STRIKE.reach);
      const out = v3.norm([c[0], 0, c[2]]);
      const away = v3.norm(v3.sub(c, H));
      const r = B.rng(fr.seed * 31 + i);
      let v = v3.add(v3.add(v3.mul(out, 0.07 + STRIKE.burst * f * k), v3.mul(dir, STRIKE.push * f * k)), v3.mul(away, 0.25 * f * k));
      v[1] += 0.12 * f + 0.05 * r();
      let w = [(r() - 0.5) * STRIKE.spin * f, (r() - 0.5) * STRIKE.spin * f, (r() - 0.5) * STRIKE.spin * f];
      if (st.lost.has(i)) {
        // a chip that flies right off: it will not come back, the gap gets gold instead
        v = v3.add(v3.mul(v3.norm(v3.add(away, [0, 0.6, 0])), STRIKE.lostSpeed), v3.mul(dir, 0.6));
        w = v3.mul(w, 3);
      }
      st.sim.kick(i, v, w);
    });
    st.poses = st.sim.frame(0).slice();
    st.ret = new Float32Array(meshes.length); st.retOn = new Uint8Array(meshes.length); st.waitT = 0;
    st.phase = 'crack'; st.t = 0; st.crack = 0; st.flow = -0.5; st.fillShow = 0;
    st.version++;
    onEvent({ type: 'crack', hit: H, shards: meshes.length });
  }

  // strike the bowl at a node (from the pointer, or chosen when idle)
  function strike(hitNode, dir = st.hitDir, force = null) {
    if (st.phase !== 'rest' || st.pending) return false;
    st.strikes++;
    // struck by hand: the viewer gathers the pieces and brushes the gold on themselves
    st.hands = force != null;
    st.byHand = 0; st.brushed = 0;
    st.pending = breakJob(hitNode, dir, force);
    onEvent({ type: 'strike', pos: B.outerPoint(st.bowl, hitNode), gen: st.bowl.gen, force, hands: st.hands });
    return true;
  }

  // a strike chosen when nobody is touching: somewhere on the upper outside wall, facing us
  function autoStrike(viewAz = 0) {
    const r = B.rng(st.bowlSeed * 7 + st.strikes * 13 + 1);
    const th = ((Math.PI / 2 - viewAz) + (r() - 0.5) * 1.6 + Math.PI * 2) % (Math.PI * 2);
    const i = Math.round((th / (Math.PI * 2)) * B.NT) % B.NT, j = Math.round(B.NV * (0.62 + 0.3 * r()));
    const n = B.nodeIndex(i, j);
    const p = B.outerPoint(st.bowl, n);
    st.hitDir = v3.norm([-p[0], -0.25, -p[2]]);
    return strike(n, st.hitDir);
  }

  function finishMend() {
    // by hand: judge the mend; its seams are as strong as it was careful
    let report = null;
    if (st.hands) {
      const of = st.meshes.length - st.lost.size;
      const setShare = of ? Math.min(1, (st.byHand || 0) / of) : 1;
      const brushShare = Math.min(1, (st.brushed || 0) / HANDS.enough);
      const strength = mendStrength(setShare, brushShare);
      report = { set: st.byHand || 0, of, brushed: st.brushed || 0, lost: st.lost.size, strength };
    }
    B.mend(st.bowl, st.fr, st.gold, report ? report.strength : 0.5);
    st.meshes = null; st.fr = null; st.sim = null; st.poses = null; st.lost = new Set();
    st.dabs = null; st.seams = null; st.cover = 0; st.hands = false;
    st.phase = 'rest'; st.t = 0; st.flow = 2; st.crack = -1;
    st.restT = TIMING.rest;
    st.version++;
    st.lastReport = report;
    onEvent({ type: 'mended', gen: st.bowl.gen, report });
  }

  // the bowl has been mended enough: it goes to the bench (drawn moving by the page) and a new
  // bowl is made; the bench takes it when the move is over
  function retire() {
    st.leaving = st.bowl;
    st.bowlSeed += 1;
    st.bowl = B.createBowl({ seed: st.bowlSeed });
    st.phase = 'retire'; st.t = 0;
    st.version++;
    onEvent({ type: 'retire' });
  }
  function shelve() {
    st.retired.push(st.leaving);
    if (st.retired.length > 3) st.retired.shift();
    st.leaving = null;
    st.phase = 'rest'; st.t = 0; st.restT = TIMING.restFirst + 1.5;
    st.version++;
    onEvent({ type: 'set' });
  }

  // step the life forward by dt seconds (fixed steps of 1/60 from the caller)
  function update(dt, { idle = true, viewAz = 0 } = {}) {
    if (st.pending) {
      const r = st.pending.next();
      if (r.done) { st.pending = null; startBreak(r.value); }
      return;
    }
    st.t += dt;
    st.moving = false;
    switch (st.phase) {
      case 'rest':
        if (idle && st.t > st.restT) {
          if (st.bowl.gen >= TIMING.retireAfter) retire();
          else autoStrike(viewAz);
        }
        break;
      case 'retire':
        st.moving = true;
        if (st.t >= TIMING.retire) shelve();
        break;
      case 'crack':
        st.crack = Math.min(1, st.t / TIMING.crack);
        if (st.t >= TIMING.crack) { st.phase = 'fall'; st.t = 0; st.crack = -1; onEvent({ type: 'burst' }); }
        break;
      case 'fall': {
        const ev = st.sim.advance(dt);
        for (const e of ev) onEvent({ type: 'clink', ...e });
        st.poses = st.sim.frame(st.sim.frames.length - 1);
        st.moving = true;
        if ((st.sim.allAsleep() && st.t > 0.8) || st.t > TIMING.fallMax) { st.phase = 'broken'; st.t = 0; st.poses = st.poses.slice(); }
        break;
      }
      case 'broken':
        if (!st.hands) { if (idle && st.t > TIMING.broken) gather(); break; }
        // by hand: each piece tapped flies home along its fall, run backwards
        st.waitT = idle ? st.waitT + dt : 0;
        if (returnStep(dt)) { st.phase = 'hold'; st.t = 0; onEvent({ type: 'home' }); }
        else if (st.waitT > HANDS.waitGather) gather();   // left alone: carry on by itself
        break;
      case 'gather': {
        // time runs back: slow to start, slower still as the pieces meet
        const u = Math.min(1, st.t / TIMING.gather);
        const k = (1 - easeInOut(u)) * (st.sim.frames.length - 1);
        st.poses = st.sim.pose(k, st.poses);
        st.moving = true;
        if (u >= 1) { st.phase = 'hold'; st.t = 0; onEvent({ type: 'home' }); }
        break;
      }
      case 'hold':
        if (st.t >= TIMING.hold) {
          if (st.hands) startPaint();
          else { st.phase = 'mend'; st.t = 0; onEvent({ type: 'gold' }); }
        }
        break;
      case 'paint': {
        // the viewer brushes lacquer onto the cracks; it runs a little way from each touch
        st.moving = true;
        st.waitT = idle ? st.waitT + dt : 0;
        // the brush held still: the lacquer pools under it and runs further
        if (st.pooling && st.dabs.length) {
          const d = st.dabs[st.dabs.length - 1];
          d[3] = Math.min(HANDS.poolMax, d[3] + HANDS.poolRate * dt);
          d[5] = Math.max(d[5], Math.min(HANDS.poolMax, d[3] + 0.004));
        }
        updateCover();
        // out of lacquer: let the last marks finish running before the rest fills
        const spent = st.dabs.length >= HANDS.maxDabs && st.t - st.dabs[st.dabs.length - 1][4] > 1.5;
        if (st.cover >= HANDS.enough || st.waitT > HANDS.waitPaint || spent) flowRest();
        break;
      }
      case 'mend': {
        const u = Math.min(1, st.t / (st.dabs ? HANDS.flowRest : TIMING.mend));
        st.flow = u * 1.04;
        st.fillShow = Math.max(0, Math.min(1, (u - 0.25) / 0.6));
        if (u >= 1) finishMend();
        break;
      }
    }
  }

  // move on to the next stage now (the step key and button)
  function step(viewAz) {
    if (st.pending) return;
    if (st.phase === 'retire') shelve();
    else if (st.phase === 'rest') { if (st.bowl.gen >= TIMING.retireAfter) retire(); else autoStrike(viewAz); }
    else if (st.phase === 'crack' || st.phase === 'fall' || st.phase === 'broken') {
      if (st.phase === 'crack') { st.phase = 'fall'; st.crack = -1; }
      // let the pieces finish falling at once, then time runs back
      let n = 0; while (!st.sim.allAsleep() && n++ < 200) st.sim.advance(1 / 60);
      gather();
    } else if (st.phase === 'gather' || st.phase === 'hold') { st.poses = st.sim.frame(0).slice(); st.phase = 'mend'; st.t = 0; onEvent({ type: 'gold' }); }
    else if (st.phase === 'paint') flowRest();
    else if (st.phase === 'mend') finishMend();
  }
  function gather() {
    // pieces already set back by hand stay put; the rest run back together
    if (st.hands && st.retOn && st.retOn.some((x) => x)) {
      for (let i = 0; i < st.meshes.length; i++) if (!st.lost.has(i)) st.retOn[i] = 1;
      st.waitT = -1e9;   // (no second call)
      return;
    }
    st.phase = 'gather'; st.t = 0; onEvent({ type: 'gather' });
  }

  // ---- by hand: set a piece back
  function returnShard(i) {
    if (st.phase !== 'broken' && st.phase !== 'fall') return false;
    if (!st.meshes || st.lost.has(i) || st.retOn[i]) return false;
    if (st.phase === 'fall') { let n = 0; while (!st.sim.allAsleep() && n++ < 200) st.sim.advance(1 / 60); st.phase = 'broken'; st.t = 0; st.poses = st.sim.frame(st.sim.frames.length - 1).slice(); }
    st.retOn[i] = 1;
    st.byHand = (st.byHand || 0) + 1;
    onEvent({ type: 'lift', body: i });
    return true;
  }
  function poseOne(i, t, out) {
    const fr = st.sim.frames, F = fr.length - 1;
    const k = Math.max(0, Math.min(F, Math.floor(t))), f = Math.min(1, Math.max(0, t - k));
    const A = fr[k], Bf = fr[Math.min(F, k + 1)], o = i * 7;
    for (let c = 0; c < 3; c++) out[o + c] = A[o + c] + (Bf[o + c] - A[o + c]) * f;
    let d = 0; for (let c = 3; c < 7; c++) d += A[o + c] * Bf[o + c];
    const sg = d < 0 ? -1 : 1; let l = 0;
    for (let c = 3; c < 7; c++) { out[o + c] = A[o + c] + (Bf[o + c] * sg - A[o + c]) * f; l += out[o + c] ** 2; }
    l = Math.sqrt(l); for (let c = 3; c < 7; c++) out[o + c] /= l;
  }
  // advance the pieces on their way home; true when every piece that was not lost is home
  function returnStep(dt) {
    const F = st.sim.frames.length - 1;
    let all = true;
    for (let i = 0; i < st.meshes.length; i++) {
      if (st.lost.has(i)) continue;
      if (!st.retOn[i]) { all = false; continue; }
      if (st.ret[i] < 1) {
        st.moving = true;
        st.ret[i] = Math.min(1, st.ret[i] + dt / HANDS.flyHome);
        poseOne(i, (1 - easeInOut(st.ret[i])) * F, st.poses);
        if (st.ret[i] >= 1) onEvent({ type: 'seat', body: i, pos: st.homes[i] });
        else all = false;
      }
    }
    return all;
  }
  function homeCount() {
    let n = 0, of = 0;
    if (!st.meshes) return [0, 0];
    for (let i = 0; i < st.meshes.length; i++) { if (st.lost.has(i)) continue; of++; if (st.ret && st.ret[i] >= 1) n++; }
    return [n, of];
  }

  // ---- by hand: brushing the gold on
  function startPaint() {
    st.phase = 'paint'; st.t = 0; st.waitT = 0; st.dabs = []; st.cover = 0; st.flow = -0.5;
    // the new cracks, as short pieces with a point on the outside and the inside of the wall
    const bowl = st.bowl, walls = st.fr.walls, seams = [];
    const P = (arr, n) => [arr[n * 3], arr[n * 3 + 1], arr[n * 3 + 2]];
    for (let c = 0; c < bowl.nCell; c++) {
      const i = c % B.NT, j = (c / B.NT) | 0;
      for (const [e, a, b] of [[c * 2, B.nodeIndex(i + 1, j), B.nodeIndex(i + 1, j + 1)], [c * 2 + 1, B.nodeIndex(i, j + 1), B.nodeIndex(i + 1, j + 1)]]) {
        if (!walls[e]) continue;
        const mid = (arr) => { const p = P(arr, a), q = P(arr, b); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]; };
        seams.push({ o: mid(bowl.nodesO), i: mid(bowl.nodesI), done: false });
      }
    }
    st.seams = seams;
    st.version++;
    onEvent({ type: 'brush-ready' });
  }
  // a brush mark: [x, y, z, size at the touch, when, how far it may run]
  const dabR = (d, now) => Math.min(d[5], d[3] + (now - d[4]) * HANDS.run);
  // the bead a stroke lays, by the pointer's speed (px/s; null: an ordinary bead)
  function beadSize(speed) {
    if (speed == null) return 1;
    const u = Math.max(0, Math.min(1, (speed - HANDS.slowSpeed) / (HANDS.fastSpeed - HANDS.slowSpeed)));
    return HANDS.fat + (HANDS.thin - HANDS.fat) * u;
  }
  // touch the brush to the bowl at p (bowl space)
  function brush(p, speed = null) {
    if (st.phase !== 'paint') return false;
    const now = st.t, k = beadSize(speed);
    for (const d of st.dabs) if (Math.hypot(p[0] - d[0], p[1] - d[1], p[2] - d[2]) < dabR(d, now) * 0.5) return false;
    if (st.dabs.length >= HANDS.maxDabs) return false;
    st.dabs.push([p[0], p[1], p[2], HANDS.dab0 * k, now, HANDS.dabMax * k]);
    onEvent({ type: 'brush', pos: p, size: k });
    return true;
  }
  // share of the cracks under the lacquer now (or, final: once every mark has run its full way)
  function updateCover(final = false) {
    if (!st.seams || !st.seams.length) { st.cover = 1; return; }
    const now = final ? 1e3 : st.t;
    let n = 0;
    for (const s of st.seams) {
      if (!s.done) for (const d of st.dabs) {
        const r = dabR(d, now);
        if (Math.hypot(s.o[0] - d[0], s.o[1] - d[1], s.o[2] - d[2]) < r || Math.hypot(s.i[0] - d[0], s.i[1] - d[1], s.i[2] - d[2]) < r) { s.done = true; break; }
      }
      if (s.done) n++;
    }
    st.cover = n / st.seams.length;
  }
  // enough brushed (or the viewer has stopped): the lacquer runs into the rest of the cracks
  function flowRest() {
    if (st.phase !== 'paint') return;
    updateCover(true);
    st.brushed = st.cover;   // the share brushed by hand (each mark run its full way), before the rest runs in
    st.pooling = false;
    st.phase = 'mend'; st.t = 0;
    onEvent({ type: 'gold' });
  }
  // the brush marks for the shader: place and how far the lacquer has run from each
  const dabBuf = new Float32Array(48 * 4);
  function dabs() {
    if (!st.dabs) return null;
    const now = st.phase === 'paint' ? st.t : 1e3;
    st.dabs.forEach((d, k) => dabBuf.set([d[0], d[1], d[2], dabR(d, now)], k * 4));
    return { buf: dabBuf, n: st.dabs.length };
  }

  // what to draw: the whole bowl, or each shard at its pose
  function pieces() {
    const out = [];
    if (!st.meshes) return out;
    for (let i = 0; i < st.meshes.length; i++) {
      const p = st.poses ? [st.poses[i * 7], st.poses[i * 7 + 1], st.poses[i * 7 + 2]] : st.homes[i];
      const q = st.poses ? [st.poses[i * 7 + 3], st.poses[i * 7 + 4], st.poses[i * 7 + 5], st.poses[i * 7 + 6]] : [0, 0, 0, 1];
      const lost = st.lost.has(i);
      // a lost chip is gone once it has left the board; in the mend its gap fills with gold
      let hidden = false;
      if (lost && (st.phase === 'fall' || st.phase === 'broken' || st.phase === 'gather' || st.phase === 'hold' || st.phase === 'paint')) {
        hidden = Math.abs(p[0]) > BOARD.x * 0.9 || Math.abs(p[2]) > BOARD.z * 1.6 || p[1] < -0.01 || st.phase !== 'fall';
      }
      const gold = lost && st.phase === 'mend';
      out.push({ i, model: gold ? quat.toMat([0, 0, 0, 1], st.homes[i]) : quat.toMat(q, p), centre: st.meshes[i].centre, hidden: hidden || (lost && st.phase === 'mend' && st.fillShow <= 0), gold });
    }
    return out;
  }

  return { st, update, strike, autoStrike, step, pieces, LIFT, returnShard, homeCount, brush, dabs, beadSize };
}
