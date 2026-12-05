# 02 Clay film: dev diary

Built on 5 Dec 2026 by Claude Opus 5.5: v1, four rounds of my own, then round 5 after Sam watched it.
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
1. **Let the viewer be the animator.** Make a few of the numbers in the script panel live (the squash,
   the pour, the rocket's throw), or a "make your own" mode: pick hand actions in order and watch your
   own clip, with onion-skin ghosts of the picture before, as an animator sees them.
2. **A true press**: deform the lump from the thumb's contact instead of blending shapes.
3. **Sharper on slow chips**: keep clay from the last picture where nothing moved.
4. **A real video** rendered on a machine with Blender or ffmpeg, to sit beside the live version.
5. Run `tools/bench/clay-black-frames.js` after any change to sizing or loading.
