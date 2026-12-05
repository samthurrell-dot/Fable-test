# 02 Clay: rounds

## v1
A live stop-motion film: plasticine on a green cutting mat under a desk lamp, 14 seconds on twos
(168 pictures, 12 a second), looping. Ball → rolled coil → snail → squashed → pulled apart → teapot
and cup (pours) → kneaded → whale that dives into the desk → rocket that launches on a cotton-wool
puff → lands as a ball. The JavaScript that poses each picture runs beside the film, with the part
making the current moment lit. Space pauses, C hides the code, arrows step pictures, scrub bar on
hover (and after a touch).

Getting it to load safely took most of v1. The first clay shader took over 40 s to compile on this
PC's Intel graphics (the Windows shader compiler unrolls loops and copies every function call),
and the browser pane hung. Fixes: loops start from a uniform zero so they are not unrolled; one
program per clay shape; one call of the clay function per program (march, normal, occlusion,
thinness and shadow run as phases of one loop); programs built in the background with
KHR_parallel_shader_compile; every draw split into slices of rows. Compile is now 2–6 s per shape,
with only the first shape needed before the film starts.
