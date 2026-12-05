# Wind-up derby – techniques

## Renderer (raw WebGL2, src/render.js, src/shaders.js)
- HDR MSAA scene target, then: signed circle of confusion, half-res golden-spiral depth of field, combine, dust motes, bloom, ACES tone map, grain, vignette, slight lateral colour. Photo finish adds sepia and flash.
- Window light is analytic: sun through a window with glazing bars; the shadow edge widens with distance from the bars.
- Room light is an analytic environment `roomEnv(dir, rough)`, the same function in GLSL and JS so the bake and the live toys agree.
- Materials: GGX specular, Karis environment BRDF fit, clear coat for the lacquer, bump from a height texture with a cotangent frame (fragment shader only: `dFdx` breaks vertex shaders).

## Bake at load (no Blender on this PC)
- Table atlas 2048×1360 RGBA16F: rgb = room light, a = sun visibility. 16 jittered sun directions and 96 sky directions, each an orthographic depth map; then a coverage pass and a dilation pass so seams do not bleed.
- Per-vertex bake: draw each vertex as a point at its own pixel (gl_VertexID), read back as floats into a vertex attribute. Used for prop room light and toy ambient occlusion.
- 128² cube map of the baked table, mipmapped, for toy reflections.
- Cost: about 1.7 s on an Intel UHD 615. Scheduled with MessageChannel, because setTimeout is throttled in hidden tabs.

## Shadows
- Static 2048 shadow map drawn once (colander holes are discarded), plus a dynamic toy shadow map each frame with the same sun matrix. Analytic contact darkening under each toy.

## Tin print (src/tinprint.js)
- Painted on canvas like real lithography: one plate per colour with a fixed misregistration per plate, halftone dots, a key plate, then a data texture (R emboss, G bare tin at worn edges, B lacquer).

## Physics (engine/rigid.js)
- Each body is a set of contact spheres. Sequential impulses with Baumgarte bias (capped, 0.4 ground, 0.5 static). Wheels have different friction along and across; drive goes through driven wheels; the front wheels steer.
- Surfaces too high to climb become walls (`climbOf(r) = r*0.9+0.003`).
- Bird: hops turn at push-off and set velocity directly; a kinematic turn back to upright stops it tipping.
- Duck: two-bone IK from hips to pedal cranks.

## Game (src/race.js, src/main.js)
- Spring: hold to wind (toy braked meanwhile); torque ∝ wind^0.65; over 1.0 for too long and it slips.
- Course is a Catmull-Rom spline sampled by arc length; progress and laps by nearest arc position.
- Bots have temperaments (eager, careful, greedy); the hand resets a toy upside down over 1.4 s, stuck over 2.2 s, or fallen off.

## Mistakes fixed
- Sun far too dim at first (black picture). Raised the sun colour ~3×.
- Dust read as snow: brightness cut to 0.012 and count to 500.
- Cars rolled back down the book ramp: longer, gentler ramp and more drive.
- The bird rested on its tail and zig-zagged in place: wider feet, set turn at push-off.
