# 07 – the hand-cranked automaton: rounds

Raw WebGL2. A plywood box with an open front on a beech bench. A crankshaft carries five cams
(eccentric, snail, lobe, heart, and a wave eccentric under a bell crank), a pin wheel of twelve
pins drives a six-stave lantern pinion (2 : 1) up to the lighthouse lamp through a ratchet, so the
lamp turns only forwards. On top: a boat rocking on three rows of sliding waves, a whale that rises
slowly and dives off the snail's step, a spout pushed up by the lobe, two gulls whose wings are
worked by strings, and the lighthouse lamp.

## v1 (6 Dec 2026)
- Every motion is solved from the crank angle: each follower's lift is the support function of
  its turned cam outline (flat-faced follower), the lamp follows the pinion through the ratchet.
- Drag the crank handle at any speed, either way; drag elsewhere to look round; wheel to zoom.
  W fades the walls, E takes it apart (the camera stands back), a click lights a part and names it.
  With no input for 3.5 s an unseen hand turns it, about one turn in four seconds, unevenly.
- Light: per-vertex occlusion and window light baked on the CPU in workers (`engine/aobake.js`),
  shipped as `bake/ao.bin` (60 KB, one byte per value); live soft shadow map from the window.
- Sound (after "Enable sound" only): the pawl's tick on each ratchet tooth, a knock when the whale's
  follower drops off the snail, a faint creak once a turn, a tap when a part is named.

Fixed during v1: spheres (rock, gulls, whale) were built inside out (black); shavings were wire
coils (now curled ribbons); the heading was white on a white wall; the bake took 129 s at load
(now a file, 0.3 s); the phone cut off the crank (the lens now widens and stands back on narrow
screens); the room had no corner, so side views showed a void.

**How it was checked:** headless Edge on this PC's GPU. Stills at front, side and cams views and
taken apart; a drag round the crank (theta moved 11.4 rad, two turns); a click on the lighthouse
gave its label; on a fresh profile the hand turned it 5.7 rad in 5 s with no errors; draw 5–8 ms a
frame at 1280×720; at 390×844 with touch the whole box and crank fit.

## Round 1 (6 Dec 2026)
Three weakest things, from stills at front, scene, cams and taken apart:
1. **The cams looked like glass rims.** Two faults. The side walls of every extruded shape were
   wound inside out (`extrude` in `engine/meshkit.js`, both outline directions), so the near rim was
   culled and you saw the far rim from inside. And the depth-of-field pass gathered in-focus
   background into blurred foreground pixels, so near parts went see-through at their edges. Both
   fixed (the gather now only takes a sample whose own blur reaches the pixel); aperture halved.
2. **The whale never dived, and never surfaced.** A flat foot rides the convex hull of a cam, so on
   the snail it rolled over the step instead of dropping. The whale now has a roller follower
   (`followRoller` in `engine/cams.js`), its snail is mirrored so the shaft's turn climbs the spiral,
   and its rod is 2 cm longer so it clears the front waves. Measured over four turns: slowest rise
   0.006 cm per quarter degree, the drop 1.7 cm in a quarter degree, four dives; the knock sound
   now fires on the dive (it never fired before).
3. **The scene top was plastic, not milk paint.** Deeper blues, stronger brush strokes, white foam
   dabbed along every crest. Also from the brief: the gull strings now run over turned brass
   pulleys on the wires, and real glue beads sit in the box's inside joints.

Also: adaptive internal resolution (it was missing). **Frame rate:** 9.8 fps at 1920×1080 on this
PC's Intel UHD 615 before, 24 fps after the resolution dropped to its floor; both measured while a
CPU light bake for build 05 held all four cores, so the number is not fair yet (re-measure).
**Ratchet checked by counting:** two turns forward, 0 clicks, the lamp turns four times; two turns
back, 64 clicks, the lamp does not move.

## Round 2 (6 Dec 2026)
Started with the first-minute check (`tools/bench/first-minute.js`, fresh profile), which found
what the stills could not:
1. **A first visit waited 13.7 s for its first picture** behind a dark page. The material shader
   compiled in one blocking call, with the wood function inlined three times and every loop
   unrolled by the Windows shader compiler. Now: one wood call for bench, ply and limewood; every
   loop starts from a `uZero` uniform; the programs compile in the background
   (`KHR_parallel_shader_compile`) behind a wall-coloured page that says "Setting up the bench…".
   First picture at **5.4 s** (page ready at 0.7 s).
2. **The adaptive resolution took 7 s to settle**, with frames of 200–480 ms on the way down. It now
   jumps in proportion to how slow the frames are: frame gaps over 100 ms end by 7.3 s, 8 of them
   (was 23 by 18 s).
3. **Taken apart, the gulls and lighthouse left the top of the frame.** The camera now stands
   further back and aims higher; every part is in view.

**How it was checked:** first-minute check twice on fresh profiles (numbers above; no black frames,
no errors); stills of the front and taken apart. The 05 light bake was still running on all four
cores during these runs, so frame rates are low; re-measure when it ends.

## Round 3 (6 Dec 2026)
1. **The light had no window.** It was a plain directional light, so nothing said "a room with a
   window". Now the light comes through a four-pane window (a mask in the shader, softer further
   from the window): the box sits in a pool of window light, the wall and bench fall into soft shade
   at its edge, and the glazing bars throw soft shadows across the bench.
2. **On a phone the box sat low and small under a wall of nothing.** In portrait the camera now
   stands a little closer and lower, so the box rides up the screen and fills more of it.
3. **Checked by touch at 390×844:** a finger dragged round the crank turned it 12.5 rad; a tap named
   the guide rail; the whole box and the crank are on screen.
