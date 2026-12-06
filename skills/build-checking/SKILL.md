---
name: build-checking
description: How to check a showpiece build or game round so it is right before Sam sees it, and what only Sam can judge. Use at the start and end of every improvement round, when Sam reports a fault ("it stalls", "it gets stuck", "it's not engaging"), and before saying a build works.
---

# Build checking

Use this on every round of a build in this repo: before you change anything, after you change it,
and before you tell Sam it works. It comes from rounds on builds 01–04 (Dec 2026), where Sam found
eight things my own checks missed. Three were faults a newcomer meets in the first minute (toys
stuck again and again, black frames, a film that stalled at every new shape). Five were judgements
(not engaging, secrets that need no thought, a lens blur that looked right in stills but hid the
subject in motion). This skill catches the first kind yourself, and asks Sam the right questions
for the second.

Works with any model that can run a headless browser. In this repo that is `tools/cdp.py` (headless
Edge on the real graphics chip, Python standard library only) and the scripts in `tools/bench/`.
UK English, plain words.

## Rules
- **Sam's words outrank your checks.** Quote him at the top of the round. If he says it stalls, it
  stalls, even when every check of yours passed: find out what your checks stepped round.
- **Watch it as a newcomer first.** A cold load, a fresh browser profile, no test handles, the first
  minute. Test handles (`?t=`, `__still`, `__set`) wait for things a viewer has to sit through, so
  they cannot see that wait.
- **A fault gets a counter before it gets a fix.** Write the bench that shows the fault as a number,
  see it fail, fix, see the number change. A fix you cannot measure is a guess.
- **Every safety net gets its own check.** Rescue hands, adaptive resolution, skipped redraws and
  retries can hide a fault or cause the next one. Count how often each one fires.
- **Report only what you ran.** Say which checks you ran and with what numbers, and list what you
  could not check. "Tested" in a log is a claim, not a check.

## The round, step by step

### 1. Before changing anything
1. Read `STATUS.md`, the build's `ROUNDS.md` (especially "Still open") and Sam's latest words.
2. **Run the first-minute check** on the build as it is now (below). Note anything a newcomer
   would meet: an empty screen, a stall, a black frame, a moment with nothing to do.
3. **Is the change about feel?** (Is it fun, clever, clear, too slow, too hard?) Then ask Sam one
   short question with two or three concrete options, and a recommendation, before you build. If he
   is away, build the smallest version of the likeliest option and say which you chose and why.
4. For games and toys: run `skills/game-design-review` (it uses `skills/game-design-principles`).

### 2. Turn each complaint into something you can count
| Sam says | Count this |
|---|---|
| It stalls, freezes, jumps | Pictures held too long, and frame gaps, from page load (`first-minute.js`, `clay-stalls.js`) |
| Black or blank flashes | Dark frames, every frame, for 40 s or more (`clay-black-frames.js`) |
| Things get stuck | How often each rescue fires and where, over many runs (`derby-stalls.js`) |
| Not engaging, just watching | Seconds per stage with nothing for the viewer to do; inputs that do nothing |
| Secrets or puzzles need no thought | For each: what the world shows that hints at it; what a near miss does |
| Too hard or too easy | A bench of code players (`skills/choice-and-systems-design`); a stand-in newcomer (step 4) |
| Hard to tap on a phone | The tap map at 390 px with touch: size of each area in px (`thermostat-tap-map.js`) |

### 3. Check the change on the rungs it needs
| What changed | Checks it needs |
|---|---|
| Loading, compiling, resolution, sizing | First-minute check on a **fresh profile** and on a used one; black-frame bench; 40 s of live play |
| Look (light, material, framing) | Fixed stills before and after side by side; phone 390 px; the moment in motion, not only a still |
| Rules, balance, physics | A bench over many runs, before and after; the real loop at full speed |
| Anything you touch or click | Real input through the browser driver, aimed by asking the page where things are on screen; touch at 390 px |
| A reaction under a second long | Sample the page's state every 50 ms; screenshots on this PC take longer than the reaction |
| A puzzle or secret | The near miss first, then the answer, by real input; check each one gives the right reply |
| Sound | Errors only, unless someone listens; say so |

### 4. A stand-in newcomer (puzzles, secrets, games)
You know the answers, so you cannot tell if they are too hard. Give a fresh model session only
the page (through the browser driver) and the clues the player sees, with a limit of taps or
minutes. Ask it to find as much as it can and to log what it tried. Count what it found, what it
tried that did nothing (each is a place to add a reply), and what it never tried. It is not a
person, but it does not know the answers. Treat the result as a hint, not a verdict.

### 5. Before you say it works
1. The first-minute check again, on a fresh profile.
2. The bench for each complaint: before and after numbers.
3. No page errors at desktop size and at 390 px.
4. Write the round in `ROUNDS.md`: Sam's quote, what changed, **How it was checked** (the checks
   and their numbers), and **Not done or not confirmed**. Add a row to the build's `DIARY.md`.
5. Commit and push (see `AGENTS.md`).

## The first-minute check
`tools/bench/first-minute.js` works on any build with a canvas that keeps its picture
(`preserveDrawingBuffer: true`). From load it logs the first real picture, black spans, spans where
the picture did not change for over 0.5 s, frame gaps over 100 ms, every change of loading or status
text, and errors.

```
python tools/cdp.py http://localhost:8613/builds/<build>/ --profile "$TEMP/cdp-fresh-$RANDOM" --step "eval:window.__fmSecs=45" --step "eval:$(cat tools/bench/first-minute.js)"
```

- **Use a fresh profile for a first visit.** The graphics driver saves what it compiles, so a
  profile used many times hides the first visitor's wait. On the clay film that was the difference
  between the film playing at 8 s and at 30 s. The test driver kills the browser at the end, so a
  fresh profile never saves anything: every run on one is a first visit.
- Run it at 390×844 with `--mobile` too. Its first runs (6 Dec 2026): 01 and 04 clean (a picture
  within about a second); 02 waits about half a minute on a first visit; 03 runs at a few frames a
  second at phone size. Each was news to me.
- Read the "still" spans against what should move. A film should have none over half a second; a
  piece at rest may.

## Mistakes that got past me before
- Test handles that wait for programs or the set, so the checks never saw the wait (02 round 7).
- A rescue hand that made every race finish while toys stuck again and again (01 round 5).
- Adaptive resolution that caused black frames, then stops while the film played (02 rounds 5, 7).
- Skipping redraws when nothing changes, which froze a lens half way (03).
- A quick pass through a state counting as being in it: turning through the showers counted as rain
  (04 round 7). Make states last a moment before they count.
- Timing from arriving somewhere instead of leaving it (the cold snap, 04).
- A small tap area shadowed by a neighbour: the bird on the roof took taps meant for the house
  (04 round 7). Map what taps hit around anything you add.
- Controls that scroll away while the thing plays (the director's numbers, 02 round 7).
- Building everything at once can still lose to building in order: try both and time a first visit.
  On this chip the driver builds and draws in one queue (02 round 7).
- Windows line ends in a file read as text, so a pattern never matched (02 round 3).
- Navigating to a new page inside one browser-driver session can hang: one run per still.

## What only Sam can do
Say these plainly at the end of a round, rather than implying they were checked:
- Whether it is fun, clever or beautiful in motion. You can check it works; he judges if it's good.
- A real phone in the hand (touch and tilt are emulated here), vibration, and sound by ear.
- A faster graphics chip, and the first visit on his own machine.
- Direction: which build, what order, when a round is enough, whether to install tools.

When a round turns on one of these, end by asking him to try that one thing, and name it.
