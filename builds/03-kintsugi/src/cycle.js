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
const LIFT = 0.0006;   // the bowl stands on its contact points' radius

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
  function* breakJob(hitNode, dir) {
    const bowl = st.bowl, s = st.bowlSeed * 101 + st.strikes * 17 + 3;
    const fr = B.fracture(bowl, hitNode, s); yield;
    B.smoothCracks(bowl, fr, 3);
    const gold = B.goldTimes(bowl, fr); yield;
    const meshes = B.shardMeshes(bowl, fr, { goldT: gold }); yield;
    const defs = meshes.map((m, i) => B.shardBodyDef(bowl, fr, i, m.centre)); yield;
    return { fr, gold, meshes, defs, dir };
  }

  function startBreak(job) {
    const { fr, gold, meshes, defs, dir } = job;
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
      let v = v3.add(v3.add(v3.mul(out, 0.07 + STRIKE.burst * f), v3.mul(dir, STRIKE.push * f)), v3.mul(away, 0.25 * f));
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
    st.phase = 'crack'; st.t = 0; st.crack = 0; st.flow = -0.5; st.fillShow = 0;
    st.version++;
    onEvent({ type: 'crack', hit: H, shards: meshes.length });
  }

  // strike the bowl at a node (from the pointer, or chosen when idle)
  function strike(hitNode, dir = st.hitDir) {
    if (st.phase !== 'rest' || st.pending) return false;
    st.strikes++;
    st.pending = breakJob(hitNode, dir);
    onEvent({ type: 'strike', pos: B.outerPoint(st.bowl, hitNode), gen: st.bowl.gen });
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
    B.mend(st.bowl, st.fr, st.gold);
    st.meshes = null; st.fr = null; st.sim = null; st.poses = null; st.lost = new Set();
    st.phase = 'rest'; st.t = 0; st.flow = 2; st.crack = -1;
    st.restT = TIMING.rest;
    st.version++;
    onEvent({ type: 'mended', gen: st.bowl.gen });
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
        if ((st.sim.allAsleep() && st.t > 0.8) || st.t > TIMING.fallMax) { st.phase = 'broken'; st.t = 0; }
        break;
      }
      case 'broken':
        if (idle && st.t > TIMING.broken) gather();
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
        if (st.t >= TIMING.hold) { st.phase = 'mend'; st.t = 0; onEvent({ type: 'gold' }); }
        break;
      case 'mend': {
        const u = Math.min(1, st.t / TIMING.mend);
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
    else if (st.phase === 'mend') finishMend();
  }
  function gather() { st.phase = 'gather'; st.t = 0; onEvent({ type: 'gather' }); }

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
      if (lost && (st.phase === 'fall' || st.phase === 'broken' || st.phase === 'gather' || st.phase === 'hold')) {
        hidden = Math.abs(p[0]) > BOARD.x * 0.9 || Math.abs(p[2]) > BOARD.z * 1.6 || p[1] < -0.01 || st.phase !== 'fall';
      }
      const gold = lost && st.phase === 'mend';
      out.push({ i, model: gold ? quat.toMat([0, 0, 0, 1], st.homes[i]) : quat.toMat(q, p), centre: st.meshes[i].centre, hidden: hidden || (lost && st.phase === 'mend' && st.fillShow <= 0), gold });
    }
    return out;
  }

  return { st, update, strike, autoStrike, step, pieces, LIFT };
}
