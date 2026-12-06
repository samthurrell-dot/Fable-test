// src/spectrum.js
// Colour from wavelengths, on the CPU, matching lambdaRGB() in the shader:
//   whiteBalance()        scale so that a flat spectrum, sampled the way the shader samples it, is white
//   filamentTint(K, ref)  RGB multiplier that turns the filament layer (gathered at ref kelvin)
//                         into the light of a filament at K kelvin
const L0 = 380, L1 = 720, STEPS = 340;

function g1(x, m, s1, s2) { const t = (x - m) / (x < m ? s1 : s2); return Math.exp(-0.5 * t * t); }
function cie(l) {
  return [
    1.056 * g1(l, 599.8, 37.9, 31.0) + 0.362 * g1(l, 442.0, 16.0, 26.7) - 0.065 * g1(l, 501.1, 20.4, 26.2),
    0.821 * g1(l, 568.8, 46.9, 40.5) + 0.286 * g1(l, 530.9, 16.3, 31.1),
    1.217 * g1(l, 437.0, 11.8, 36.0) + 0.681 * g1(l, 459.0, 26.0, 13.8),
  ];
}
function rgbRaw(l) {
  const [x, y, z] = cie(l);
  return [Math.max(0, 3.2406 * x - 1.5372 * y - 0.4986 * z), Math.max(0, -0.9689 * x + 1.8758 * y + 0.0415 * z), Math.max(0, 0.0557 * x - 0.2040 * y + 1.0570 * z)];
}
// Planck's law, relative (the constants cancel in every ratio used here)
function planck(lnm, K) { const l = lnm * 1e-9; return 1 / (Math.pow(l, 5) * (Math.exp(1.4388e-2 / (l * K)) - 1)); }

function integrate(fn) {
  const s = [0, 0, 0];
  for (let i = 0; i < STEPS; i++) { const l = L0 + (L1 - L0) * (i + 0.5) / STEPS, w = fn(l), c = rgbRaw(l); for (let k = 0; k < 3; k++) s[k] += c[k] * w / STEPS; }
  return s;
}
let wb = null;
export function whiteBalance() {
  if (!wb) { const s = integrate(() => 1); wb = s.map((x) => 1 / x); }
  return wb;
}
const LUM = [0.2126, 0.7152, 0.0722];
const lum = (c) => c[0] * LUM[0] + c[1] * LUM[1] + c[2] * LUM[2];
const cache = new Map();
function filamentRGB(K) {
  const key = Math.round(K / 10);
  if (!cache.has(key)) { const W = whiteBalance(); const s = integrate((l) => planck(l, K)); cache.set(key, s.map((x, i) => x * W[i])); }
  return cache.get(key);
}
// Brightness is compressed (a power of the true ratio) so a dull red filament still reads on
// screen: the true visible output at 900 K is about a ten-thousandth of that at 2700 K.
const BRIGHT_POWER = 0.42;
export function filamentTint(K, ref) {
  const c = filamentRGB(K), r = filamentRGB(ref);
  const lc = lum(c), lr = lum(r);
  const level = Math.pow(lc / lr, BRIGHT_POWER);
  // the filament layer was gathered as white light: give it the colour of K, at the compressed level
  return [0, 1, 2].map((k) => (c[k] / lc) * level);
}
