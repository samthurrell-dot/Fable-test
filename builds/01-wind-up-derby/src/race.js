// src/race.js
// The race: four toys, each a rigid body driven by a clockwork spring. Holding the key winds the
// spring (and the toy stands still while you do); letting go runs it. Torque falls as the spring
// unwinds. Wind past full and the spring may slip and dump its wind. Bots choose when to stop
// and wind, with a temperament each. Laps, a hand that rights a toy stuck on its back, and the
// order at the line.

import { Body, stepWorld, quat, v3 } from '../engine/rigid.js';
import { ground, sides, CYLINDERS, LINE, linePoint, lineDir, nearestS, FEATURES, COURSE } from './course.js';

export const SPRING = {
  windRate: 0.85,       // turns of the key (as a share of full) per second of holding
  full: 1.0,
  slipAt: 1.0,          // past this the spring is tight
  slipAfter: 0.42,      // seconds tight before it slips
  slipTo: 0.08,         // what is left after a slip
  clicks: 14,           // ratchet clicks over a full wind
};
const DT = 1 / 360, SUB = 3;
const world = { gravity: 9.81, ground, sides, cylinders: CYLINDERS };

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

const TEMPERS = [
  { name: 'careful', low: 0.2, target: 0.88, greed: 0.0 },
  { name: 'greedy', low: 0.1, target: 0.99, greed: 0.25 },
  { name: 'steady', low: 0.16, target: 0.93, greed: 0.08 },
  { name: 'nervous', low: 0.28, target: 0.8, greed: 0.0 },
];

export function createRace(toys, { seed = 1, player = -1 } = {}) {
  const rand = rng(seed);
  const L = LINE.L;
  const racers = toys.map((toy, i) => {
    const body = new Body(toy.phys);
    return {
      toy, index: i, body, isPlayer: i === player,
      wind: 0, holding: false, tight: 0, slipped: 0, clickAcc: 0,
      progress: 0, lastS: 0, lap: 0, finished: false, finishTime: 0, place: 0,
      keyAngle: 0, wheelSpin: toy.wheels.map(() => 0), steer: 0, hopTimer: 0, wobble: 1,
      lane: 0, stuck: 0, lastProg: 0, upsideDown: 0, hand: 0, events: [],
      temper: TEMPERS[(i + seed) % TEMPERS.length], botTarget: 0, botHolding: false, onSugar: false,
      legs: null,
    };
  });
  // grid: two rows behind the tape
  const order = racers.map((r, i) => i).sort(() => rand() - 0.5);
  if (player >= 0) { order.splice(order.indexOf(player), 1); order.splice(1 + Math.floor(rand() * 2), 0, player); }
  order.forEach((ri, slot) => {
    const r = racers[ri];
    const back = 0.07 + Math.floor(slot / 2) * 0.1 + (slot % 2) * 0.04;
    const lane = slot % 2 ? 0.038 : -0.038;
    place(r, L - back, lane);
    r.progress = -back; r.lane = lane * 0.5;
  });

  function place(r, s, lane) {
    const p = linePoint(s), d = lineDir(s);
    const nx = -d[1], nz = d[0];
    const x = p[0] + nx * lane, z = p[1] + nz * lane;
    const g = ground(x, z);
    r.body.pos = [x, g.h - r.toy.ground + 0.002, z];
    r.body.q = quat.axisAngle([0, 1, 0], Math.atan2(-d[1], d[0]));
    r.body.v = [0, 0, 0]; r.body.w = [0, 0, 0];
    r.lastS = ((s % L) + L) % L;
  }

  const race = {
    racers, time: 0, phase: 'grid', countdown: 3.2, finishOrder: [], L, events: [],
    setHold(i, on) { racers[i].holding = on; },
    step(dt) { const n = Math.max(1, Math.round(dt / (DT * SUB))); for (let k = 0; k < n; k++) tick(DT * SUB); },
    leader() { return racers.slice().sort((a, b) => b.progress - a.progress)[0]; },
    standings() { return racers.slice().sort((a, b) => (a.finished && b.finished ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress)); },
  };

  function emit(e) { race.events.push(e); }

  function tick(h) {
    race.time += h;
    if (race.phase === 'grid') {
      race.countdown -= h;
      if (race.countdown <= 0) { race.phase = 'race'; race.startTime = race.time; emit({ type: 'go' }); }
    }
    for (const r of racers) control(r, h);
    for (let k = 0; k < SUB; k++) {
      for (const r of racers) motor(r, h / SUB);
      stepWorld(world, racers.map((r) => r.body), h / SUB, 2);
    }
    for (const r of racers) bookkeeping(r, h);
  }

  // what the toy does this step: wind or run, steer, bot thinking
  function control(r, h) {
    const b = r.body;
    // bots decide
    if (!r.isPlayer) bot(r);
    const holding = r.isPlayer ? r.holding : r.botHolding;
    const canRun = race.phase === 'race' && !r.finishedStop;
    if (holding && !r.finishedStop) {
      // winding: the toy is held still and the key turns
      const before = r.wind;
      r.wind += SPRING.windRate * h * (r.wind > SPRING.slipAt ? 0.35 : 1);
      r.clickAcc += (r.wind - before) * SPRING.clicks;
      while (r.clickAcc >= 1) { r.clickAcc -= 1; emit({ type: 'click', racer: r.index, tension: r.wind }); }
      r.keyAngle += (r.wind - before) * Math.PI * 2 * 3;
      if (r.wind > SPRING.slipAt) {
        r.tight += h;
        if (r.tight > SPRING.slipAfter * (r.isPlayer ? 1 : 1.3)) {
          r.wind = SPRING.slipTo; r.tight = 0; r.slipped = 1;
          emit({ type: 'slip', racer: r.index });
          // the spring lets go all at once: the toy jumps in the hand
          b.w = v3.add(b.w, [(rand() - 0.5) * 30, (rand() - 0.5) * 20, (rand() - 0.5) * 30]);
          b.v = v3.add(b.v, [0, 0.25, 0]);
          r.botHolding = false;
        }
      } else r.tight = 0;
      b.brake = 1; b.drive = 0;
      r.running = false;
    } else {
      r.tight = 0;
      b.brake = 0;
      r.running = canRun && r.wind > 0;
    }
    if (r.slipped > 0) { r.slipped -= h * 1.5; r.keyAngle -= h * 60 * Math.max(r.slipped, 0); }

    // steering towards a point ahead on the line, in its own lane
    const s = r.lastS;
    const look = 0.11 + Math.hypot(b.v[0], b.v[2]) * 0.12;
    const tp = linePoint(s + look), td = lineDir(s + look);
    const tx = tp[0] - td[1] * r.lane, tz = tp[1] + td[0] * r.lane;
    const f = b.fwd();
    const yaw = Math.atan2(-f[2], f[0]);
    const want = Math.atan2(-(tz - b.pos[2]), tx - b.pos[0]);
    const err = wrap(want - yaw);
    r.heading = err;
    if (r.toy.gait === 'wheels') r.steer += (Math.max(-0.55, Math.min(0.55, err * 1.5)) - r.steer) * Math.min(1, h * 14);
    b.steer = r.steer;
  }

  function motor(r, h) {
    const b = r.body, st = r.toy.stats;
    b.drive = 0;
    if (!r.running) return;
    const tq = Math.pow(Math.min(r.wind, 1.05), 0.65);
    r.wind = Math.max(0, r.wind - h / st.runSeconds);
    if (r.wind <= 0) { emit({ type: 'rundown', racer: r.index }); return; }
    r.keyAngle -= h * Math.PI * 2 * 3 / st.runSeconds;
    const up = b.up();
    if (up[1] < 0.5) return;
    if (r.toy.gait === 'wheels') {
      const f = b.fwd();
      const vf = v3.dot(b.v, f);
      const top = st.top * (0.5 + 0.5 * tq);
      b.drive = st.force * tq * Math.max(0, 1 - vf / top);
    } else {
      // hopping: when both feet are down, spring up and forward and turn towards the line
      r.hopTimer -= h;
      if (r.hopTimer <= 0 && b.footContacts >= 2) {
        const hp = st.hop, k = 0.55 + 0.45 * tq;
        r.hopTimer = hp.period / (0.6 + 0.4 * tq);
        // the turn happens as the feet push off: face the line, then jump straight
        const turn = Math.max(-0.55, Math.min(0.55, r.heading * 0.85));
        b.q = quat.mul(quat.axisAngle([0, 1, 0], turn), b.q);
        const f = b.fwd();
        const fl = Math.hypot(f[0], f[2]) || 1;
        const fx = f[0] / fl, fz = f[2] / fl;
        const along = Math.max(fx * b.v[0] + fz * b.v[2], 0);
        const sp = Math.max(along * 0.5, hp.fwd * k);
        b.v = [fx * sp, hp.up * (0.75 + 0.25 * k), fz * sp];
        b.w = [0, 0, (rand() - 0.5) * 2.5];
        emit({ type: 'hop', racer: r.index });
      }
    }
  }

  function bot(r) {
    if (r.finishedStop) { r.botHolding = false; return; }
    if (race.phase === 'grid') {
      // wind on the grid up to the bot's target
      if (!r.botTarget) r.botTarget = r.temper.target + (rand() - 0.5) * 0.06 + (rand() < r.temper.greed ? 0.12 : 0);
      r.botHolding = r.wind < r.botTarget;
      return;
    }
    // coming up to something that needs torque?
    let need = 0;
    for (const f of FEATURES) {
      const ahead = (((f.s - r.lastS) % L) + L) % L;
      if (ahead < 0.32) need = Math.max(need, f.need);
    }
    if (r.botHolding) {
      if (r.wind >= r.botTarget) r.botHolding = false;
    } else if (r.wind < Math.max(r.temper.low, need * 0.9) && r.wind < 0.6) {
      // stop and wind, unless a feature needs us to keep going (on a ramp you would roll back)
      const g = ground(r.body.pos[0], r.body.pos[2]);
      const stopped = Math.hypot(r.body.v[0], r.body.v[2]) < 0.03;
      if (g.n[1] > 0.98 || stopped || r.wind <= 0.02) {
        r.botHolding = true;
        r.botTarget = r.temper.target + (rand() - 0.5) * 0.08 + (rand() < r.temper.greed ? 0.14 : 0);
      }
    }
  }

  function bookkeeping(r, h) {
    const b = r.body;
    const ns = nearestS(b.pos[0], b.pos[2], r.lastS);
    let d = ns.s - r.lastS;
    if (d > L / 2) d -= L; if (d < -L / 2) d += L;
    r.progress += d; r.lastS = ns.s; r.offLine = ns.d;
    const g = ground(b.pos[0], b.pos[2]);
    r.onSugar = g.tag === 'sugar' && b.contacts > 0;
    r.groundTag = g.tag;
    b.rollMul = 1;
    // wheels turn with the ground speed under them; the key turns back as the spring runs down
    const f = b.fwd(), vf = v3.dot(b.v, f);
    r.speed = vf;
    r.toy.wheels.forEach((w, i) => { r.wheelSpin[i] += (vf / w.r) * h * (b.brake ? 0 : 1); });
    // duck's legs follow the front wheel
    if (r.toy.legs) r.legs = legPose(r.toy, r.wheelSpin[0]);
    const lapNow = Math.floor(Math.max(0, r.progress) / L);
    if (lapNow > r.lap && !r.finished) {
      r.lap = lapNow;
      if (r.lap >= COURSE.laps) {
        r.finished = true; r.finishTime = race.time - (race.startTime || 0);
        race.finishOrder.push(r.index);
        r.place = race.finishOrder.length;
        emit({ type: 'finish', racer: r.index, place: r.place });
      } else emit({ type: 'lap', racer: r.index, lap: r.lap });
    }
    if (r.finished && !r.finishedStop && race.time - race.startTime - r.finishTime > 1.2) r.finishedStop = true;
    if (b.hitImpulse > 0.12) emit({ type: 'bump', racer: r.index, strength: b.hitImpulse });
    if (b.scrape > 0.05) emit({ type: 'scrape', racer: r.index, strength: b.scrape });
    b.hitImpulse = 0; b.scrape = 0; b.bumped = false;

    // fallen over or stuck: a hand puts it back on the line
    const up = b.up();
    r.upsideDown = up[1] < 0.35 ? r.upsideDown + h : 0;
    if (r.running && Math.abs(r.progress - r.lastProg) < 0.004) r.stuck += h; else { r.stuck = Math.max(0, r.stuck - h * 2); r.lastProg = r.progress; }
    // the bird has a weighted base: it always leans back to upright
    if (r.toy.upright) {
      const tilt = Math.acos(Math.max(-1, Math.min(1, up[1])));
      if (tilt > 0.01) {
        const ax = v3.norm(v3.cross(up, [0, 1, 0]));
        // more pull the further it leans, so it wobbles but never lies down
        const ang = tilt * Math.min(1, h * r.toy.upright * (0.4 + tilt));
        b.q = quat.mul(quat.axisAngle(ax, ang), b.q);
        b.w[0] *= 0.94; b.w[2] *= 0.94;
      }
    }
    // a gentle righting torque, as a weighted base would give
    if (up[1] < 0.75 && b.contacts > 0) {
      const ax = v3.cross(up, [0, 1, 0]);
      b.w = v3.add(b.w, v3.mul(ax, h * 30));
    }
    if (r.upsideDown > 1.4 || r.stuck > 2.2 || b.pos[1] < -0.2) {
      r.hand = 1;
      place(r, r.lastS + (r.stuck > 2.2 ? 0.05 : 0), r.lane);
      r.upsideDown = 0; r.stuck = 0;
      emit({ type: 'hand', racer: r.index });
    }
    if (r.hand > 0) r.hand = Math.max(0, r.hand - h * 1.5);
  }

  return race;
}

// Two-bone legs from the hip to a pedal on the front wheel's crank (duck on the trike).
export function legPose(toy, crank) {
  const L = toy.legs;
  const fw = toy.wheels[0].at;
  const rods = [], feet = [];
  for (const side of [1, -1]) {
    const a = crank + (side > 0 ? 0 : Math.PI);
    const pedal = [fw[0] + Math.cos(a) * L.crank, fw[1] - Math.sin(a) * L.crank, side * (0.0085)];
    const hip = [L.hip[0], L.hip[1], side * L.hip[2]];
    const d = v3.sub(pedal, hip), dist = Math.min(v3.len(d), L.thigh + L.shin - 1e-4);
    const dn = v3.norm(d);
    // knee bends forward and up
    const a1 = Math.acos(Math.max(-1, Math.min(1, (L.thigh * L.thigh + dist * dist - L.shin * L.shin) / (2 * L.thigh * dist))));
    const bend = v3.norm(v3.cross([0, 0, 1], dn));   // perpendicular in the side plane
    const knee = v3.add(hip, v3.add(v3.mul(dn, Math.cos(a1) * L.thigh), v3.mul(bend, -Math.sin(a1) * L.thigh)));
    rods.push(rodMat(hip, knee, 0.0016), rodMat(knee, pedal, 0.0013));
    const fm = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, pedal[0] + 0.002, pedal[1] - 0.0005, pedal[2], 1]);
    feet.push(fm);
  }
  return { rods, feet };
}
function rodMat(a, b, r) {
  const x = v3.sub(b, a), len = v3.len(x) || 1e-6, xn = v3.mul(x, 1 / len);
  const up = Math.abs(xn[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const z = v3.norm(v3.cross(xn, up)), y = v3.cross(z, xn);
  return new Float32Array([xn[0] * len, xn[1] * len, xn[2] * len, 0, y[0] * r, y[1] * r, y[2] * r, 0, z[0] * r, z[1] * r, z[2] * r, 0, a[0], a[1], a[2], 1]);
}
