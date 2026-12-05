# Benches: the checks behind the round 5 and 6 fixes

These are the scripts I used on 5 Dec 2026 to measure the faults Sam found by playing builds 01–04,
and to confirm the fixes. Each one is pasted into the page through `tools/cdp.py` as an `eval` step
(headless Edge on this PC's real graphics chip), with the build served from a local server.
Each build's `DIARY.md` says what the numbers were before and after.

| File | Build | What it measures |
|---|---|---|
| `derby-stalls.js` | 01 | Six bots-only races (seeds 1–6, no drawing, 160 s cap). Logs every time the rescue hand comes in (which toy, why, the nearest set piece and the place on the table), the time each toy spent wound but stopped (under 3 cm/s), and the finish times. Run from the build folder: it imports `./src/race.js`. |
| `clay-black-frames.js` | 02 | Wraps the film's final draw and reads five points of the screen every frame for 40 s of live play. A frame with four of the five points near black, after the first picture, counts as black. Logs when it happened, the picture size and whether the set was ready. |
| `kintsugi-screen.js` | 03 | Works out where a point on the bowl lands on screen (`__scr`), so clicks and drags hit the real bowl. |
| `kintsugi-pieces.js` | 03 | Screen position of every piece on the board, so each test click lands on a real piece. Needs `kintsugi-screen.js` first. |
| `kintsugi-seams.js` | 03 | Brushes every other seam through the real brush call, to check coverage counting and the fill. |
| `thermostat-tap-map.js` | 04 | Sweeps the screen every 6 px and asks the page what a tap there would hit, giving the middle of each tappable area (person, house, pond, tree, sky). Real clicks then go to those points. |
| `video-frames.html` | any | Reads a screen recording with no ffmpeg: put it beside the recording as `rec.mp4`, open it through `cdp.py`, call `seek(t)` and take a shot. That is how I pulled frames from Sam's recording. |

Example:

```
python tools/cdp.py http://localhost:8613/builds/01-wind-up-derby/ --wait "document.body.classList.contains('ready')" --step "eval:$(cat tools/bench/derby-stalls.js)"
```
