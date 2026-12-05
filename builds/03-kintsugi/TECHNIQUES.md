# 03 Kintsugi: techniques

Raw WebGL2, no libraries. Engines that can be reused live in `engine/`; each has a demo page with
sliders in `demo/`. Costs are from Sam's laptop (Intel UHD 615, Chrome, 1080p) unless said.

| Engine | File | Demo |
|---|---|---|
| Bowl grid, fracture, crack smoothing, gold timing, mend, meshes, body shapes | `engine/bowl.js` | `demo/bowl.html` |
| Shard fall, recorded and played back | `engine/shardsim.js` | `demo/shardsim.html` |
| Rigid-body maths (quaternions, Body) | `engine/rigid.js` (from 01) | – |
| Program compile helper | `engine/glkit.js` (from 02) | – |

## engine/bowl.js: the bowl as a grid, fracture, mend
**What**: the bowl is a grid of 192 x 64 cells over (angle, v), v running along the profile from the
middle of the base to the rim. Each grid node has an outer and an inner point, so a cell is a small
block of wall. A shard is a set of cells; a crack is a cell edge with a different shard each side.
Working in a grid makes every later step (cracks, seams, a second break, meshes) simple lookups.

**Fracture** (`FRACTURE`):
- `seeds` 18 – pieces at most. Seeds crowd within `near` 3.5 mm of the hit, with a gap that grows
  with distance, so pieces are small near the blow and large far away.
- `stretch` 0.32 – cells go to the nearest seed in a distance squashed along the line from the hit,
  so pieces are wedges and cracks run away from the blow.
- `wander` 4.5 mm – noise added to that distance, so cracks wander instead of running straight.
- `chips` 4, `chipReach` 8 mm, `chipGap` 3.5 mm – extra small seeds round the hit: a crushed ring.
  One or two of them become lost chips that fly off and are filled with gold in the mend.
- `minCells` 14 – crumbs are merged into a neighbour (chips are kept).
- `oldBreak` 0.5 – along an old seam a noise field says weak (breaks again) or strong (holds).
- Cost: the first fracture 70–210 ms (JIT warm-up), after that about 70 ms.

**Crack smoothing**: nodes on cracks move toward the mean of their crack neighbours (3 passes). All
shards share the nodes, so they still fit. Nodes where three pieces meet, and old seams, stay put.

**Gold timing**: shortest path along the cracks from the hit (Dijkstra), scaled 0..1, so the gold
flows out from the blow in the mend.

**Meshes** (`shardMeshes`): per shard: outer, inner, rim lip, broken faces where the cell meets
another shard, and gold beads standing proud along the seams. Vertices are shared within a shard
(keyed by grid column, row, surface and fill), so normals are smooth. Triangles go into three index
ranges (glaze and clay, broken faces, gold) so each part can be drawn with its own program.
Gold beads are one ribbon per seam: each seam node has one direction along the seam and one width
(`0.8–2.3 mm`, wandering by noise), shared by the segments meeting there, so there are no ticks or
gaps. Vertex layout 13 floats: position, normal, angle, v, kind, fill, gold time, seam generation,
across-bead coordinate.

**Body shapes** (`shardBodyDef`): up to 36 hull points (farthest-point thinning of the wall corners)
touch the board; spheres of 3.4 mm every 11 mm along the middle of the wall knock other shards.
Mass from wall volume at 2.3 g/cm³.

Whole break (fracture, smoothing, gold times, meshes, bodies) about 0.4–0.55 s of script; the page
runs it as a generator, one step a frame, so the strike sound and first crack land before it finishes.

## engine/shardsim.js: the fall, recorded
**What**: sequential impulses on rigid bodies made for many small pieces that start touching.
- `dt` 1/180 s substeps, `iterations` 3 contact passes.
- `bounce` 0.22 on hard hits, `mu` 0.55, `beta` 0.3 overlap push, `slop` 0.2 mm.
- Bounding-sphere test before any sphere–sphere test; sphere offsets turned once per substep.
- Sphere pairs that overlap at the start (the two sides of a crack) are ignored until they part.
  Without this the bowl blows apart on the first step.
- Still bodies sleep (`sleepV` 0.012, `sleepT` 0.35 s) and stay exactly put.
- Every frame is recorded, so the gather is the same fall played backwards with an ease in and out:
  each piece goes home by exactly the path it took, which reads as time running back.
- Cost: 22 shards about 9–27 ms a frame while they tumble, near nothing once asleep.

## Studio, glaze, gold (src/shaders.js)
- **Studio made in code** (no HDRI file: downloads need asking): soft rectangles for a key softbox,
  a top strip, a side strip and a fill card, plus dark walls. The same shapes give the reflections
  (blurred by roughness) and the diffuse light, so highlights and shading agree.
- **One program per material and part**, chosen by `#define`: Windows turns WebGL into Direct3D, and
  its compiler flattens branches, so one big shader costs all materials on every pixel. Splitting
  them cut the frame from about 195 ms to under 60 ms. Also: `textureLod` inside loops, and
  `fwidth` worked out before any branch.
- **Glaze**: celadon over stoneware. Thicker in the well and toward the outline (deeper colour where
  the eye looks through more glaze), thin on the rim and on throwing-ring ridges where the iron in
  the body shows brown. Crackle cells are warped and patchy. Four glazes chosen by the bowl's seed.
- **Gold**: hammered normal (fine, low amplitude), roughness 0.36, studio reflection plus a warm
  diffuse part for the powder; fills get more diffuse because flat gold catches less studio. Far
  bowls use a cheaper gold with no hammering, clamped so specks do not bloom in the lens blur.
- **Broken faces**: darker buff body with a grain bump.
- **Walnut board**: grain baked once into a 2048 mipmapped texture with anisotropic filtering, ring
  spacing that wanders and swings in long arches.
- **Soft shadows (PCSS)**: blocker search on a plain depth read (a sampler object with no comparison,
  bound to the same depth texture on another unit), filter size from blocker distance.

## Lens and finish (src/render.js)
- Circle of confusion from depth, a 28-tap gather at half size, then a 3x3 tent pass to take the
  speckle out, mixed with the sharp image by blur size. No brightness weighting (it turned gold
  specks into blocks). ACES, vignette, grain.
- Autofocus on the bowl; the aperture closes while pieces lie about so they all stay readable.
- The sharp image is upscaled with a 5-tap Catmull-Rom filter, which keeps low render scales crisp.

## Frame budget (src/main.js)
- **Still frames**: a signature of camera, lens, bowl version and phase. When nothing changes the
  page draws one full-size frame, then stops drawing. A tea bowl at rest costs nothing, and the
  still is sharper than the live frames.
- **Adaptive scale** 0.4–1.0 (start 0.8, phones 0.6), DPR capped at 2. Phones: smaller shadow
  maps, 2x MSAA, the low shader preset.
- Fixed 1/60 updates, so `?t=<seconds>` always lands on the same moment.

## Mistakes fixed
- Black glaze: outer normals pointed in (cross product the wrong way round) and a front-facing flip
  hid it. Fixed the signs and removed the flip.
- `half` and `patch` are reserved words in GLSL ES 3.
- Macro view out of focus: drawing stopped before the lens settled; lens values joined the signature.
- Gold ribbons broke at every grid step: per-node direction and width.
- No lost chips ever: seeds did not crowd at the hit; extra chip seeds.
- Bodies blew apart on the first step: start-overlap pairs ignored until they part.

## Known flaws
- On weak GPUs the live picture is soft (scale 0.4–0.6); stills are full size.
- Crack hairlines alias a little before the pieces part.
- Pieces in a heap do not all go to sleep; the fall is cut off at 3.2 s, which hides it.
