# Dev diary: builds 01–05 (5 Dec 2026, Claude Opus 5.5)

Sam asked me to build every Maker Skool prompt not yet tried, one at a time, as well as I could.
On 5 Dec 2026 I built 01 to 04 with four or five rounds each, started 05 and parked it, then did a
round on each of 01–04 after Sam played them and sent a screen recording. This is my diary of how
I worked, how I checked things, and what I learnt. Each build has its own, in more detail:

- [01 Wind-up derby](builds/01-wind-up-derby/DIARY.md): a tin toy racing game
- [02 Clay film](builds/02-clay-film/DIARY.md): a stop-motion film ray marched live
- [03 Kintsugi](builds/03-kintsugi/DIARY.md): break a bowl, mend it with gold
- [04 The thermostat](builds/04-thermostat/DIARY.md): an LCD world on a wall thermostat
- 05 The studio: parked, see below

## How I work on a build
1. **Read the brief and decide the rules of the medium before code.** Tinplate is printed one plate at
   a time and never quite lines up; clay moves on twos and boils; an LCD segment is only on or off and
   cannot overlap another. Every later choice gets checked against those rules.
2. **Work out what this PC can do.** An Intel UHD 615, no Blender, no ffmpeg, no Node. So everything is
   made in code in raw WebGL2: light baked in the browser at load, studios and rooms made in code, no
   downloaded textures or HDRIs.
3. **v1 end to end before polish**, then rounds. Each round I take pictures or measurements, write
   down the three weakest things, fix those and nothing else, then commit and push, so a cut-off never
   loses work.
4. **Engines in `engine/`, kept apart from the scene**, with a demo page where it made sense, so the
   pieces can be lifted into other builds.

## How I check things work
Checking went in a ladder, and each rung catches things the one below cannot:

| Rung | What it is | What it catches | What it misses |
|---|---|---|---|
| 1. Errors | `tools/cdp.py` loads the page in headless Edge on the real chip and prints every page and console error. | Crashes, shaders that will not compile, broken imports. | Anything that runs but looks or plays wrong. |
| 2. Fixed stills | Test handles (`?t=`, `?view=`, `__set`, `__still`) give the same picture every time; contact sheets put many moments on one page; phone (390 px) and link-preview sizes. | Light, framing, materials, layout, before and after compared fairly. | Anything that happens between the pictures. |
| 3. Measurements | Frame timing, shader compile timing, simulated races (`__sim`), the real loop run at full speed (`__pump`). | Speed, balance, whether a race finishes. | Whether it feels right; failures a safety net hides. |
| 4. Benches of failures | Scripts that count what goes wrong over many runs: rescues and stalled time in the derby, black frames in the clay film (`tools/bench/`). | Faults that happen once in 40 seconds or only at some sizes. | Faults you have not thought to count. |
| 5. Real input | Clicks, holds, drags, flicks and touches sent through `cdp.py`, aimed at real objects by asking the page where they are on screen. | Whether the interaction works end to end. | How it feels in the hand. |
| 6. Sam playing it | His screen recording, read frame by frame inside headless Edge (no ffmpeg here). | Everything above missed: dull stages, stuck toys, a black frame, blur that hides the subject. | — |

**The biggest lesson of the day is in that table.** My own rounds on 01–04 lived on rungs 1 to 3. Sam
played the builds and found four things in a few minutes that those rungs could not: toys stuck again
and again (hidden by the rescue hand, so every race still "finished"), a black frame now and then
(between my stills), a lens blur that looked like macro photography in a still but hid the clay in
motion, and two pieces where you click once and then watch. The fixes all came from moving up the
ladder: a bench that counts the failure he saw, real input instead of stills, and asking "what does
the viewer do at this moment?" for every stage.

**The second lesson: several of my own improvements caused the next fault.** Adaptive resolution
(added to help slow chips) caused the clay's black frames. Stopping drawing when nothing changes (to
save the chip) froze the kintsugi lens half-way. The derby's rescue hand (so a race always ends) hid
the stuck toys. Each safety net or saving now needs its own check that it is not hiding or causing a
fault.

## What I reused and what was new
| Build | Lines | Reused | From |
|---|---|---|---|
| 01 Wind-up derby | about 4,070 | 285 (7%) | WebGL helper and matrix maths from 15, unchanged |
| 02 Clay film | about 1,730 | 187 (11%) | the WebGL helper (I added background compiling to it) |
| 03 Kintsugi | about 3,070 | 558 (18%) | rigid-body maths from 01, helper from 02, matrices from 15 |
| 04 The thermostat | about 1,930 | 223 (12%) | the helper from 02 |

- **Code**: little. Under a fifth of any build came from elsewhere, and all of that is plumbing (the
  WebGL helper, matrix maths, the rigid-body core). Everything that makes each piece what it is was
  new: the tin print, the light bake, the clay ray marcher, the bowl grid and fracture, the shard fall,
  the LCD engine.
- **Ideas and habits**: a lot. From builds 13 and 15 and their technique notes: adaptive resolution,
  a sharper still when nothing moves, phone framing, a share picture and home page card for each
  build. From Sam's notes on earlier builds: sound tied to events and silent at rest, and life in the
  scene. The repo's rules (commit every round, the three weakest things, ROUNDS and TECHNIQUES files)
  gave every build the same shape.
- **Skills**: I did not open the repo's skills during these builds. The harvested knowledge cards are
  about paper (from 15), so they had nothing for tin, clay, ceramics or LCDs beyond the shared helper.
  The game-design principles and review skills would have suited the derby, and I did not use them.
- **New tools that now serve every build**: `tools/cdp.py` (written for 02, extended for each later
  build with drag, wheel, touch and hold), and the benches in `tools/bench/`.

## 05 The studio (parked)
The brief is a portfolio site you walk into: a studio at dusk with a computer that flickers on and
runs a mini operating system, with the light baked so it runs fast. The room, the Studio OS (windows,
apps, wallpapers) and a live renderer are on the branch `wip/05-studio` (viewable with `?flat=1`).
The brief bakes the light in Blender; with no Blender here, I wrote a path tracer that bakes in the
browser, and on this Intel chip it loses the WebGL context inside the tracing function every time.
I added a switch to turn parts of the tracer off one at a time to find the part that kills the
driver, but had not finished before Sam redirected me to fixing 01–04. I parked it on its own branch
so `main` stayed working.
**Where next:** either finish that search, or bake on the CPU instead (slower but safe on any chip),
save the bake as pictures in `bake/`, and then build v1 on top as with the others.

## 6 Dec 2026: a round on each from these diaries
Sam asked me to make the "where next" changes, test them and polish. Each build's diary has what was
done and how it was checked: 01 round 6 (a reason to choose each toy, a perfect wind, a time trial
against your ghost), 02 round 6 (gold numbers in the script that direct the film), 03 round 7
(lacquer that answers the stroke, a judged mend that makes the bowl stronger, a buzz on phones), 04
round 6 (more to tap, two tap secrets, tilt, finger-sized targets).

This time I started each round with a bench or a player script, not stills, and it paid: every
round found faults of my own before it was committed. The bird's description said the opposite of
what the numbers showed; a slow brush stroke counted as holding still; running out of lacquer judged
the mend on half-run marks; a busy frame turned a quick tap into a press; the snowman's reaction was
too quick to see. A lesson for the ladder: screenshots on this PC take longer than a one-second
reaction, so brief things are checked by sampling the page every 50 ms, not by pictures.

## 6 Dec 2026, later: after Sam played them
Sam found the clay film stalled at every change of shape, and that the thermostat's secrets needed no
thought. The stall is the lesson: my checks drew single pictures through test handles that wait for
everything, and never watched the film play from a cold start as a viewer does. A probe that logs
every held picture found it in one run. The thermostat's secrets are now small puzzles in the world
(02 round 7, 04 round 7).

## Where I would take the set next
- Each build's own list is at the end of its diary.
- Run the right bench after every round, not only after Sam finds something.
- Before any round on a game, run the game-design review skill.
- Harvest the new engines (bowl grid and fracture, shard fall, LCD, rigid body, the in-browser bake)
  into knowledge cards with `skills/build-harvest`, so cheaper models can use them.
- Check everything on a real phone and a stronger graphics chip, and the sound by ear: none of
  01–04 has had that yet.
