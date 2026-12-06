# 06 – the glass lightbulb: rounds

A clear filament bulb on a studio cove, path traced live in one fragment shader: thin-shell globe,
solid glass stem and pinch, dispersion in the thick glass only, a coiled filament that warms from
red to white, soft boxes seen in the glass. The switch and the dimmer never reset the picture: the
studio light and the filament light accumulate in two layers and are mixed at display.

## v1 (6 Dec 2026)
Fixed during v1, each seen in a still: white dots (NaN in the running average), a smoky globe (the
wrong medium inside the inner shell), a hard horizon (now a cove), grainy reflections of the soft
boxes (looked up along the mirror direction), rainbow speckle (dispersion only in thick glass),
the filament tint (now the colour of the temperature scaled by its brightness).

**How it was checked:** stills at five views read one by one in headless Edge on this PC.
Not yet: frame rate at 1920×1080, the phone, rounds.

## Round 1 (6 Dec 2026): the first visit
No words from Sam yet on this build. The first-minute check on a fresh profile found the faults.

**Three weakest things**
1. On `main` the shader did not build at all (`boxFall` used before it was declared): a black page.
2. A newcomer waited 33 s for the first picture, and in later runs the page stopped drawing after
   three frames for over a minute (the whole page froze, buttons included).
3. On a phone the bulb was wider than the screen, and one swipe spun it half way round.

**What changed**
- The declaration moved above its first use (committed on its own at once).
- Found the freeze with a switch that builds the shader without each part (`?strip=`): the
  marched neck together with the rest of the bulb. The neck is now two exact quadric pieces per
  surface (radius squared quadratic in height, joined smoothly, meeting the globe at its slope):
  no stepping. Wires and filament points are constant tables, not arrays filled per pixel. The
  base's normal uses four taps in a loop, the neck's is exact.
- A finished still of the hero view (`share/poster.jpg`, 300 samples) shows at once behind the
  page, sized to the live lens, with the edges faded on tall screens; the live picture fades in at
  12 samples.
- Tall screens widen the lens so the bulb fits across. Inertia after a drag is the same at any
  frame rate and about three times the last move (was about seven). The switch label stays on one
  line.

**How it was checked** (headless Edge on this PC, Intel UHD 615; the 05 light bake held all four
CPU cores during most of it)
- Fresh profile, 1280×720: shader built in 8.4–8.9 s (was 13–15 s), first live picture 11.9 s
  (was 33.4 s), eight samples at 15.4 s, no stall. `tools/bench/first-minute.js`: no black spans,
  no errors. The still is on screen at 1 s.
- Freeze bench (sample count every 2 s for 60 s, fresh profile): before, stuck at 3 samples for the
  whole minute; after, no stop. Part by part: without the neck 22.9 s to six samples; with every
  part but the dust, frozen.
- One sample at 960×540: 130 ms of path tracing, 5–17 ms of post (timed by reading a pixel back;
  `gl.finish()` does not wait in this browser).
- Phone, 390×844 with touch, fresh profile: still at 1 s, live by 15 s, a 140 px swipe turns it
  1.5 rad (was 2.0), a tap on the switch turns it off.

**Not done or not confirmed**
- Frame rate with a free CPU, and at 1920×1080 (path tracing is about 7 samples a second at
  960×540 here: fine for a still that sharpens, slow for a moving view).
- The filament burns out to a white line when lit; the coil only shows cold (close-up view).
- The soft-box reflections in the globe have a grainy edge; the floor takes little light from the
  bulb.
- How it looks on a real phone and a faster graphics chip: only Sam can check.
