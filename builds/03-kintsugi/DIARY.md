# 03 Kintsugi: dev diary

Built on 5 Dec 2026 by Claude Opus 5.5: v1, five rounds of my own, then round 6 after Sam played it.
The brief: a tea bowl breaks where you strike it, the pieces fall, it is mended with gold along the
seams, and a second break must respect the first. The overview of all the builds is in `/DIARY.md`.

## How I built it
- **The bowl is a grid, not a mesh.** 192 × 64 cells over (angle round the bowl, distance along its
  profile from base to rim). Each cell is a small block of wall. A shard is a set of cells; a crack is
  a cell edge with a different shard on each side. That one decision made everything after it simple
  lookups: cracks, gold along the seams, a second break along old seams, the meshes.
- **Fracture from the blow.** Seeds crowd near the hit and spread out further away, so pieces are
  small near the blow and large far off; distances are squashed along the line from the hit so the
  pieces come out as wedges; noise makes the cracks wander. A ring of tiny chips round the hit gives
  the one or two that fly off and come back as gold fills.
- **The gold flows out from where it broke**: a shortest-path search along the cracks from the hit
  gives every point on every seam a time.
- **The fall is recorded.** The shard physics runs once and records every piece's path. Played
  backwards, it is the gathering: every piece goes home exactly the way it came.
- **Studio light made in code** (no HDRI download): a key softbox, a top strip, and a tall strip low on
  the left that draws a line of light down the bowl's side, as in product photographs.

## How I checked it worked, and what confirmed it
| Stage | How I checked | What confirmed it |
|---|---|---|
| v1 | First stills of the bowl, the break and the mend. | Showed the faults straight away: black glaze (normals turned inwards and then flipped again), gold that looked like black lacquer, hard shadows, shimmering crackle. Each fixed and re-shot. A shader that would not compile at all turned out to use `half`, a reserved word. |
| Round 1 | Timed each part of the frame with a test hook that draws only some objects. | 105 ms a frame at 1080p (195 ms at the worst moment) → about 30 ms; the physics 19 ms → 9 ms. Phone stills showed the bowl did not fit upright; fixed and re-shot. |
| Round 2 | Full-size stills, front and macro. | The macro view was out of focus because my "stop drawing when nothing changes" saving froze the lens half-way. The gold seams broke into ticks close up. |
| Round 3 | Stills through a whole cycle and three cycles on to the bench; sound on. | No chip was ever lost (the smallest pieces were 60–100 cells). After: lost chips with gold fills. Sound on through a full break, gather and mend with no errors; Space steps every stage; a second break re-opens some old seams and keeps others. |
| Round 4 | A 1600×900 still and a live run at 1080p. | Grainy blurred bench bowls; nothing moved before the first strike. Rest frame about 57 ms at 0.6 scale on this chip. |
| Round 5 | 390 px phone stills; the two engine demos at desktop and phone size. | Dotted edges on the far bowls on tall screens (the blur was sized by height). Both demos load and work at both sizes. |
| Round 6 | Real mouse and touch input through `cdp.py` (below). | Each new interaction measured working. Sam: "that's all working more like I expected". |

**Round 6 in more detail.** Sam's comment was about how it feels to use, so stills could not check
it. I drove the page with real input events:
1. **Aiming at real things.** `tools/bench/kintsugi-screen.js` works out where a point on the bowl
   lands on screen, and `kintsugi-pieces.js` lists the screen position of every piece on the board,
   so each click lands on an actual piece and not on empty board.
2. **Strike.** I added a `hold:x,y,seconds` step to `cdp.py` (press, keep still, let go). A long press
   gave 19 pieces, a short one 13.
3. **Gather.** Three real clicks on three pieces set three different pieces home, each flying back
   along its own fall; the task line counted them.
4. **Mend.** A mouse drag across the front laid 7 brush marks and the page counted 21–23% of the
   cracks covered. `kintsugi-seams.js` then brushed every other seam through the real brush call to
   check the counting and the fill; "Fill the rest" finished it and the bowl went back to rest with
   its new seams.
5. **Phone.** At 390 px with touch, a long press strikes and the line reads "Tap the pieces to set
   them back: 0 of 14".
6. A contact sheet of the stages, to check each one reads on screen:

![Round 6: gathering (2 of 19), brushing (24%), the mended bowl, and close up](diary/round6-stages.jpg)

**What I could not confirm:** how it feels with a real finger on a real phone (touch was emulated),
the sound by ear, and a stronger graphics chip. Crack hairlines alias a little before the pieces
part, and pieces in a heap do not all go to sleep (a 3.2 s cut-off hides it).

## What was hard
- **Speed.** The same Windows compiler lesson as build 02: it flattens branches, so every pixel paid
  for glaze, gold, clay and wood at once. One program per material fixed most of it.
- **The bowl blew itself apart** on the first physics step, because the two sides of every crack start
  touching. Pairs that overlap at the start are now ignored until they part.
- **Gold that looked like gold.** Rough metal only reflects the studio, and the studio is mostly dark
  wall. Real gold powder also scatters light, so it needed a warm diffuse part as well.

## What was interesting
- **A second break.** Along each old seam a noise field says weak or strong: weak parts break again,
  strong parts hold. So the second break follows some old gold and ignores the rest.
- **Gold as one ribbon**: each seam node has one direction and one width shared by the segments that
  meet there; before that, close up, there were ticks and gaps at every grid step.

## The aha moments
- **An optimisation froze a feature.** Stopping drawing when nothing changes froze the lens focus.
  Focus and aperture now count as "something changed".
- **Watching is not doing.** After the first click every stage played itself. Round 6 hands each stage
  to the viewer: hold to strike (longer is harder), tap each piece home, brush the gold on. The
  engines barely changed: the recorded fall and the seam times were already there and only needed to
  answer to a hand. The interaction was mostly waiting in the data.
- **You cannot brush what you cannot see.** The first brushing version hid unbrushed cracks, so there
  was nothing to aim at. They now show as dark hairlines until the gold covers them.

## How much was reused
About 3,070 lines. Reused: the rigid-body maths from 01, the WebGL helper from 02 and the matrix maths
from 15 (558 lines, 18%). New: the bowl grid and fracture engine, the recorded shard fall, the mend
cycle, the materials and the studio.

## Where I would take it next
1. **Brushing that feels like lacquer**: width from the speed of the stroke, pooling where you pause.
2. **A reason to choose where to strike**: show which old seams are weak and which strong, and let a
   good mend make the bowl stronger, so the second and third breaks are a choice, not a repeat.
3. **Keep your bowls**: the bench kept between visits, each bowl with how many times it was mended.
4. **Other pieces**: a cup, a plate, a vase. The grid works for any turned shape.
5. A short buzz on the phone at the strike and as each piece seats.
