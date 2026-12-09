# 05 – the studio: rounds

A studio at dusk you can visit: a desk with a wide curved monitor and a laptop, a key light, a
microphone arm, shelves with one object for each build in this repo (a click opens its card), a
floor lamp, plants, a window over a lake and hills. A moment after load the monitor flickers on
like a tube. A click on it flies the camera into the screen, into Studio OS: a boot, a desktop,
a dock and windows that drag, resize and stack (notes, terminal, paint, drum pad, a patch-cable
puzzle, videos of the builds, settings with wallpapers).

## v1 (5–6 Dec 2026)
The room, Studio OS and the live renderer were built first with flat light (`?flat=1`). The light
bake on the graphics chip lost the WebGL context on this PC, so the bake moved to the CPU: a path
tracer in Web Workers against the room's own primitives, per atlas texel, direct light from the
lamp, the LEDs, the monitor and the dusk sky, and bounces.

Fixed during v1, each seen in a still: the first bakes were speckled. The edge-aware filter
weighted neighbours by straight-line distance with a fixed width, so coarse charts were never
smoothed. It now weights by distance off the texel's plane (and a wide distance limit), with
four light samples at each first hit. Shipped bake: 32 passes, 24 minutes on this PC's CPU.

## Round 1 (6 Dec 2026)
No words from Sam yet on this build.

**Three weakest things**
1. The mini-OS never left its boot screen: `#os .boot { display: grid }` undid the `hidden`
   attribute, so the boot covered the desktop for ever and nothing in the OS could be clicked.
2. Speckled light in the room (above).
3. No share pictures, notes or home card.

**What changed:** a page-wide `[hidden] { display: none !important }`; the new bake; share images.

**How it was checked** (headless Edge, Intel UHD 615)
- First minute, fresh profile, 1280×720: picture 0.4 s after the page was ready, no black spans,
  no stills over 0.5 s, no frame gaps over 100 ms, no errors.
- 1920×1080: 45 fps, adaptive resolution settled at 0.86.
- Real clicks: the monitor at 2.5 s flies in and shows the desktop by 4.5 s; the dock's terminal
  opens and `help` lists the commands; all seven programs open from the dock, with no page errors;
  a drag in Paint leaves a stroke.

**Not done or not confirmed**
- Phone at 390 px; the card on each shelf object; flying back out; the drum pad and synth by ear.
- The desk view looks at the back of the chair; the key light's box stands in front of the window;
  the keyboard is two plain blocks.

## Sheets and Cells XP (9 Dec 2026, Opus 5.5)
Sam's brief: "Windows XP inside Excel inside a virtual PC, on a web page", after a reel of XP
running in a spreadsheet (justaspreadsheet). So: the room -> the computer -> Studio OS -> a new
program, Sheets -> Cells XP, an XP-style desktop where every pixel is a cell.

**What was added:** `src/os/sheets.js`. A spreadsheet window (name box, formula bar, column
letters, row numbers, sheet tabs, a "Look busy" button that jumps to a dull budget). The desktop
sheet is 72 x 46 cells running Cells XP: a boot screen, a hill wallpaper made of cells (plus night
and plain), five desktop icons (click once to select, again to open), a start menu, a taskbar with
a button per window and a clock, balloon tips, windows that drag and minimise, Log Off and Turn
Off. Programs: Minesweeper (real game, safe first click, flag mode for touch), Notepad (one letter
per cell, saved), Paint (36 x 21 cells, saved), My Computer (drives lead outwards: D: opens Studio
OS's Terminal, E: flies back to the room), Control Panel (wallpaper, gridlines), Recycle Bin, Help.
Every cell has a formula you can read in the bar (`=SKY(3)`, `=COUNTIF(NEIGHBOURS(D5),"mine")`,
`="h"`). Other sheets: system (live cpu and ram bars per open window), apps (click a name to open
it), registry (jokes), budget. Opens directly with `?view=os&app=sheets`.

**Fixed while checking:** the start menu's catch-all click area was on top of its items, so
nothing opened; fast Paint strokes left gaps (now joined).

**How it was checked** (headless Chrome, software GL, 1280x800 and 390x844, `?view=os&app=sheets&flat=1`):
boot to desktop; start menu opens and launches Minesweeper; a Minesweeper click opens a safe area;
double-click on My Documents opens Notepad and typing appears; a letter cell shows `="l"`; a window
drags by its title; a Paint stroke with the red pen; My Computer and Control Panel open; all five
sheets draw; no page errors.

**Not checked:** a real phone; flying in from the room on a real GPU and then opening Sheets; how
the thumbnail on the room's monitor looks; sound by ear. Fan-made: no real logos or wallpaper.
