# Benches: the checks behind the rounds after Sam played the builds

These are the scripts I used on 5 and 6 Dec 2026 to measure the faults Sam found by playing builds
01–04, to confirm the fixes, and to check the rounds made from the dev diaries. Each one is pasted into the page through `tools/cdp.py` as an `eval` step
(headless Edge on this PC's real graphics chip), with the build served from a local server.
Each build's `DIARY.md` says what the numbers were before and after.

| File | Build | What it measures |
|---|---|---|
| `derby-stalls.js` | 01 | Six bots-only races (seeds 1–6, no drawing, 160 s cap). Logs every time the rescue hand comes in (which toy, why, the nearest set piece and the place on the table), the time each toy spent wound but stopped (under 3 cm/s), and the finish times. Run from the build folder: it imports `./src/race.js`. |
| `derby-toys.js` | 01 | Eight bots-only races. Per toy: wins, mean time, time on the sugar per lap, time up the books, perfect winds and rescues. Checks each toy's strength is real. |
| `derby-trial.js` | 01 | Plays a time trial (or a race, `window.__trialMode = 'race'`) through the real game loop as a player would: hold to the gold band (`__windTo`), let go, wind again when low. Reports the time, perfect winds, the result card, the best time and whether a ghost was saved. |
| `clay-black-frames.js` | 02 | Wraps the film's final draw and reads five points of the screen every frame for 40 s of live play. A frame with four of the five points near black, after the first picture, counts as black. Logs when it happened, the picture size and whether the set was ready. |
| `clay-director-sheet.js` | 02 | Draws each director's number at both ends of its range at its key moment, on one sheet (a JPEG data URL). |
| `kintsugi-screen.js` | 03 | Works out where a point on the bowl lands on screen (`__scr`), so clicks and drags hit the real bowl. |
| `kintsugi-pieces.js` | 03 | Screen position of every piece on the board, so each test click lands on a real piece. Needs `kintsugi-screen.js` first. |
| `kintsugi-seams.js` | 03 | Brushes every other seam through the real brush call, to check coverage counting and the fill. |
| `kintsugi-strength.js` | 03 | Breaks twelve bowls, mends each at a set strength, breaks them again and counts how much old seam opens: does a careful mend hold better? |
| `first-minute.js` | any | Watches a build the way a newcomer meets it, from load: first real picture, black spans, spans with no change over 0.5 s, frame gaps, loading and status text, errors. Reads the biggest canvas, so needs `preserveDrawingBuffer: true`. Use a fresh `--profile` for a first visit: a used one has the driver's saved programs. See `skills/build-checking`. |
| `clay-stalls.js` | 02 | For 45 s from page load, logs every picture held longer than 0.2 s once the film has started, every relayout of the desk and the page's loading note. Shows stalls a viewer would see. |
| `thermostat-tap-map.js` | 04 | Sweeps the whole screen every 6 px and asks the page what a tap there would hit: the middle of each tappable area and its size in taps (each tap is a 6 px square). Real clicks then go to those points. Run at 390 px with `--mobile` to check areas are big enough for a finger. |
| `video-frames.html` | any | Reads a screen recording with no ffmpeg: put it beside the recording as `rec.mp4`, open it through `cdp.py`, call `seek(t)` and take a shot. That is how I pulled frames from Sam's recording. |

Example:

```
python tools/cdp.py http://localhost:8613/builds/01-wind-up-derby/ --wait "document.body.classList.contains('ready')" --step "eval:$(cat tools/bench/derby-stalls.js)"
```
