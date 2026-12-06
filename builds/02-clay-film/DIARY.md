# 02 Clay film: dev diary

Built on 5 Dec 2026 by Claude Opus 5.5: v1, four rounds of my own, then round 5 after Sam watched it,
round 6 on 6 Dec from the "where next" list below, and round 7 the same day after Sam watched round 6.
The brief asked for a plasticine stop-motion film rendered in Blender's Cycles from a Python script,
with the script shown beside it. The overview of all the builds is in `/DIARY.md`.

## How I built it
- **The medium had to change.** There is no Blender and no ffmpeg on this PC, so the film is ray
  marched live in the browser from distance fields, and the "script" beside it is the real JavaScript
  that poses each picture (`src/film.js`), loaded as text and lit up shot by shot. The code you read
  is the code making the picture you see, which I think keeps the spirit of the brief.
- **Stop-motion rules, held strictly.** 12 pictures a second (on twos), so the clay moves in steps and
  holds between them. Every change of shape is a hand action you could follow (rolled into a coil,
  wound into a shell, squashed, pulled in two, pressed back), never a morph. The clay "boils" a little
  every picture, as real clay does under an animator's hand. Fingerprints change only when the hand
  touches it, so the teapot can pour without its surface crawling.
- **The set is drawn once.** Mat, wall and tools never move, so they are drawn with eight jittered
  passes into a kept picture, and each new picture only marches the clay inside its bounding sphere.

## How I checked it worked, and what confirmed it
| Stage | How I checked | What confirmed it |
|---|---|---|
| v1 | A compile-timing page (`tools/compile-test.html`) that times every shader program on this PC's chip; loading the page in headless Edge. | The first clay shader took over 40 s to compile and hung the page. After the fixes below, 2–8 s per shape (for example 2.6 s and 7.9 s for two of the six), and the film starts once the first is ready. |
| Round 1 | Close crops at full size; a frame-rate log from the live page. | Found ringed lens blur, cracks everywhere, flat marble. Measured 11.75 pictures a second at about 0.47 scale on the Intel UHD 615. |
| Round 1 | (an accident) | The graphics chip reset during a test loop. Edge's log showed "GPU process exited unexpectedly". The cause was my own wait helper, which read a float picture as bytes, so it never waited and work piled up. This is why I wrote `tools/cdp.py`. |
| Round 2 | A contact sheet of 15 moments through the film. | The clay filled only a fifth of the frame and there was 0.7 s of empty mat after the whale dives. |
| Round 3 | The whole page at 1280×720 and at 390 px on a phone, not just the film. | The script panel never lit up the current shot: the file had Windows line ends, so no marker matched. Fixed and seen to follow the film. |
| Round 4 | Strips of consecutive pictures, to see what changes between them. | Found the teapot floating as it tipped, a seam on the snail and the marble jumping at the pull. All three gone in the same strips after. |
| Round 5 | Sam's recording; a black-frame bench; a before-and-after pair for the lens. | 34 black frames in 40 s at 1920×1080 → 0, and 0 at 1280×720. Sam: "that's all working more like I expected". |
| Round 6 | A real mouse drag and a real finger drag on the new numbers; a sheet of every number at both ends; the black-frame bench again (below). | The film follows each number; four faults found and fixed on the way. |
| Round 7 | Sam watched it: "the animation stalled in between each shape". A new probe that watches the film play from page load (`tools/bench/clay-stalls.js`); real drags while the film plays (below). | Holds of 3.5–4.5 s at each new shape → none over 0.2 s once playing, on two runs. All six clay programs ready in about 14 s instead of 37. Black frames still 0. |

**Round 5 in more detail:**
1. **Reading the recording.** I took a frame every 1.5 s through the clay part of Sam's recording
   (`tools/bench/video-frames.html`). One picture in the middle of the film was black.
2. **A bench that sees what Sam saw.** One black frame in a few seconds is easy to miss in stills. So
   `tools/bench/clay-black-frames.js` reads five points of the screen after every frame for 40 s of
   live play, counts frames where nearly all of them are black, and logs the picture size and whether
   the set was ready at that moment. That log showed every black frame came just after a change of
   resolution.
3. **The first fix was not enough.** After the first change the bench still counted black frames.
   The log showed two size changes back to back throwing away the held picture, and then pictures
   starting before the new set was ready. Only when both were fixed did it read 0, at two sizes.
4. **The lens.** I rendered the same two moments with the old and new aperture side by side, to check
   that the clay is sharp while the room still falls away:

![Round 5: lens blur before (left, aperture 2.4) and after (right, 1.0), at the pour and later in the film](diary/round5-lens-before-after.jpg)

**What I could not confirm:** the film on a stronger graphics chip or a real phone, and the sound by
ear (it is made in code; its levels have not been measured). The bench samples five points, so a
frame that is black only in a corner would not count.

**Round 6 in more detail.** The aim was to let the viewer direct: six gold numbers in the script
(palm, shell turns, creep, tip, dive, throw) that the pose code really reads.
1. **Does a drag change the film?** A real mouse drag on "throw" took it from 4.8 to 6.9; the film
   jumped to picture 143 (the rocket in flight), paused and redrew higher. The first try showed the
   script panel scrolling away under the pointer, so it now keeps still while you direct.
2. **Is every value safe?** `tools/bench/clay-director-sheet.js` draws each number at both ends of
   its range at its key moment. The first sheet had wrong tiles because the live loop drew between
   the test's pictures; a test handle stops it. The clean sheet showed two limits too wide (the shell
   swallowed the snail's head, the pot leaned into the cup), now narrowed.
3. **Does it work by finger?** On a 390 px phone a finger drag first moved "palm" only 0.16 → 0.20 and
   scrolled the page, because browsers ignore touch settings on inline text. As inline blocks the same
   drag went 0.16 → 0.34. The new step buttons covered the clay, so they moved to the corner.
4. **Did it break anything?** The black-frame bench: 0 in 40 s at 1920×1080.

![Round 6: each director's number at both ends of its range](diary/round6-director-extremes.jpg)

**Round 7 in more detail.** Sam said the film stalled between shapes, and wondered if the director's
numbers were to blame. They were not, and the stall was older than them: it had been there since v1.
1. **Seeing what Sam saw.** I wrote a probe that sits in the page from load and logs every picture
   held longer than a quarter of a second, every time the desk is laid out again, and the loading
   note. Its first run showed the film holding the ball for 3.8 s, then the squash for 3.5 s, then
   the kneading for 4.5 s, each at a change of shape, and the compile times beside it: 4.5–8.2 s for
   each clay program, built one after another while the film's clock ran on.
2. **Is building them side by side quicker?** A test that hands all six to the driver at once took
   18.7 s while the page was also building its own, against 37 s one after another. In the film,
   all six were ready about 14 s after loading. I also give each program one tiny draw as soon as it
   is built, because some drivers finish the work at the first draw, which had shown as a 0.6 s jolt
   on the second loop.
3. **The smaller stops.** With the big stalls gone, the probe showed 0.6 s holds three times in the
   first 17 s: each was the resolution stepping up, which lays the desk out again. So the film now
   waits on its opening picture until every clay is built and the resolution has settled, and once
   playing it only ever steps down. My first version see-sawed (506 → 320 → 506 px wide) because the
   frames spent laying out the desk were timed as slow frames; the probe's log showed the pattern,
   and timing only clay frames fixed it. Two runs after: the film starts 11–12 s after loading and
   nothing is held longer than 0.2 s through two loops (one picture on twos is 0.17 s).
4. **Do the numbers work while it plays?** My first real drag in this round missed: the script had
   followed the film and the numbers were off screen. So they are pinned at the top of the panel.
   After: a mouse drag on "throw" mid-play went 4.8 → 7.1 and the film jumped to the rocket; a finger
   drag on "tip" on a 390 px phone went 0.45 → 0.52 and the pour's lines lit up under the numbers.
5. **Did it break anything?** The black-frame bench: still 0 in 40 s at 1920×1080. No page errors.
6. **A first visit (found later, while writing the checking skill).** Steps 1–5 all used my usual
   test profile, which had kept the compiled programs from dozens of runs. Run with a fresh profile,
   a general first-minute probe showed what a first visitor gets: nothing on screen for 26–35 s and
   the page not moving for up to 17 s, then a film that plays through. Still better than round 6,
   which on a fresh profile was frozen on the ball at 40 s. Building the desk and ball first gave a
   picture at 19 s but a playing film only at 41 s, so I kept building everything at once and made
   the waiting note say a first visit can take half a minute on a laptop.

![Round 7: on a phone, the opening ball waiting while the clay is built, then the film playing](diary/round7-wait-then-play.jpg)
![Round 7: "throw" dragged mid-play to 7.1, with the numbers pinned at the top of the script](diary/round7-pinned-drag.jpg)

**What this round taught me.** Every check in round 6 drew pictures through test handles that wait
for the clay programs to be ready, so none of them could see the wait. A viewer meets the film from
a cold start. The probe now sits beside the black-frame bench and should run after any change to
loading, compiling or sizing.

## What was hard
- **The Windows shader compiler.** On Windows, WebGL goes through a layer that turns it into Direct3D,
  and its compiler unrolls loops and copies every function call inline. The fixes I have used in
  every build since: start loops from a uniform zero so they cannot be unrolled; one program per clay
  shape; call the clay function once per program (march, normal, occlusion, thinness and shadow run
  as phases of one loop); build programs in the background and start as soon as the first is ready.
- **A seam on the snail** where shell met foot took three separate fixes (the foot's flattening, its
  marble coordinates, and a jump in the spiral's distance where its angle wrapped round).

## What was interesting
- **The smooth union carries more than shape**: colour, the clay's own coordinates (so marble and
  prints stick to it as it moves) and how hard the parts were pressed (so cracks only show in tight
  bends).
- **Two halves still in one lump must share one marble pattern**, and only drift to their own as they
  part. The eye notices at once when they do not.

## The aha moments
- **My own fix caused the black frames.** The adaptive resolution I added in round 1, to help weak
  chips, is what made them: each change of size laid the desk out again from nothing, and a picture
  finished in that gap had no desk behind it.
- **Taste against legibility.** I had tuned the lens blur on stills to look like macro photography.
  Sam watched it as a film and could not see the clay. The viewer wins.

## Where I struggled
- This PC plays the film at about half resolution, so it is soft in motion (a paused picture refines
  itself to sharp).
- The squash from snail back to a lump is a blend of two shapes, not a true press.
- Of the four, this is the one where the viewer does least. Sam did not raise it, but after his
  comments on 03 and 04 I think it is its weakest point.

## How much was reused
About 1,730 lines, the least reuse of the four: only the WebGL helper (187 lines, 11%) came from
build 01. I added 36 lines to it here for background compiling, which builds 03 and 04 then took.

## Where I would take it next
Done in round 6: six live numbers in the script that direct the film, and step buttons on any screen.
Done in round 7: no stalls (programs built side by side, the film waits at the start, it never stops
to change resolution), and the numbers pinned in reach. Still to do:
1. **Make your own clip**: pick hand actions in order and watch your own film, with onion-skin ghosts
   of the picture before, as an animator sees them.
2. **A true press**: deform the lump from the thumb's contact instead of blending shapes.
3. **Sharper on slow chips**: keep clay from the last picture where nothing moved.
4. **A real video** rendered on a machine with Blender or ffmpeg, to sit beside the live version.
5. Run `tools/bench/clay-black-frames.js` and `tools/bench/clay-stalls.js` after any change to
   sizing, loading or compiling.
6. **A shorter first visit on slow chips**: about half a minute here (8 s on a return visit). Smaller clay programs, or
   a film that starts with the shapes already built and builds the rest in the order they appear.
