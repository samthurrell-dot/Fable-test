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

## Round 1: speed, phone framing, focus
Weakest three:
1. **Far too slow.** 1920x1080 needed about 105 ms a frame on this PC (Intel UHD 615), 195 ms at the
   worst moment. Measured part by part (a test hook draws with only some objects):
   - one shader for every material: the Windows shader compiler flattens branches, so every pixel paid for
     glaze, gold, clay and wood. Now one program per material and per part of the bowl (glaze and clay,
     broken faces, gold), the mesh's indices sorted into those three ranges;
   - texture reads in loops used implicit level of detail inside branches (the compiler unrolls and
     flattens those): now textureLod; the crackle's fwidth is taken before any branch;
   - vertices: neighbouring cells of a shard now share vertices (a quarter of the count);
   - the walnut grain is baked once into a mipmapped texture (it never changes);
   - when nothing on screen changes, the page draws one full-size still and then stops drawing;
   - the bench bowls (always out of focus) use a cheap glaze without crackle or specks, and soft gold;
   - physics: 180 Hz, 3 passes, sphere offsets turned once per substep, not once per pair (19 ms → 9 ms).
   Live frames now about 30 ms at 1920x1080 on this PC with the resolution at 0.4; the Catmull-Rom
   upscale in the last pass keeps edges clean. A recent laptop GPU should hold 60 fps at full size.
2. **On a phone held upright the bowl did not fit** (the camera framed by height): the camera now steps
   back until 25 cm across fits, and looks down a little more; the board is deeper so it fills the lower half.
3. **Near pieces blurred while the pieces lay about**: the camera now stops down while there are pieces,
   focusing between the nearest and farthest (blur at either end about 2.5 px), but never so far that the
   bench at the back turns sharp. Bright gold specks no longer bloom into blocks in the blur.

## Round 2: the macro picture, gold and glaze close up
Weakest three (from full-size stills of the mended bowl, front and macro):
1. **The macro view was out of focus**: once a picture stops changing the page stops drawing, and the
   lens focus (which eases toward the target) froze half-way. Focus and aperture are now part of the
   "has anything changed" test, so drawing carries on until the lens has settled.
2. **Gold seams broke into segments**: each segment of bead had its own ends, so close up there were
   ticks and gaps at every grid step. Each seam node now has one direction along the seam and one
   width, shared by the segments meeting there: one unbroken ribbon. The width wanders along the seam
   (0.8 to 2.3 mm), the hammering is finer and gentler, and the gold is less mustard yellow.
3. **The crackle was a regular net of straight polygons** everywhere: the cells are now warped so lines
   wander, and the crazing is patchy (strong in places, almost absent in others).
Also: deeper celadon where the glaze is thick and toward the outline (the eye looks through more glaze
at a slant), stronger throwing rings with the glaze thinner on the ridges, a warmer toasted foot ring,
a contact shadow ring on the board under the foot, and a walnut grain whose spacing wanders and swings
in long arches instead of even stripes.

## Round 3: lost chips, the bench, glazes
Weakest three (from stills through a whole cycle, and three cycles on to the bench):
1. **No chip was ever lost**, so there were never gold fills: the smallest pieces were 60 to 100 cells
   because seeds did not really crowd at the hit. Four extra seeds now go within 8 mm of the impact
   (3.5 mm apart): a crushed ring of small chips, one or two of which fly off the board and are filled
   with gold in the mend. The fill now spreads as blobs and is brighter than before (flat gold catches
   less of the studio, so it gets more of the powder's glow).
2. **Retiring a bowl was a cut**: the bowl swapped in one frame. Now the mended bowl glides over to the
   bench in a low arc, the bench bowls slide along one place (the oldest goes off the end), and the new
   bowl is set down on the board from a few centimetres up.
3. **Every bowl was the same celadon**: each bowl now has its own glaze from its seed (celadon, blue
   celadon, wood-ash olive, ivory), so the bench reads as a collection.
Checked: sound on through a full break, gather and mend with no errors; Space steps every stage; a
second break re-opens some old seams and keeps others.

## Round 4: a smoother lens, a page that moves from the first frame
Weakest three (from a 1600x900 still and a live run at 1080p):
1. **The blurred bench bowls were grainy**: 28 lens taps at half size left a speckle on the bright
   rims. A small tent pass now smooths the blurred picture before it is mixed in; the bench reads as
   soft glass-like shapes, not noise.
2. **Nothing moved before the first strike** if you did not touch it: there is now a slow idle
   turntable in the front view (about 2 degrees a second, swinging back after a while), which stops
   the moment you drag and comes back after 4 seconds of no input.
3. **Gold specks turned into bright blocks** in the background blur: the lens no longer weights taps
   by brightness, and the far gold is clamped.
Checked: rest about 57 ms at scale 0.6 on the Intel UHD 615 at 1080p (the adaptive scale holds), the
turntable stops in ?t= stills so they stay the same every time.

## Round 5: harvest, phone lens, share
Weakest three (from 390 px phone stills and the harvest checklist):
1. **On a tall phone screen the far bowls had dotted edges**: the lens blur was sized by screen
   height, so in portrait it was half again as wide as on a laptop and the 28 taps spread too thin.
   The blur is now sized by the short side, and the smoothing pass widens with the blur.
2. **The engines had no demos**: `demo/bowl.html` (the fracture map opened flat, with sliders for
   every fracture setting, tap to strike, mend and strike again to see old seams hold or break) and
   `demo/shardsim.html` (the fall from the front and from above, sliders for bounce, friction,
   gravity, passes and the blow, and "Run back"). Both checked at desktop size and 390 px.
3. **TECHNIQUES.md was half written**: now covers each engine with parameters, costs, why each
   choice, mistakes fixed and known flaws.
Also: share picture, icon and home page card.

## Round 6 (5 Dec 2026, after Sam played it): you do the mending
Sam: "visually impressive but not that engaging to interact with". You clicked once, then watched: the gathering and the gold ran by themselves. Now each stage is yours (left alone, the bowl still runs the old loop by itself).
1. **Strike: how hard is your choice.** Press on the bowl and let go: a ring closes in while you press (gold at full strength, 1.1 s). A light tap breaks it into a few big pieces and loses one chip at most; a hard blow gives up to 22 pieces and more lost chips, and they fly further.
2. **Gather: piece by piece.** "Tap the pieces to set them back: 3 of 14". Each piece you tap lifts off the board and flies home along its own fall, run backwards, and seats with a small ceramic tick. "Gather the rest" (or Space) sends the others home together. Left alone for 14 s, they gather by themselves.
3. **Mend: you brush the gold on.** The cracks show as dark hairlines; drag over them and the lacquer goes on under the brush and runs a short way along the crack (the wet sheen at its edge). The line shows how much is done: "Brush the cracks with gold: 64%". At 88% (or after 12 s without a touch, or "Fill the rest") the lacquer runs into the cracks you missed. The shader shows a seam where any brush mark covers it (48 marks at most, each growing to 22 mm); the page counts which short pieces of crack are covered.
Checked in headless Edge: hold to strike (19 and 13 pieces for a hard and a light press), three real clicks set three different pieces home, a mouse drag across the front laid 7 marks and covered 21–23% of the cracks, the rest filled and the bowl went back to rest with its new seams. At 390 px with touch: a long press strikes, and the line reads "Tap the pieces to set them back: 0 of 14".

## Round 7 (6 Dec 2026): lacquer you can feel, a mend that is judged
From the diary's "where next": the brush was the same whatever you did, the mend was the same however you did it, and the second break did not care.
1. **The brush is lacquer.** A slow stroke lays a fat bead (up to 1.45 times), a quick one a thin one (down to half), so scribbling covers less and spends the 48 marks faster. Hold the brush still on a crack and the lacquer pools and keeps running (up to 30 mm). The line now shows the lacquer left: "Brush the cracks with gold: 45% · lacquer left 60%". Out of lacquer, the last marks finish running before the rest fills (before, the brushing ended at once and was judged on half-run marks).
2. **The mend is judged, and a careful one is stronger.** After a mend by hand a card says how it went: "A sound mend: some seams may open again. Set by hand 20 of 23 · brushed by hand 37% · 2 chips lost, filled with gold", with a bar. Strength = 0.15 + 0.35 × share set by hand + 0.5 × share brushed (against the 88% that counts as done); a mend left to itself is 0.5, as before. Each seam keeps its strength (`bowl.seamStr`); at the next blow a hasty seam opens more often and a fine one holds. You can see it: hasty seams are thin, dull lines, fine ones full, bright beads.
3. **A buzz on phones**: at the strike (18–68 ms by force) and 10 ms as each piece seats.

Checked:
- `tools/bench/kintsugi-strength.js` (twelve bowls per strength, break, mend, break again half way round): before, 22% of old seam opened again whatever the mend. After: 59% for strength 0.15, 35% at 0.35, 22% at 0.5 (unchanged), 13% at 0.75, 7% at 1.0. A first try gave 0.4% at full strength, which would make a fine mend unbreakable, so the strong side was softened.
- Real mouse drags along the same crack in headless Edge (strike by a real hold, "Gather the rest" by a real click): slow stroke 5 marks at 1.45×, 20% covered; fast stroke 3 marks at 0.75–0.88×, 8%; slow then held still, the last mark pooled to 5× and 24%. My first slow stroke counted as "held still" (each step under 4 px): stillness is now staying within 5 px of where the brush stopped. Pictures: `diary/round7-strokes.jpg`.
- Careful mend by real clicks (20 of 23 pieces set) and the seam brusher: "A sound mend", strength 0.67. Hasty mend on a 390 px phone with touch only (long press, then the two buttons): "A hasty mend", strength 0.15; the card fits. My first wording called a 0.50 mend hasty, the same as one left alone: the cut-off is now 0.45. Pictures: `diary/round7-appraisal.jpg`, and the seams close up at both strengths in `diary/round7-seams.jpg`.
- Buzz, with `navigator.vibrate` recorded: a hard press 68 ms, a light one 32 ms, then 10, 10, 10 as three clicked pieces seated. No page errors.

## Still open
- **Slow on a phone-sized screen (found 6 Dec 2026 by `tools/bench/first-minute.js`, fresh profile, 390×844 at 3× pixels):** the page froze for 3.2 s at the start, then frames were often 100–350 ms apart for the first 40 s. Not yet looked into; check the phone resolution scale first.
- Not checked on a real phone or a strong GPU; sound checked for errors, not by ear.
- Crack hairlines alias a little before the pieces part.
- Pieces in a heap do not all go to sleep; the 3.2 s cut-off hides it.
