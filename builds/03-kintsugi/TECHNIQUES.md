# 03 Kintsugi: techniques

(Filled in as the rounds go; see ROUNDS.md for what changed when.)

## engine/bowl.js: the bowl as a grid, fracture, mend
The bowl is a grid of 192 x 64 cells over (angle, v) where v runs along the profile from the middle
of the base to the rim. Each grid node has an outer and an inner point, so a cell is a little block
of wall. A shard is a set of cells; a crack is a cell edge with different shards each side.
- Fracture: seeds crowd near the hit; cells go to the nearest seed in a distance stretched along the
  line from the hit (radial cracks), plus a wandering noise offset. Flood fill makes the shards, tiny
  crumbs are merged, one or two small pieces near the hit become lost chips.
- Old seams: along an old gold seam a noise field decides weak (breaks again) or strong (holds).
- Crack smoothing moves crack nodes along the crack (all shards share the nodes, so they still fit).
- Gold timing: shortest path along the cracks from the hit (Dijkstra), scaled to 0..1.
- Meshes: per shard outer, inner, rim lip, broken faces where the cell meets another shard, and gold
  beads (five points across, standing proud) along seams. Vertex layout 13 floats.
- Cost on this PC (Intel UHD 615 laptop): a break takes about 0.55 s of script, spread over four frames.

## engine/shardsim.js: the fall, recorded
Sequential impulses on rigid bodies (engine/rigid.js maths), hull points against the board, spheres
between shards, bounding-sphere test first. Sphere pairs that overlap at the start (the two sides of a
crack) are ignored until they part. Still bodies sleep. Every frame is recorded so the gather is the
same fall played backwards with an ease.

## Studio, glaze, gold (src/shaders.js)
- Studio made in code: soft rectangles (key softbox, top strip, side strip, fill card) and dark walls.
  The same shapes give reflections (blurred by roughness) and the diffuse light, so they agree.
- Glaze: celadon over a stoneware body. Thickness pools in the well and above the glaze line, thin on
  the rim where the iron in the body shows brown. Throwing rings bump the normal, crackle and iron
  specks, a wrap-lit body under a clear coat with Fresnel reflection.
- Gold: hammered normal, roughness 0.36, studio reflection plus a warm diffuse part (powder).
- Soft shadows: blocker search on a plain depth read (a sampler object with no comparison on the same
  texture), filter radius from blocker distance.
- Lens: circle of confusion from depth, 36-tap gather at half size, mixed by blur size; ACES, vignette, grain.
