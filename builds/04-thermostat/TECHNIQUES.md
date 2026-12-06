# 04 The thermostat: techniques

A round wall thermostat photographed on a painted wall. Its face is a 1980s reflective
twisted-nematic LCD with 259 fixed segments; the ring turns 0 to 40 °C and a little world of
segments lives through the year. Raw WebGL2, no libraries, no downloads: the room, the window and
the paint are made in code. See ROUNDS.md for what changed when.

## Files
| File | What it does |
|---|---|
| `engine/lcd.js` | The LCD engine: segments drawn once as stamps, a target and a level per segment, the fade, the ghost layer, an overlap checker. Reusable for any segment display. |
| `engine/glkit.js` | Compile programs, set uniforms by name (copied from build 03). |
| `src/art.js` | Every segment as a few lines of drawing (`S(name, d => …)`), plus the printed mask round the panel. |
| `src/world.js` | `segmentsOn(d, {trend, k, secret, secretK, mode})`: which segments are on. Pure, so stills and tests are exact. The secrets (nine since round 7, each a small puzzle: a thing on the panel that wants something, a tap or two taps in a row, and the right season; plus the cold snap). |
| `src/shaders.js` | Scene (ray marched device, wall, shadow, glass, LCD), the paint bake, the finishing pass. |
| `src/render.js` | Targets, textures, the draw. |
| `src/sound.js` | Detent click, piezo chirp, short tunes, all made with WebAudio; muted until asked. |
| `src/main.js` | The ring (drag, wheel, keys), the idle year, secrets, the light, the adaptive scale. |
| `demo/segments.html` | All on / ghosts / one at a time, and the overlap list. |

## The LCD engine (`engine/lcd.js`)
- **Segments are stamps, not shapes per frame.** Each segment is drawn once into its own small
  canvas (a first pass measures its bounding box). Every frame the stamps are drawn with
  `globalAlpha = level` onto one "on" canvas, which is uploaded as an R8 texture with mipmaps.
  Uploading only when a level changed keeps a still panel free.
- **The fade is asymmetric:** liquid crystal turns on faster than it relaxes. On 28 ms, off 50 ms
  (exponential), which reads as "about 100 ms" to the eye and gives the slight smear of real LCDs.
- **Ghosts:** all segments drawn once into a second texture. The shader darkens the backplane a
  little where a segment is off (5 % head on, up to 23 % at a slant), as real panels show their
  electrodes when you tilt them.
- **Drawing kit:** circle, ring (with arc), ellipse, poly, line, rect, SVG path, stroked path,
  text and `cut` (destination-out, for gaps inside a segment such as windows or gore lines).
  Coordinates are 0-1000 across the panel.
- **Overlap checker:** `findOverlaps(lcd, minPx)` counts pixels shared by each pair of stamps. A
  real panel has one electrode layer, so two segments on at once must never touch; run it after
  every art change (the demo page lists the pairs).

## The world (`src/world.js`, `src/art.js`)
- Every degree changes something: gauge block, digits, and a band rule for each thing (snow
  0-6, snowman melts a part per degree, rain 7-15, sun from 12, eyes 15, rays 18/24/30, storm
  26-28, apples 22-31, flowers a degree apart, parasol 26-36, cactus flowers 38-39 …).
- **Turning up is spring, turning down is autumn**: buds, blossom then leaves going up; leaves
  then falling leaves going down. The same degree looks different by the way you came.
- **One slow clock** (`TICK` 0.38 s) moves everything: snow falls in two alternating sets, rain,
  smoke, the skater, geese, swallows, ripples, fish. LCD figures move in steps, never smoothly.
- **Secrets** are puzzles (round 7): `poke()` in main.js checks the thing tapped, the one tapped
  just before (within 4 s), the season and the weather. Each is a short animation on its own clock
  (`secretK`) for `len` ticks. Found ones are kept in localStorage (`thermostat-secrets-2`).
- **Power-on test:** all segments on for 0.8 s at load, as every LCD of the time did; again for
  2.4 s when the ninth secret is found.

## The photograph (`src/shaders.js`)
- **Device** is a revolved profile SDF (plate, ring, body) ray marched inside a bounding
  cylinder, with 180 knurl ridges displacing the ring's side band (they turn with the ring) and
  a filled groove as the pointer.
- **Brushed steel top:** nine environment samples spread along the radius (lathe grooves give a
  highlight stretched across them) plus faint concentric hash lines.
- **Environment made in code:** a dim room, a four-pane window round the key direction, the
  photographer's soft box near the camera (the glass sheen), a fill card, and the wall itself
  behind. No HDRI.
- **Wall paint** baked once into a 2048 tileable texture (periodic noise), mipmapped with
  anisotropic filtering; lit with a window fall-off that is warmer where strong.
- **Soft shadow** of the device: a stack of discs along the light's slant, each a soft disc
  test, so it widens with distance from the wall. No shadow map.
- **The LCD:** the segment layer sits half a millimetre above the reflector, so each dark
  segment casts a blurred shadow offset by (light slant − view slant) × depth (a mip-blurred
  lookup). The backplane is grey-green with faint mottle and goes yellower toward the edge.
  A twisted-nematic cell has a best viewing side: from above or across, the backplane browns and
  the segments wash out toward blue, contrast falling from 0.97 to 0.7.
- **Glass:** Fresnel reflection of the environment, a smudge (fbm) that blurs the reflection,
  sparse dust.
- **Light follows the season:** the key light's height, colour and strength come from the dial
  (low and cool at 0, high and warm at 40, greyer in rain), eased over half a second; each LCD
  lightning frame flashes the room.
- **Finish:** slight colour fringe to the corners, vignette, filmic curve, grain.

## Cost (Intel UHD 615 laptop)
- 1920x1080: 56-57 fps at scale about 1.0 once settled; the frame is about 18-23 ms of GPU work.
- Adaptive scale: an average of frame times that ignores one-off stalls (over 60 ms); down 7 %
  if slower than 36 fps, up 6 % after 1.5 s faster than 50 fps; 0.55 to 1; phones start at 0.7.
- A still panel with no motion is not redrawn (camera, ring, light and LCD form the signature).
- DPR capped at 2; the LCD texture is 1536 square (1024 on phones).

## Mistakes fixed
- The panel came out cream: the backplane needs to be dark grey-green in linear light (0.18,
  0.2, 0.16) before the curve.
- The wall went black far to the side: a light fall-off term went below zero. Clamp it.
- The auto-scaler fell to half scale on this PC from stalls, not from slow frames. Ignore spikes.
- Roof snow sat inside the roof: the outward normal's sign was flipped for one slope.
- Tree clusters read as flowers (lumps round a hole); foliage puffs with uneven lumps read as leaves.
- `?t=` freezes the clock, so secret animations do not move in stills: test them without it.
- Not fixed: some segments that are never on together still share space (the pond's frames,
  blossom inside leaves, the secrets' frames). A real panel could not; it shows during the
  power-on test.
