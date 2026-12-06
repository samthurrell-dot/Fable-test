# 07 – the sea automaton: techniques

Raw WebGL2, no libraries. Engines in `engine/`, the scene in `src/`.

## engine/cams.js – solved cams and gearing
- **Cam outlines** (`camOutline`): eccentric, snail, heart and lobe as 256-point polygons in the
  cam's plane. The heart rises and falls at a steady speed (radius linear in angle each half).
- **Flat-faced follower** (`followFlat`): the lift is the outline's support function in the
  follower's direction, `max(p · dir)` over the turned outline. Exact for a flat foot.
- **Roller follower** (`followRoller`): the roller centre's height, `max(p·dir + sqrt(ρ² − side²))`
  over points within the roller's width. A flat foot rides the outline's convex hull, so it can never
  drop off a snail's step; a roller does (drop 1.7 cm in a quarter degree, ρ = 0.35 cm).
- **Lift tables** (`liftTable`): 1440 entries a turn, linear between them; cheap enough to drive
  every follower every frame.
- **Pin wheel and lantern pinion** (`pinWheel`): 12 pins drive 6 staves, ratio 2.
- **Ratchet** (`ratchet`): the driven wheel follows only forwards; backwards, the pawl clicks over
  the teeth (16 teeth, so 32 clicks a crank turn through the 2:1 pinion) and the lamp waits.
- **Bell crank** (`bellCrank`): turns the wave cam's lift into a push sideways.
- Demo: `demo/cams.html` (any cam, flat foot or roller, the lift over a turn).

Mistake fixed: the snail first had a flat foot and never dropped; and it turned against its spiral
(a jump up, then a slow fall). Mirror the outline so the shaft's turn climbs the spiral.

## engine/meshkit.js – parts made in code
`roundedBox`, `cylinder`, `lathe` (turned parts: lighthouse, pulleys, beak), `extrude` (cams, waves,
wings, sail, pawl; with a rounded edge so it reads as sanded), `shapedSphere` (gull, whale, rock),
`tube` (wire, glue beads), `triangulate` (ear clipping).

Mistakes fixed: `shapedSphere` was built inside out (black gulls and rock); `extrude`'s side walls
were wound inward for both outline directions (the near rim of every cam culled, so cams looked like
glass). Test winding by turning face culling off: if a part changes, the winding is wrong.

## engine/aobake.js – the light bake on the CPU
Per-vertex ambient occlusion (cosine rays within 3.5 cm) and how much of the window each vertex
sees, traced in Web Workers against a triangle BVH. Static parts are traced against all static
parts (not the room's walls, which would shut out the window); each moving part only against
itself, so its light does not depend on where it is (the brief: "bake the light that does not
depend on position"). 96 rays a vertex for the shipped file; 35 k vertices take about 3 minutes
on this PC. Shipped as `bake/ao.bin` (two bytes a vertex, 70 KB); the page bakes 20 rays live only
if the file is missing or the vertex count no longer matches. `?bakeao` rebakes at full quality and
keeps the bytes in `window.__k.aoBytes`.

Why not Blender and Cycles, as the brief asks: Blender is not installed on this PC. Why per vertex
and not atlases: the parts are small and finely meshed, so per-vertex light is enough and needs no
unwrap.

## src/shaders.js – the medium's rules
Every surface is shaded in its part's own space, so grain, layers, strokes and pencil lines move
with the part. Beech bench planks, birch ply (face grain; layers only on cut edges), limewood with
tool marks, brass with turning rings, milk paint in strokes worn to the wood on high spots, PVA glue
beads, pencil lines (crosses, centre marks, the pin wheel's spokes) with uneven pressure.
- **Window light:** a soft shadow map (12 rotated taps) times a window mask: the light comes through
  a four-pane window, so the glazing bars throw soft shadows, softer further from the window.
- **Post:** a 20-tap depth-of-field gather (a sample counts only if its own blur reaches the pixel;
  otherwise a blurred near part goes see-through at its edges), ACES tone curve, vignette, grain.
- **First visit:** the Windows shader compiler unrolls every loop at every call site. One wood call
  for three materials and loops that start from a `uZero` uniform took the first picture from
  13.7 s to 5.4 s. Programs compile in the background with `KHR_parallel_shader_compile`.

## src/main.js – input and the unseen hand
- Drag the crank: a ray through the pointer meets the plane of the handle; the angle change is
  added (any speed, either way). Pointer down near the handle or inside its circle grabs it.
- The unseen hand: `1.55 t + 0.38 sin 1.1t + 0.12 sin(2.9t + 1) − 0.25 sin 0.23t` rad, about a turn
  every four seconds, faster and slower like a hand. It takes over 3.5 s after the last input, from
  wherever the crank was left.
- W fades the walls, E takes it apart (the camera stands back), a click picks a part from an id
  buffer and names it. Strings are drawn as lines from each wing over its pulley to the follower.
- Portrait screens: the lens widens and the camera stands back and lower so the box and crank fit.
- Adaptive resolution: very slow frames jump most of the way at once (cost goes with the square of
  the scale), quick ones step back up.
- Sound (only after "Enable sound"): a dry tick per ratchet tooth, a knock when the whale dives, a
  faint creak once a turn, a tap when a part is named. Silent at rest.
- Test handles: `?t=<s>` freezes the hand's timeline; `?view=front|side|works|scene|cams|apart|top`;
  `?theta=<rad>`; `?bakeao`.
