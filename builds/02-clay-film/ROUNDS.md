# 02 Clay: rounds

## v1
A live stop-motion film: plasticine on a green cutting mat under a desk lamp, 14 seconds on twos
(168 pictures, 12 a second), looping. Ball → rolled coil → snail → squashed → pulled apart → teapot
and cup (pours) → kneaded → whale that dives into the desk → rocket that launches on a cotton-wool
puff → lands as a ball. The JavaScript that poses each picture runs beside the film, with the part
making the current moment lit. Space pauses, C hides the code, arrows step pictures, scrub bar on
hover (and after a touch).

Getting it to load safely took most of v1. The first clay shader took over 40 s to compile on this
PC's Intel graphics (the Windows shader compiler unrolls loops and copies every function call),
and the browser pane hung. Fixes: loops start from a uniform zero so they are not unrolled; one
program per clay shape; one call of the clay function per program (march, normal, occlusion,
thinness and shadow run as phases of one loop); programs built in the background with
KHR_parallel_shader_compile; every draw split into slices of rows. Compile is now 2–6 s per shape,
with only the first shape needed before the film starts.

## Round 1
Weakest three, from close crops at full size:
1. **The lens blur showed rings of copies** (a 48-sample spiral spread over 44 pixels). Now each
   pixel turns the spiral by interleaved gradient noise and the finish smooths the half-size blur
   with nine taps: soft, even bokeh with no pattern.
2. **Cracks covered every surface like crazed glaze**, and there were too many white specks. Cracks
   now only show in the tightest part of a bend, and only in some bends; none on the rolled coil,
   whose joins are not bends (this also removed a dotted seam where the snail's shell meets its
   foot). Specks cut to a few.
3. **Marbling read as flat patches.** Now long thin streaks of cream and teal bent by the warp, as
   when colours are rolled together, plus a few broad patches. Fingerprints are finer, broken
   ridges on small pads instead of contour rings; a static hand-made unevenness under the boil.

Also: the rocket's throw stays in frame; the resolution adapts to the machine (a picture must
take under a twelfth of a second); 11.75 pictures a second measured live on this PC's Intel UHD
615 at about 0.47 scale. Found and fixed: the "wait for the GPU" test helper read a float target
as bytes, so it never waited; heavy test loops then queued work until the GPU reset.

## Round 2
Weakest three, from a sheet of 15 moments:
1. **The camera stood too far back**: the clay filled a fifth of the frame, with a lot of empty mat.
   Now a lower, tighter macro view (field of view 21° → 17°): the clay fills the middle third, and the
   spare lump and coil sit soft at the edges as set dressing.
2. **Flat light.** The lamp's cone covered the whole set evenly. Now a pool: full light in the
   middle, falling away to the edges of the frame and up the wall, as a desk lamp does.
3. **A dead beat of empty mat** after the whale dives (about 0.7 s). The rocket now breaks through
   the mat nose first straight after, and its throw is lower (it leaves the top of the frame for a
   picture or two and comes back, a small gag).

## Round 3
Weakest three, judged on the whole page (desktop 1280×720 and a 390 px phone), not just the film:
1. **The script panel never marked the shot.** The file has Windows line ends, so the shot markers
   never matched. Fixed; the lit block now follows the film and scrolls into view. Long lines
   wrap with a hanging indent instead of running off the side.
2. **Stepped edges.** The clay is one ray per pixel, and slower machines draw it smaller than the
   screen. Now: an edge smoother (in the manner of FXAA) and a light, clamped sharpen as the
   picture is enlarged; and a held picture (paused, or a frozen `?t`) sharpens itself by drawing
   the clay six more times with the ray moved within the pixel and averaging.
3. **In-focus clay smeared onto the blurred background** in a halo. The lens blur now keeps a
   sharp object from spreading onto what is behind it.

Also: resolution only adapts once every clay program is built (building slows the page).
New test tool `tools/cdp.py`: drives headless Edge on the real GPU over the DevTools protocol
with only Python's standard library (page screenshots, phone size with touch, keys, taps).

## Round 4
Weakest three, from strips of consecutive pictures and full-size stills:
1. **The teapot floated** when it tipped to pour (it turned about a point under its round
   bottom). It now has a flat foot pressed onto the mat and tips over the foot's front edge, as
   a real pot does; the spout and cup follow.
2. **A seam where the snail's shell meets its foot**: the foot was flattened and the shell round,
   the foot's marble used flattened coordinates, and the spiral's distance jumped where its
   angle wraps. Now the flattening fades in away from the join, the marble uses the same frame,
   the shell has a round start cap and a wide smooth join. No seam.
3. **The marble jumped** at the first pull of "pull apart". The two halves now share one pattern
   while they are still one lump; the second half's marble drifts to its own as they part.

Also: link-preview picture (`share/og.jpg`, the pour) and a home page card.

## Round 5 (5 Dec 2026, after Sam's screen recording)
Sam: "there can be black spots and the depth of field is really aggressive so it's difficult to see clearly". His recording has a black picture in the middle of the film.
1. **Black pictures.** The film picks its resolution to suit the machine, and each change of size laid the desk out again from nothing. Until that finished, the screen was blank, and a picture finished in that gap had no desk behind the clay (black). A test that reads the screen every frame for 40 s of live play counted 34 black frames at 1920×1080. Now the last finished picture stays on screen while the desk is laid out again, no new picture starts until the desk is ready, and a picture half drawn at the old size is dropped. The same test now counts 0 black frames at 1920×1080 and at 1280×720.
2. **The lens blur.** The aperture was so wide (2.4) that even the far side of the clay went soft, and the tools in front were smears. It is now 1.0: all of the clay is sharp, the tools in front read as tools, and the wall and spare clay behind still fall away softly. A before-and-after pair at the pour and the rocket is how it was judged.

## Round 6 (6 Dec 2026, from the dev diary's "where next")
The diary said this was the build where the viewer does least. Now you can direct it.
1. **The director's numbers.** Six numbers at the top of the script shape the film: how hard the palm comes down on the first ball, the turns of the snail's shell, how far it creeps, how far the pot tips, how steeply the whale dives and how high the rocket is thrown. They are gold in the script panel. Drag one sideways (or focus it and use the arrow keys) and the film jumps to the moment that shows it, holds there, and redraws as you drag. The pose functions really read these numbers, so the code beside the film is still exactly the code making it. Double-click a number to put it back, or "Put them all back".
2. **Step a picture at a time on any screen.** When the film is paused, two buttons in the corner step back and forward a picture (the arrow keys did this before, but there was nothing to touch on a phone).
3. **The script keeps still while you direct.** It used to scroll to the lit shot whenever the film moved on, which pulled the number you were dragging out from under your pointer. While you work the numbers it stays put, until the film plays again.

How it was checked:
- A real mouse drag on "throw" in headless Edge: it went 4.8 → 6.9, the film jumped to picture 143 (the rocket in flight) and paused, and the held picture was redrawn with the rocket thrown higher (`diary/round6-throw-drag.jpg`, before above, after below). The first try showed the script scrolling away under the pointer (item 3).
- `tools/bench/clay-director-sheet.js` draws every number at both ends of its range at its key moment on one sheet. The first sheet had three wrong tiles, because the live loop drew its own pictures between the test's; a test handle (`__testHold`) now stops it. On the clean sheet everything rendered, but at the top of its range the snail's shell (1.6 turns) swallowed its head and the pot (0.62) leaned into the cup, so those limits are now 1.4 and 0.58 (`diary/round6-director-extremes.jpg`).
- A finger drag on a 390×844 phone screen first moved "palm" only 0.16 → 0.20 and scrolled the panel: touch-action is ignored on inline text, so the browser took the touch as a scroll. With the numbers as inline blocks the same drag went 0.16 → 0.34 and the squashed ball redrew. The step buttons covered the clay on the phone, so they moved to the corner.
- `tools/bench/clay-black-frames.js` after the changes: 0 black frames in 40 s at 1920×1080.

## Round 7 (6 Dec 2026, after Sam played round 6)
Sam: "the animation stalled in between each shape so I'm not sure the feature you added is working as you had planned."
1. **The film stood still at every new shape, then jumped on.** Each kind of clay has its own graphics program, and they were built one after another while the film played. On this PC's Intel chip each took 4–8 s (37 s for all six), and the film's clock ran on while the picture waited. A probe that logs every picture change found holds of 3.8, 3.5 and 4.5 s on the first play-through, each at a change of shape (ball to squash, squash to knead, knead to landing). Now all six programs go to the driver at once with the desk's, so it builds them side by side: all six ready about 14 s after loading instead of 37. Each also gets one tiny draw as soon as it is built, because some drivers finish the work at the first draw.
2. **Smaller stops whenever the resolution changed.** The film picks its resolution to suit the machine, and each change lays out the desk again (about 0.6 s). That happened three times in the first 17 s of play. Now the film waits on its opening picture ("Mixing the clay · 4 of 6", then "Focusing…") until every clay is built and the resolution has been tried and settled, then plays. Once playing, the resolution only ever goes down (if the machine cannot keep up), never up, so it does not stop the film to sharpen it. The first try see-sawed (506 → 320 → 506 px) because frames spent laying out the desk were timed as slow frames, so now only frames that draw clay are timed, and only once every clay is built.
3. **The director's numbers scrolled away as soon as the film played.** The script follows the film, so the gold numbers at the top were gone within a second, and my first drag test in this round missed them. They are now pinned to the top of the script panel, and the lit shot scrolls into view below them. That also means the script can follow the film while you direct: drag "throw" and the rocket's lines are lit under the numbers.

How it was checked:
- `tools/bench/clay-stalls.js` logs every hold longer than 0.2 s, every relayout of the desk and the page's note, for 45 s of live play. Before: holds of 3.5–4.5 s at each change of shape and 0.6 s at each change of resolution. After, on two runs: the film starts 11–12 s after loading and the longest hold after that is under 0.2 s (one picture on twos is 0.17 s), over two full loops.
- `tools/bench/clay-black-frames.js`: still 0 black frames in 40 s at 1920×1080.
- **A first visit, measured later the same day.** All the numbers above came from my usual test browser profile, which keeps the compiled programs from earlier runs, so it never saw a first visit. The new general probe (`tools/bench/first-minute.js`), run with a fresh profile, found that a first visit on this chip shows nothing for 26–35 s (the page itself does not move for up to 17 s while the driver builds), then plays without stopping. The round 6 version on a fresh profile showed the ball at 15 s and was still frozen on it at 40 s. I tried building the desk and the ball first and the rest after: a still picture came at 19 s, but the film only played at 41 s, because the driver builds and draws in one queue. So all at once stays, and the waiting note now says the first visit can take half a minute on a laptop. A return visit with a well-used profile plays from about 8 s.
- A real mouse drag on "throw" while the film was playing: 4.8 → 7.1, the film jumped to picture 143 and redrew the rocket thrown higher (`diary/round7-pinned-drag.jpg`). A finger drag on "tip" on a 390 px phone while playing: 0.45 → 0.52, the film jumped to the pour with its lines lit under the numbers. Phone wait and play: `diary/round7-wait-then-play.jpg`.

Not done: a quicker first visit (about half a minute on this chip; smaller clay programs are the only real cure); a quicker build of the clay programs themselves (they are already written so the clay is compiled once per program); not checked on a stronger chip, where the wait should be a second or two.

## Still open
- On this PC's Intel UHD 615 the film plays at about half resolution and is soft; paused pictures
  refine to sharp. Not seen on a stronger GPU or a real phone.
- Sound not heard by ear (made in code; levels not measured).
- The squash from snail to lump is a blend of shapes, not a true press.
