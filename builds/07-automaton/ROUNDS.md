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
