# 03 Kintsugi: rounds

## v1
A celadon tea bowl on a walnut board, a low bench behind it with three earlier bowls. Click (or tap)
the bowl: it is struck where you click, dark cracks run out from the hit along the wall, and it bursts
into pieces that fall, spin and settle by rigid-body physics on the board. Then time runs back (the
recorded fall played backwards, eased), the pieces sit home, and gold flows along each seam outward
from the hit; chips that flew off the board come back as gold fills. Break it again and old seams
hold or break again. After three mends the bowl goes to the bench and a new one is thrown. Idle: the
cycle runs by itself and the camera drifts in over the newest gold. Space or the button steps.

First pictures, and what was wrong:
- The glaze rendered black: the outer surface normals pointed into the wall (cross product the wrong way
  round) and the shader flipped them again with gl_FrontFacing. Fixed in the engine; the flip is gone.
- `half` is a reserved word in GLSL ES; a parameter with that name stopped the shader compiling.
- The gold looked like black lacquer with gold glints: a rough metal only shows the studio, and the studio
  is mostly dark wall. Gold powder also scatters light, so it now has a warm diffuse part too.
- No highlight on the outside of the bowl: with the key light high, no outer normal faces the half-vector.
  A tall strip light low on the left now draws a line of light down the side, as in product photographs.
- Shadows were hard-edged: now soft shadows that widen with the distance from the caster (blocker search,
  then a filter sized from it), from both the key softbox and the top strip.
- The crackle shimmered like canvas: bigger cells and a line width that follows the pixel size.
