# 06 – the glass lightbulb: techniques

Raw WebGL2, no libraries. One big fragment shader (`src/scene.js`) is the whole renderer; small
engines in `engine/` gather its samples and finish the picture.

## engine/pathtrace.js – progressive gathering
The shader reads the running mean and writes `mix(previous, sample, blend)` into float targets
(ping-pong). At rest the blend is 1/n, so the targets hold the exact mean of n samples. While the
view moves the blend has a floor of 0.35, so old samples fade quickly and the preview never smears;
when the view stops, the count starts again. Two layers at once (multiple render targets).

## The two light layers (the switch never resets the picture)
Layer 0 gathers light from the soft boxes; layer 1 gathers light from the filament at a reference
temperature (2700 K). The page mixes them as `studio + tint(T) × filament`, where `tint` is the
colour of a black body at T relative to 2700 K (`src/spectrum.js`, Planck's law through the CIE
curves). So the switch, the warm-up from dull red to white and the dimmer change the picture at
once without throwing away samples.

## src/scene.js – the bulb and the path
- **Shapes:** analytic where possible. The globe is two spheres (thin shell, 0.7 mm wall); the
  neck is two quadric pieces of revolution per surface (radius squared quadratic in height), joined
  smoothly and meeting the globe at its slope; stem, pinch, rod and bead are a cylinder, an
  ellipsoid, a capsule and a sphere; wires and the filament are capsules (constant tables). Only the
  threaded base is a marched signed distance (a bounding cylinder first; normals from four taps).
- **Glass:** Fresnel on every surface, refraction, absorption over the distance travelled inside.
  Dispersion only in thick glass: a path picks one wavelength at its first refraction through the
  stem, pinch, rod or bead, weighted so the spectrum averages to white. (Dispersion in the thin
  shell made rainbow speckle and is invisible in a real bulb.)
- **Flaws:** faint dust specks and a mould seam on the outside of the globe; the pinch at the stem.
- **The filament:** a chain of capsules with a coiled-coil pattern in its normal and brightness, so
  the coil shows cold as well as lit.
- **Light sampling:** each rough bounce samples one soft box (picked by power) and one point on the
  filament, with shadow rays that pass through glass with a loss. Soft-box reflections in the glass
  are looked up along the mirror direction every time (clean reflections), and a later hit on a box
  along that path is not counted twice.
- **Floor:** a dark slate with a clear coat inside a huge bowl (a studio cove, no horizon line).

## The Windows shader build (first visit)
On Windows the browser hands the shader to Direct3D's compiler, and the first visit pays for it.
Measured on this PC (Intel UHD 615), fresh profile:
- The marched neck (48 steps plus 6 bisection steps, twice) together with the rest of the bulb
  made the first draw stall for over a minute after the program reported itself built. Without the
  neck it was fine. Replacing the march with exact quadric pieces: built in 9 s, eight samples by
  15 s, no stall.
- Loops start from a `uZero` uniform so the compiler cannot unroll them (from build 07).
- A finished still of the hero view (`share/poster.jpg`) shows at once behind the canvas, sized to
  match the live lens, and the live picture fades in over it at 12 samples. Revisits use the
  browser's shader cache and start in under a second.

## engine/post.js – the camera end
Mix the layers, glare from a chain of half-size blurs above a soft threshold, a film tone curve,
a little vignette and grain.

## src/main.js
- Drag to orbit (with a little inertia), wheel to move in. Space or the button for the switch; the
  dimmer scales the filament layer.
- With nobody touching it, the bulb turns itself on after a moment and then cycles slowly.
- Tall screens: the lens widens so the whole bulb fits across.
- Test handles: `?t=<s>` freezes the switch timeline, `?view=hero|low|side|top|detail`,
  `?spp=<n>` stops at n samples, `?scale=<f>` internal resolution, `?strip=neck,fil,base,dust`
  builds the shader without those parts (to find what makes the build slow), `?dbg` times the first
  frames.

## Sound
Only after "Enable sound": the switch's snap, a soft detent on the dimmer, the tick of glass as the
bulb cools. Silent at rest.
