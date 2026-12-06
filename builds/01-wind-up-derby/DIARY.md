# 01 Wind-up derby: dev diary

Built on 5 Dec 2026 by Claude Opus 5.5: v1, four rounds of my own, then round 5 after Sam played it,
and round 6 on 6 Dec from the "where next" list below.
The brief: four lithographed tin wind-up toys race three laps round a kitchen table in a macro
photograph. Hold to wind, let go to run, the spring runs down, real rigid-body physics, three bots,
a photo finish. The overview of all the builds, and how I work in general, is in `/DIARY.md`.

## How I built it
- **Rules of the medium first.** Before any code I wrote down what tinplate does: colour goes down
  one plate at a time and the plates never line up exactly, lines are embossed, tabs fold through
  slots, bare metal shows where the print wears at the edges. That became `src/tinprint.js`, which
  paints the toys like a real print run (one plate per colour, each a little out of register,
  halftone dots, then a key plate) instead of colouring a 3D model.
- **No Blender on this PC**, so the soft window light is baked in the browser at load: an atlas of
  room light and soft sun for the table (16 jittered sun directions, 96 sky directions), a bake per
  vertex for the props, and a small cube map of the baked table for the toys to reflect.
- **Physics written from scratch** (`engine/rigid.js`): each body is a handful of contact spheres
  solved with sequential impulses. Wheels grip differently along and across, front wheels steer, the
  bird hops, the duck pedals with its legs solved by IK to the cranks.
- **The course** is a spline measured by distance, so laps and places come from "how far along the
  line is this toy". Bots have temperaments (eager, careful, greedy), which mostly means when they
  choose to wind.

## How I checked it worked, and what confirmed it
I built test handles into the page first, because the app's browser pane slows a page it is not
showing to a crawl, and a racing game you cannot run at full speed cannot be judged:
- `__sim(seed, seconds)` runs a whole bots-only race with no drawing and returns the order, the
  times and a log. Same seed, same race, so a change can be compared fairly.
- `__pump(seconds)` runs the real game loop at a fixed 60 steps a second however slow the page is.
- `?view=books`, `?t=20`, `?toy=2`, `?lineup=1` give the same picture every time, so before and after
  stills can be compared.
- All pictures came from `tools/cdp.py`: headless Edge on the real graphics chip, which also prints
  any page error or console error, so every run doubled as an error check.

| Stage | How I checked | What confirmed it |
|---|---|---|
| v1 | A full race in headless Edge (seed 3); stills from the start line. | All four toys finished, between 52 and 63 s. The stills showed the start was too dark, so I widened the window and moved the sun until the start tape sat in the sun patch. Bake time measured at about 1.7 s. |
| Round 1 | Stills of the chase, colander, books and sugar views. | Found the empty attract shots, the over-close chase camera and the glare; re-shot the same views after. |
| Round 2 | The page at 375×812 (phone, touch) and 1200×630 (link preview). | On the phone the gauge, countdown and status line fit and read, and press-and-hold winding worked by touch. |
| Round 3 | Played a race to the line with `__pump`. | Found the bleached photo and a white screen after the finish (frame times arriving out of order made the frame step negative). After the fix, the photo is taken before the flash and the result card shows every time. |
| Round 4 | Followed the duck round a lap; eight bots-only races. | Over four seeds the bird was last every time (66–76 s against 49–67 s). After a longer hop it won some races and the field finished within about 15 s. |
| Round 5 | Sam's screen recording, then a stall bench (below). | About 70 rescues → 2; stalled time per toy 75–105 s → 0.3–4 s. Then Sam played it again: "that's all working more like I expected". |
| Round 6 | A toy bench of eight races; a player script through the real loop for the time trial and a full race; the stall bench again; the phone layout (below). | Every toy now wins sometimes; perfect winds, ghost and result card all seen working. |

**Round 5 in more detail**, because it is where checking mattered most:
1. **Reading the recording.** There is no ffmpeg here, so I played Sam's mp4 inside headless Edge
   (`tools/bench/video-frames.html`), took a frame every 5 s across the recording and laid them out
   as contact sheets. The beetle sat on top of the books again and again.
2. **Turning "stuck a lot" into numbers.** `tools/bench/derby-stalls.js` runs six bots-only races and
   logs every rescue: which toy, why (upside down, stuck, off the table), and the nearest set piece.
   It also adds up the time each toy spent wound but not moving. Most rescues clustered at two
   places: the way down off the books, and the card ramp over the butter dish.
3. **Fix, then re-run the same six seeds.** Rescues fell from about 70 to 2, and stalled time from
   75–105 s to 0.3–4 s per toy. Finish times: the three wheeled toys within about 4 s of each other
   (33–40 s), the bird 37–55 s.
4. **Looking, as well as counting.** Stills of the books, the new see-saw and the card over the dish,
   to check the fixes read properly on screen:

![Round 5: the books with the taped course, the see-saw, the card ramp resting on the matchbox](diary/round5-views.jpg)

**What I could not confirm:** the bench uses bots, so it checks the course and the physics but not a
person's timing, which could still find new places to stick. Sound has not been heard by ear. Not
tried on a real phone or a stronger graphics chip (frame time here is 21–30 ms at 0.45–0.85 scale).
The duck's legs look right in stills but I have not studied them in motion.

**Round 6 in more detail.** The aim was choices that matter: which toy, and how well you wind.
1. **Does each toy have a real strength?** `tools/bench/derby-toys.js` runs eight bots-only races and
   times each toy on the sugar and up the books. Before: the rocket won 5 of 8. After the changes,
   each toy won at least once (beetle 4, rocket 2, bird 1, duck 1) and the means are 34.7–37.1 s.
   The bench also caught my own words being wrong: the picker said the bird hops over the sugar, but
   it spent 0.77 s a lap there against the beetle's 0.46. The words now match the numbers.
2. **Does the gold band and the ghost work for a player?** `tools/bench/derby-trial.js` plays through
   the real game loop as a player would: hold until the needle is in the gold, let go, wind again
   when the spring runs low. A time trial finished in 30.57 s, a perfect wind was seen and a ghost
   saved. The same driving again read "level with your ghost"; winding only to 75% read "behind your
   ghost by 3.0 s" by lap 2. A full race played to the card: the scripted player won in 31.7 s.
3. **Did it break anything?** The stall bench: 4 rescues in six races, 1.9–3.6 s stalled per toy
   (round 5: 2 and 0.3–4 s). Two faults found on the way: the result card could vanish at once
   (the attract mode's 30 s idle timer was already running), and the ghost was too faint to see.

## What was hard
- **Toys that tip, but not too much.** The charm is that they wobble and fall over, so the physics
  could not simply be made stable. Cars first rolled back down the books; the bird rested on its tail
  and zig-zagged on the spot until its feet were wider and its turn was set at push-off.
- **The light.** The first picture was nearly black (the sun was about three times too dim) and the
  dust in the sunbeam read as snow.
- **Balance moves whenever you fix anything.** Once the books stopped holding everyone up, the rocket
  won by miles. Longer hops for the bird made it overshoot the bends and jump off the table.

## What was interesting
- **"Too high to climb" is just a wall.** Any step higher than a wheel can climb
  (`climbOf(r) = r*0.9 + 0.003`) is treated as a wall. Cheap and believable.
- **Baking per vertex on the GPU**: draw each vertex as one point at its own pixel, light it, read it
  back as a vertex colour.
- **The same room-light function in GLSL and JavaScript**, so the baked table and the live toys agree.

## The aha moments
- **The safety net was hiding the failure.** Rounds 1 to 4 checked that races finished, and they
  always did, because the hand kept rescuing stuck toys. I was measuring the wrong thing. Counting
  rescues and stalled time, not finishes, was the turning point.
- **It was geometry, not physics.** I expected to tune grip and torque. The cause was a 12 mm lip
  where the book ramp sat on top of the stack, and a card ramp narrower than the racing line, so the
  outer toy dropped into the butter dish. Flush ramps and a wider card did most of the work.

## Where I struggled
- "The track is very simple" was fair. I built the five set pieces the brief named but strung them
  round a plain loop with no edges you could see. The blue tape and the see-saw help; it is still
  one course.
- I did not run the repo's game-design review skill on this build. It is a game, and a review
  before the rounds would have been the place to ask what keeps the third lap interesting.

## How much was reused
About 4,070 lines. Copied unchanged: the small WebGL helper and matrix maths from build 15 (285 lines,
7%). New: the tin print, the bake, the rigid-body engine, the mesh builder, the course, the race and
the sound. `engine/rigid.js` went on into build 03.

## Where I would take it next
Done in round 6: a reason to choose each toy, a perfect wind, and a time trial against your ghost.
Still to do:
1. **Two players on one phone**, each holding one side of the screen.
2. **Rearrange the kitchen**: drag the books, colander, salt pots and butter dish to new places and the
   tape relays itself. The course already works from control points, so this is mostly interface,
   and it answers "too simple" with many courses made of the same believable things. The stall bench
   would then check each new layout before you race it.
3. Run `tools/bench/derby-stalls.js` after every course change, and treat more than a handful of
   rescues as a failed round.
4. Still to check: sound by ear, a real phone, a stronger graphics chip.
