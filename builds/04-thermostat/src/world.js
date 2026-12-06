// src/world.js
// Which segments are on, from the set temperature (0..40 whole degrees), the way the dial was
// last going (up: spring; down: autumn), the game tick (the LCD's own slow clock) and any secret
// that is showing. Pure: the same inputs always give the same picture.
import { DIGIT_PARTS, FLAKES, CLUSTERS } from './art.js';

export const TICK = 0.38;          // seconds per LCD step (the figures move on this clock)

// Nine secrets, each a small puzzle in the little world: something you can see that wants
// something, and a tap (or two, or a turn of the ring) that gives it. Each needs the right season
// as well, and most answer a near miss in a way that points to the answer. `len` is how many
// LCD ticks each plays for.
export const SECRETS = [
  { id: 'hedgehog', len: 14, name: 'The hedgehog wakes up in spring', clue: 'Something is sleeping off the winter under the tree. Wake it in spring, not before.' },
  { id: 'eight', len: 12, name: 'A figure of eight, for the applause', clue: 'The skater only shows off for applause.' },
  { id: 'rainbow', len: 14, name: 'A rainbow: sun and rain at once', clue: 'When the sun and the rain are out together, the sun has something to show you.' },
  { id: 'feed', len: 12, name: 'Feeding the ducks', clue: 'Someone on the pond is hungry. Who has the bread?' },
  { id: 'cat', len: 8, name: 'The cat goes out after the rain', clue: 'Someone in the house hates getting wet. Let them out once the rain stops.' },
  { id: 'heart', len: 10, name: 'The frog prince gets his kiss', clue: 'A prince is waiting on the pond for a kiss.' },
  { id: 'shades', len: 14, name: 'The sun borrows some shades', clue: 'The sun is squinting in the heat. Someone down there could lend it something.' },
  { id: 'crack', len: 12, name: 'A fish escapes through the ice', clue: 'Knock three times on the thickest ice.' },
  { id: 'snap', name: 'Cold snap: 40 to 0 in two seconds', clue: 'Give the snowman a summer he will remember: hottest to freezing in under two seconds.' },
];
export const secretLen = (id) => (SECRETS.find((s) => s.id === id) || {}).len || 12;

const band = (d, a, b) => d >= a && d <= b;

// d: whole degrees; trend: +1 or -1; k: tick count; secret: id or null; secretK: ticks since it began;
// mode: { set: bool (SET shows, blinking), auto: bool }
// Things in the scene the viewer can tap, and what each does for a moment. A poke is
// { what, age } with age in half-ticks since the tap (the figures jump on a quicker beat).
export const POKE_STEPS = 10;
// hogAwake: the hedgehog has been woken this year (it sleeps again once it freezes)
export function segmentsOn(d, { trend = 1, k = 0, secret = null, secretK = 0, mode = {}, pokes = [], hogAwake = false } = {}) {
  const on = [];
  const add = (...n) => on.push(...n);
  // ---- the instrument
  for (let i = 1; i <= d; i++) add('gauge-' + i);
  const tens = Math.floor(d / 10), units = d % 10;
  if (tens > 0) for (const c of DIGIT_PARTS[tens]) add('d1-' + c);
  for (const c of DIGIT_PARTS[units]) add('d2-' + c);
  add('degc');
  if (mode.set && k % 2 === 0) add('label-set');
  if (mode.auto) add('label-auto');
  if (d <= 2) add('icon-frost');
  if (d >= 33 && k % 2 === 0) add('icon-sun');

  // ---- always there
  add('ground-1', 'ground-1b', 'ground-2', 'ground-4', 'hill', 'house-walls', 'house-roof', 'house-chimney', 'house-door', 'house-windows', 'tree-trunk', 'tree-branches', 'pond');
  add('ground-3');

  // ---- weather
  if (d <= 6) add('cloud-snow');
  const flakes = Math.max(0, 16 - d * 3);          // 16 at 0, none from 6
  FLAKES.forEach((_, i) => { if (i < flakes && (i + k) % 2 === 0) add('flake-' + (i + 1)); });
  if (band(d, 7, 15)) {
    add('cloud-rain');
    if (band(d, 8, 14)) add(k % 2 ? 'rain-a' : 'rain-b');
  }
  const storm = band(d, 26, 28);
  if (storm) { add('cloud-storm'); if (k % 2) add('rain-storm'); if (k % 5 === 2) add('lightning'); }
  if (d >= 12) add('sun');
  if (d >= 15) add('sun-eyes');
  if (d >= 18) add('rays-a');
  if (d >= 24) add(d >= 34 && k % 2 ? 'rays-c' : 'rays-b');
  if (d >= 30 && d < 34) add('rays-c');
  // in the worst heat the sun screws its eyes up against the glare
  if (d >= 34 && k % 3 === 1 && secret !== 'shades') { const i = on.indexOf('sun-eyes'); if (i >= 0) on.splice(i, 1); }
  if (secret === 'shades') { const i = on.indexOf('sun-eyes'); if (i >= 0) on.splice(i, 1); add('sun-shades'); }
  if (band(d, 5, 9)) add('geese-' + (1 + (k % 2)));
  if (band(d, 18, 30)) add('swallow-' + (1 + (k % 3)));
  if (secret === 'rainbow') add('rainbow');

  // ---- house
  if (d <= 4) add('roof-snow');
  if (d <= 12) add('house-curtains');
  if (d <= 9) { const p = k % 4; for (let i = 1; i <= 3; i++) if (i <= p) add('smoke-' + i); }
  if (d <= 4) for (let i = 1; i <= 4; i++) add('icicle-' + i);
  if (d <= 1) for (let i = 1; i <= 4; i++) add('icicle-long-' + i);
  if (band(d, 4, 6)) add(k % 2 ? 'drip-1' : 'drip-2');
  if (d <= 5) add('hill-snow');
  // a bird hops between its perches
  if (band(d, 9, 33)) {
    const perch = ['bird-roof', 'bird-chimney', 'bird-hill'][Math.floor(k / 4) % 3];
    if (!(perch === 'bird-chimney' && d <= 9)) add(perch);
  }

  // ---- tree: buds, blossom, leaves cluster by cluster; turning down they fall
  const n = CLUSTERS.length;
  if (trend > 0) {
    if (band(d, 6, 10)) for (let i = 1; i <= Math.min(n, (d - 5) * 2); i++) add('bud-' + i);
    if (band(d, 9, 12)) for (let i = 1; i <= Math.min(n, (d - 8) * 2); i++) add('blossom-' + i);
    const leaves = Math.max(0, Math.min(n, d - 12));
    for (let i = 1; i <= leaves; i++) add('leaves-' + i);
  } else {
    // autumn: leaves thin out as it gets colder and drift down
    const leaves = Math.max(0, Math.min(n, d - 6));
    for (let i = 1; i <= leaves; i++) add('leaves-' + i);
    if (band(d, 7, 16)) { add('fall-' + (1 + (k % 3)), 'fall-' + (4 + ((k + 1) % 3))); }
  }
  // summer fruit sits in the middle of the leaves
  if (band(d, 22, 31)) for (let i = 1; i <= Math.min(4, d - 21); i++) add('apple-' + i);
  if (d >= 37) { for (const i of [3, 6]) { const j = on.indexOf('leaves-' + i); if (j >= 0) on.splice(j, 1); } }
  // the hedgehog sleeps under the tree, curled up, from the first cold until someone wakes it in
  // spring; woken, it uncurls, has a look round and walks off
  if (secret === 'hedgehog') { const p = secretK; if (p < 3) add('hedgehog'); else if (p < 5) add('hedgehog-up'); else if (p < 12) add(p % 2 ? 'hedgehog-walk-1' : 'hedgehog-walk-2'); }
  else if (!hogAwake && d <= 14) add('hedgehog');

  // ---- pond
  if (d <= 4) add('ice');
  if (band(d, 3, 4)) add('ice-crack');
  if (d <= 2) {
    if (secret === 'eight') { add('figure-eight', 'skater-' + (k % 2 ? 1 : 4)); if (k % 2) { const i = on.indexOf('snow-arms'); if (i >= 0) on.splice(i, 1); } }
    else add('skater-' + (1 + (k % 6 < 4 ? k % 6 : 6 - (k % 6))));
  }
  // tapped secrets: the person throws bread and the duck comes to eat; three knocks break the ice
  const tapSecret = secret === 'feed' || secret === 'crack';
  if (band(d, 5, 35)) add('ripple-' + (1 + (k % 3)));
  if (band(d, 10, 26)) add('duck-' + (1 + (Math.floor(k / 2) % 2)));
  if (band(d, 16, 30)) { const f = k % 7; if (f >= 1 && f <= 3) add('fish-' + f); }
  if (band(d, 14, 34)) add('lilypad');
  if (band(d, 20, 32)) add('frog');
  if (d >= 38) { const i = on.indexOf('pond'); add('pond-dry'); if (i < 0) add('pond'); }
  for (let i = 1; i <= 3; i++) {
    if (band(d, 6, 36)) add('reed-' + i);
    if (band(d, 13, 34)) add('reed-tall-' + i);
    if (band(d, 18, 34)) add('cattail-' + i);
  }
  for (let i = 1; i <= 4; i++) if (band(d, 5 + i, 36)) add('tuft-' + i);

  // ---- the person
  add('person-head', 'person-body', 'person-legs', 'person-arm-left');
  const rain = band(d, 8, 14);
  if (d <= 7) { add('person-scarf'); add(k % 2 ? 'scarf-tail-1' : 'scarf-tail-2'); }
  if (rain) add('person-arm-up', 'umbrella', 'umbrella-handle'); else add('person-arm-down');
  if (d >= 24) add('person-shades');
  if (band(d, 28, 34)) {
    add('ice-cone');
    const st = d - 28;                       // 0..6
    if (st <= 1) add('ice-scoop-top');
    if (st <= 3) add('ice-scoop-base');
    if (st === 1) add('ice-drip-1');
    if (st === 2) add('ice-drip-1', 'ice-drip-2');
    if (st === 3) add(k % 2 ? 'ice-drip-2' : 'ice-drop');
    if (st >= 4) add('ice-puddle');
  }
  if (d >= 35) add(k % 2 ? 'sweat-1' : 'sweat-2');
  if (d >= 36) { add('fan'); if (k % 2) add('fan-wave'); }
  // the kiss: the person's heart beats, and the frog is gone (a prince now, off the panel)
  if (secret === 'heart') { const p = secretK % 4; if (p === 0) add('heart', 'heart-beat'); else if (p === 1) add('heart-small'); else if (p === 2) add('heart'); else add('heart-small'); }
  if (secret === 'shades') { const i = on.indexOf('person-shades'); if (i >= 0) on.splice(i, 1); }

  // ---- flowers (each bed a degree behind the last)
  for (let i = 0; i < 3; i++) {
    const s = d - (12 + i), f = `flower-${i + 1}-`;
    if (s < 0 || s > 23) continue;
    add(f + 'leaves');
    if (s >= 2) add(f + 'stem');
    if (s >= 2 && s <= 18) add(f + 'bud');
    if (s >= 4 && s <= 18) add(f + 'petals');
    if (s >= 19) add(f + 'droop');
  }

  // ---- the right front: snowman, parasol, cactus
  if (d <= 6) add('snow-base');
  if (d <= 5) add('snow-middle', 'snow-arms');
  if (d <= 4) add('snow-head', 'snow-nose');
  if (d <= 4) add(secret === 'snap' ? 'snow-shades' : 'snow-eyes');
  if (d <= 3) add('snow-hat');
  if (band(d, 5, 7)) add('snow-puddle');
  if (band(d, 26, 36)) add('parasol', 'parasol-pole', 'deckchair');
  if (d >= 36) add('cactus');
  if (d === 38) add('cactus-bud');
  if (d >= 39) add('cactus-flower');

  // ---- the black cat walks across
  if (secret === 'cat') { const p = Math.floor(secretK / 2); if (p < 3) add('cat-' + (p + 1)); }

  const drop = (name) => { let x; while ((x = on.indexOf(name)) >= 0) on.splice(x, 1); };
  if (secret === 'heart') drop('frog');
  if (tapSecret) {
    const p = secretK;
    if (secret === 'feed') {
      if (p < 2) { drop('person-arm-down'); drop('umbrella'); drop('umbrella-handle'); drop('person-arm-up'); add(p === 0 ? 'person-arm-up' : 'person-arm-down'); }
      for (let i = 1; i <= 3; i++) { drop('ripple-' + i); drop('fish-' + i); }
      if (p >= 1 && p < 4) add('ripple-' + p);                   // the crumbs land
      // the duck paddles over toward the crumbs and dips for them (its two places overlap, so
      // it is only ever in one)
      drop('duck-1'); drop('duck-2');
      if (p === 2) add('duck-2');
      else if (p >= 3 && !(p >= 5 && p <= 9 && p % 2)) add('duck-1');
      if (p >= 5 && p < 8) add('fish-' + (p - 4));               // a fish wants some too
    } else {
      drop('ice'); add('ice-crack');
      for (let i = 1; i <= 3; i++) { drop('ripple-' + i); drop('fish-' + i); }
      if (p < 9) add('ripple-' + (1 + (p % 3)));
      if (p >= 2 && p < 5) add('fish-' + (p - 1));                // out through the hole
      if (p >= 5 && p < 9) add('fish-under-ice');
    }
  }

  // ---- taps on the scene: each thing answers for a moment, with the segments it already has
  for (const { what, age } of pokes) {
    if (age < 0 || age >= POKE_STEPS) continue;
    if (what === 'person') {
      // a wave (with the umbrella up, a twirl of it)
      if (on.includes('umbrella')) { if (age % 2) drop('umbrella'); }
      else { drop('person-arm-down'); drop('person-arm-up'); add(age % 2 ? 'person-arm-down' : 'person-arm-up'); }
    } else if (what === 'house') {
      // someone inside: the curtains go across and back, and the chimney puffs
      if (age < 6) { if (on.includes('house-curtains')) drop('house-curtains'); else add('house-curtains'); }
      for (let i = 1; i <= 3; i++) drop('smoke-' + i);
      const puff = Math.min(3, Math.floor(age / 2) + 1);
      if (age < 8) for (let i = 1; i <= puff; i++) add('smoke-' + i);
    } else if (what === 'pond') {
      if (d <= 4) { add('ice-crack'); if (age >= 3 && age < 8) add('fish-under-ice'); }
      else if (d >= 38) { if (age % 2) add('ripple-1'); }
      else {
        for (let i = 1; i <= 3; i++) { drop('ripple-' + i); drop('fish-' + i); }
        if (age < 3) add('ripple-' + (age + 1));
        else if (age < 6) add('fish-' + (age - 2));
        else if (age < 9) add('ripple-' + (9 - age));
      }
    } else if (what === 'tree') {
      // a shake: leaves (or snow) come down, two at a time
      for (let i = 1; i <= 6; i++) drop('fall-' + i);
      if (age < 9) add('fall-' + (1 + (age % 3)), 'fall-' + (4 + ((age + 1) % 3)));
    } else if (what === 'snowman') {
      // tips his hat, waves his twig arms and blinks
      if (age >= 1 && age <= 5) drop('snow-hat');
      if (age % 2 && age < 7) drop('snow-arms');
      if (age === 5) { drop('snow-eyes'); drop('snow-shades'); }
    } else if (what === 'skater') {
      // a quick run along the ice, and a twirl at the end
      for (let i = 1; i <= 4; i++) drop('skater-' + i);
      add('skater-' + (age < 4 ? age + 1 : age < 8 ? 4 - (age % 2) : 1 + (age % 4)));
    } else if (what === 'bird') {
      // the bird on its perch takes off, flies over and comes back
      if (age < 7) { drop('bird-roof'); drop('bird-chimney'); drop('bird-hill'); }
      if (age < 6) add('swallow-' + (1 + (age % 3)));
    } else if (what === 'flock') {
      // the flock flaps hard and the swallows dart about
      if (on.some((n) => n.startsWith('geese'))) { drop('geese-1'); drop('geese-2'); add('geese-' + (1 + (age % 2))); }
      if (on.some((n) => n.startsWith('swallow'))) { for (let i = 1; i <= 3; i++) drop('swallow-' + i); add('swallow-' + (1 + (age % 3))); }
    } else if (what === 'ducks') {
      // the ducks upend, tails up, and ripples spread
      if (age % 2) { drop('duck-1'); drop('duck-2'); }
      if (age < 6) { drop('ripple-3'); if (age % 3 !== 2) add('ripple-3'); }
    } else if (what === 'hedgehog') {
      // too early: it twitches in its sleep and stays curled up
      if (age === 1 || age === 3) drop('hedgehog');
    } else if (what === 'frog') {
      // a hop off the lily pad and back, with a splash
      if (age >= 1 && age <= 4) drop('frog');
      if (age >= 2 && age <= 4) { drop('ripple-1'); drop('ripple-2'); drop('ripple-3'); add('ripple-' + (age - 1)); }
    } else if (what === 'sky') {
      if (on.includes('sun-eyes') && (age === 1 || age === 3)) drop('sun-eyes');            // a wink
      if (on.includes('sun')) { drop('rays-a'); drop('rays-b'); drop('rays-c'); add(['rays-a', 'rays-b', 'rays-c'][age % 3]); }
      else if (d <= 6) FLAKES.forEach((_, i) => { if ((i + age) % 2 === 0) add('flake-' + (i + 1)); });
      else if (on.includes('cloud-rain')) add(age % 2 ? 'rain-a' : 'rain-b');
    }
  }
  return [...new Set(on)];
}
