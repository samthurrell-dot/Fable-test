# 03 Kintsugi: dev diary

Built on 5 Dec 2026 by Claude Opus 5.5: v1, five rounds of my own, then round 6 after Sam played it,
and round 7 on 6 Dec from the "where next" list below.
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
| Round 7 | A bench of second breaks by mend strength; real drags at three speeds on the same crack; a careful and a hasty mend by real input; `navigator.vibrate` recorded (below). | Each change measured; three faults of my own found and fixed on the way. |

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

**Round 7 in more detail.** The aim was to make the choices matter: how you brush, how carefully
you mend, and so where the next blow opens the bowl.
1. **Does a careful mend hold?** `tools/bench/kintsugi-strength.js` breaks twelve bowls, mends each
   at a set strength, breaks them again half way round and counts how much old seam opens. Before:
   22% at any strength (the mend made no difference). After: 59%, 35%, 22%, 13% and 7% for strengths
   0.15 to 1.0. My first try gave 0.4% at full strength, an unbreakable bowl, so I softened it.
2. **Does the brush feel the stroke?** Real mouse drags along one crack, each from a fresh page with
   the same strike: slow, 5 marks at 1.45 times and 20% covered; fast, 3 marks at under 0.9 times and
   8%; slow then held still, the last mark pooled to five times and 24%. The first slow stroke
   counted as "held still", because each step was under my 4 px threshold: stillness now means
   staying within 5 px of where the brush stopped.
3. **Is the mend judged fairly?** A careful mend by real clicks (20 of 23 pieces) read "A sound
   mend", strength 0.67; a hasty one on a 390 px phone with touch only read "A hasty mend", 0.15.
   Two faults found here: running out of lacquer ended the brushing at once and judged it on marks
   that had not finished running (28% instead of 37%), and a 0.50 mend, the same as one left alone,
   was called hasty.
4. **Buzz**: with `navigator.vibrate` recorded, a hard strike gave 68 ms, a light one 32 ms, then 10 ms
   as each of three clicked pieces seated.

![Round 7: slow, fast and held-still strokes on the same crack](diary/round7-strokes.jpg)
![Round 7: the same seams close up after a hasty and a fine mend](diary/round7-seams.jpg)
![Round 7: the card after a mend, on a laptop and on a phone](diary/round7-appraisal.jpg)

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
Done in round 7: brushing that feels like lacquer, a judged mend that makes the bowl stronger (weak
seams show thin and dull), and the buzz on phones. Still to do:
1. **Keep your bowls**: the bench kept between visits, each bowl with how many times it was mended
   and how well.
2. **Other pieces**: a cup, a plate, a vase. The grid works for any turned shape.
3. **Aim for the weak seams on purpose**: a mark under the press when it sits on a weak old seam, so
   choosing where to strike becomes part of the game.
