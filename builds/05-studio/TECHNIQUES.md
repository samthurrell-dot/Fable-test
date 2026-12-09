# 05 – the studio: techniques

Raw WebGL2, no libraries. The room is made in code, its light is baked once and shipped as two
PNG atlases, and the live page draws the baked room plus a few live parts. The computer inside is
plain DOM, so its text is sharp.

## src/room.js – one description, two uses
Every part is a simple solid (box, sphere, cylinder, open tube). Each gives a mesh to draw and a
primitive for the baker to trace, so what casts light and shadow in the bake is exactly what you
see. Each mesh face gets its own chart in one 2048² light atlas (texels per metre set per part),
so the bake spends texels where the eye is; small fiddly parts (leaves, cables) are lit per vertex,
each vertex owning one atlas texel.

## src/bake.js and src/bakeworker.js – baking the light on the CPU
Why the CPU: the same path tracer on the graphics chip (`?bake=N&gpu`) lost the WebGL context on
this Intel chip even in 512² tiles. On the CPU, Web Workers (one per core) trace every texel
against the room's primitives: direct light from the floor lamp, the LED strips, the monitor and
the dusk sky through the window (four light samples at the first hit), then bounces. Two layers:
the room's light, and the monitor's own light, so the page can fade the monitor's glow in when it
flickers on without baking twice.
- **Denoise:** an edge-aware à-trous filter guided by each texel's position and normal. A
  neighbour's weight falls with its distance off the texel's plane (sigma 1 cm, growing with the
  step) and gently with straight-line distance (60 cm). Mistake fixed: weighting by straight-line
  distance with a fixed width never smoothed coarse charts, whose texels are far apart, so the
  first bakes were speckled. Direct light uses steps 1, 2, 4; bounced light 1 to 32.
- **Then:** dilation so bilinear lookups never see empty texels, and an 8-bit encoding (square
  root of value over a range, dithered) into the PNGs.
- Cost: 32 passes, 24 minutes on this PC (4 cores). `?bake=N` bakes in the page and keeps the
  result in `window.__bake`; if the PNGs are missing the page bakes a quick version itself.

## src/shaders.js and src/render.js – the live room
Baked light times each material's pattern (walnut, oak floor, rug, felt, plaster, metals,
ceramics, paper, leaves), made in the shader so nothing needs textures. Live on top: the monitor
and laptop pictures (2D canvases uploaded as textures), the monitor's glow faded in, dust in the
lamp light, a plant that sways, reflections on glass. Adaptive resolution: down by 7 % while frames
are over 1/40 s, back up slowly when under 1/55 s.

## src/main.js – the visit
A slow held camera with a little parallax from the pointer; portrait screens step back and widen.
The monitor turns on like a tube 1.1 s after the room appears: a bright line opening out, two
flickers, then steady. Hovering names what is under the pointer; a click on a shelf object opens
its card (each one is a build in this repo); a click on the monitor flies the camera into the screen
until the screen is the window, then hands over to Studio OS. Escape or "Back to the room" flies out.
Test handles: `?t=<s>`, `?view=room|desk|shelf|window|os`, `?flat=1`, `?bake=N`.

## src/os – Studio OS
A boot, a desktop with a clock, a dock, windows that drag, resize and stack. Programs: Notes (the
about text), Terminal (help, ls, cat, open, builds, whoami, fortune, weather, sudo and more), Paint
(its picture can become the wallpaper), Drum pad, Patch cable (a small puzzle), Videos (the builds),
Settings (wallpapers, accent colour). The desktop is also painted onto the monitor's canvas, so the
flight in ends on the same picture. Settings are kept in localStorage.
Mistake fixed: an author `display` rule undid the `hidden` attribute, so the boot screen never left.
The page now has `[hidden] { display: none !important }`.

## Sound
WebAudio only, after "Enable sound": the monitor's click, the flight, a card, the boot, and the
drum pad. Silent at rest.

## src/os/sheets.js – Sheets and Cells XP
One canvas draws the whole sheet. The desktop sheet is a fixed 72 x 46 grid; cell width and height
are each the largest whole number of pixels that fits, so gridlines stay crisp. Cells XP is drawn
in immediate mode, back to front: `fill(x, y, w, h, colour, formula)` paints a block of cells and
writes its formula into a per-cell array; `text()` writes over the cells; later layers cover earlier
ones, text and all, so overlapping windows just work. Gridlines go over everything at the end.
Clicks use the hit list built by the previous frame (topmost first); a hit can have `click`, or
`down` that returns `{ move, up }` for drags. Wallpapers are made once per kind from value noise
(clouds, hill shading) and cached. Notepad typing goes through a hidden textarea so phones get a
keyboard. Mistake fixed: a catch-all hit pushed after the start menu's items sat on top of them.
