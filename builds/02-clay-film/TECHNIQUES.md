# 02 Clay: techniques

A 14-second stop-motion film of plasticine, ray marched live in the browser (raw WebGL2, no
library). There is no Blender or ffmpeg on this PC, so the brief's "Cycles + Python + video" became
"a distance-field ray marcher + the JavaScript that poses each picture". Files: `src/film.js` (the
script shown beside the film), `src/shaders.js`, `src/render.js`, `src/main.js`, `src/sound.js`,
`engine/glkit.js`.

## The script: one pose per picture (`src/film.js`)
- 12 pictures a second, 168 in all. `picture(t)` floors time to the picture; the clay only moves
  12 times a second (on twos at 24) and the picture is held between.
- `SHOTS` is a list of shots, each with `from`, `to`, sound cues and `pose(t, n)`, which returns the
  shape kind and its numbers (centre, radii, how far grown, tilt, pour…). Every change of shape is
  a hand action the viewer can follow: rolled into a coil, the coil wound into a shell, squashed
  back to a lump, pulled into two, pressed back. Nothing morphs straight from one thing to another.
- `seed` changes when the hand touches the clay (new fingerprints and dents); `uPic` changes every
  picture (the boil). Holding `seed` still for a few pictures where the hand is off the clay
  keeps the surface still while it moves (the teapot pour).
- The panel beside the film is this file, loaded as text. Lines between `// ── shot: name` and
  the end of that shot's object are lit while that shot plays.

## Shapes as distance fields, one program per shape (`src/shaders.js`)
- `add(d, material, q, k)`: smooth union that also carries the material (four clay colours as a
  vec4 weight), the clay's own coordinates `gQ` (so marble and prints stick to the clay as it
  moves) and `gCrease` (how hard two parts were pressed together).
- Shapes: ball (rotated ellipsoid), coil (a rolled tube whose tail winds into an upright spiral
  shell; the spiral's distance takes the nearest of three turns, plus a round start cap so the
  distance does not jump where the angle wraps), split (two ellipsoids with a smooth union that
  tightens to nothing), teapot + cup (body, flat foot, spout of two round cones, a torus handle,
  lid; tipped over the foot's front edge), whale, rocket + cotton-wool puff.
- The hand: three thumb dents per `seed`, a static unevenness (`vnoise(gQ*1.1)`), and a boil that
  changes each picture (`vnoise(gQ*2.4 + uPic*7.31)`, amplitude 0.016).
- Surface: marble from a warped field (long thin streaks plus a few broad patches), fingerprints
  as broken ridges on small pads (bump only), wire-tool grooves, lint fibres, a few specks.
  Cracks only where `gCrease` is near 1 and only in some bends (a noise mask); none on the coil.
- Shading: wrap diffuse (red wraps furthest, as in wax), light through thin parts (inward taps of
  the distance field), a low GGX sheen, soft shadow by marching the clay towards the lamp.

## Making the Windows shader compiler cope (the hard part)
On Windows, WebGL runs through ANGLE on Direct3D, whose compiler unrolls loops and copies every
function call into the code. The first version took over 40 s to compile and hung the page.
- Loops start from a uniform zero (`for (int i = ZERO; ...)` with `uniform int uZero`), so the
  compiler cannot unroll them.
- One program per shape: `clayFS(shape)` puts `#define SHAPE n` on top and the clay function only
  contains that shape.
- One call of the clay function per program: the march to the clay, the normal (4 taps), the
  occlusion (5), the thinness (3) and the soft shadow all run as phases of one loop of 170 steps.
  This cut compile from 9–15 s to 2–8 s per shape.
- `createProgramsAsync` uses KHR_parallel_shader_compile and polls COMPLETION_STATUS every 30 ms.
  The set, lens and finish programs are built first; the six clay programs follow one at a
  time in film order. A picture whose clay is not ready waits and the last picture stays.

## Draw cost and safety on a weak GPU (`src/render.js`)
- The set never moves: drawn once, 8 jittered passes added into two RGBA16F targets (lamp light
  with depth in alpha; room light). Each picture only marches the clay inside its bounding sphere
  and lays the clay's shadow and occlusion over the kept set.
- Every draw is a slice of rows (8 per picture) so no single draw keeps the chip busy long.
- `finish()` reads one pixel of the screen to wait for the chip. Reading a float target as bytes
  is an error and does not wait: that bug let test loops queue work until the GPU reset.
- Resolution adapts (only once all programs are built): a picture must take under 95 ms and frames
  under 34 ms or the scale drops by 18%; with room to spare it rises 15% (at most 6 steps).
- A held picture refines: six more passes of the clay with the ray moved within the pixel,
  averaged by blending with a constant alpha of 1/(n+1).

## Lens and finish
- Depth of field: gather of 48 samples on a golden-angle spiral at half size, each pixel turning
  the spiral by interleaved gradient noise; a sample counts when its own blur reaches this pixel,
  and a sharp object cannot spread onto what is behind it. The finish smooths the blur with 9 taps.
- Finish: exposure with a small flicker per picture, Hejl–Dawson style filmic curve, warm grade,
  vignette, grain that changes each picture.
- Enlarging to the screen: an FXAA-style edge smoother, and a clamped light sharpen in flat areas.

## Sound (`src/sound.js`)
Brown noise through swept band-pass filters and sine thumps, one cue per hand action (squash,
roll, pinch, press, pull, creak, pour, dive, rise, puff, land), a small room reverb, silence
between. Nothing before "Enable sound".

## Test tools made for this build (in `tools/`)
- `cdp.py`: headless Edge on the real GPU over the DevTools protocol, standard library only.
  Page screenshots at any size, phone emulation with touch, keys, taps, waits on a JS condition,
  cache off. Use this for every later build on this PC.
- `capture.html` + `receive.py` + `shoot.sh`: a build's `__sheet` test handle renders stills and
  posts them to a local receiver.
- `compile-test.html` + `compile.sh`: time each shader program's compile.
