# 04 The thermostat: dev diary

Built on 5 Dec 2026 by Claude Opus 5.5: v1, four rounds of my own, then round 5 after Sam played it,
round 6 on 6 Dec from the "where next" list below, and round 7 the same day after Sam played round 6.
The brief: a round wall thermostat whose 1980s LCD face shows a little world; every degree changes
something, and there are secrets to find. The overview of all the builds is in `/DIARY.md`.

## How I built it
- **The rules of the medium, written before code** (they are at the top of `ROUNDS.md`): segments
  are only on or off and fixed in place; motion is one figure going off as the next comes on; one
  layer of electrodes, so no two segments may overlap; segments cast a faint shadow on the reflector
  behind; switched-off segments show as ghosts at a slant; liquid crystal is slow (about 90 ms).
- **Segments as stamps.** Each of the 259 segments is drawn once into its own small canvas. Each frame
  the stamps are laid onto one texture at their current level, uploaded only when something changed.
- **The world is a pure function**: `segmentsOn(degree, ...)` says which segments are on. No hidden
  state, so a still at 18 °C is the same every time, which made testing exact.
- **Direction matters**: turning up is spring (buds, blossom, leaves); turning down is autumn (leaves
  fall). The same degree looks different by the way you came.
- **A photograph, not a diagram**: brushed steel turned on a lathe, a knurled grip, glass with a
  smudge, painted plaster, and window light that follows the season on the dial.

## How I checked it worked, and what confirmed it
| Stage | How I checked | What confirmed it |
|---|---|---|
| Rules | An overlap checker (`findOverlaps` in `engine/lcd.js`, listed on `demo/segments.html`) that counts pixels shared by each pair of segments. | Lists every pair that would be impossible on a real panel. Most were fixed; some never-together pairs still share space (see below). |
| v1 | Stills at many degrees; frame timing. | About 57 fps at 1920×1080 on the Intel UHD 615 at full scale. |
| Round 1 | Stills at 0, 4, 24, 31 and 40 °C, the angled view and 390 px portrait; dragged the ring to 0, turned the wheel to 4. | Both secrets were found and listed. Tree clusters read as flowers, flat light, small on phones: each fixed and re-shot. The auto-scaler had dropped to half scale on one-off stalls; after, it holds full scale. |
| Round 2 | Stills at five degrees, the close view, the angled view, phone at 24 and 36. | Figures were 3–4 mm tall on a phone, so the LCD was made about 30% bigger. A 34 px gap in the ground line found and closed. |
| Round 3 | Each secret in the close view, three frames apart with the LCD clock running; the power-on; a turn to 40 by keyboard; 3 s of frame timing; sound on. | Three secrets were one small still segment, so they were animated. 57 fps at 0.99 scale. Sound on threw no errors. |
| Round 4 | Stills before and during a lightning frame; the room at 1, 27 and 38 °C. | The room light now follows the dial; 56 fps while turning. |
| Round 5 | Real clicks and a real flick through `cdp.py` (below). | Each reaction and the flick seen working. Sam: "that's all working more like I expected". |
| Round 6 | The tap map at three temperatures on laptop and phone; real clicks and finger taps on each new thing; sampling segments after a tap; fixed stills of the new secrets; tilt through the browser's orientation override (below). | Every new tap and both new secrets found by real input; tap areas measured before and after. |
| Round 7 | Sam: the secrets need no thought. Every new puzzle tried by real clicks, the wrong move first; a map of what taps hit round the house; finger taps on a phone; stills of each puzzle's steps (below). | All nine found by real input and every near miss refused; three faults found and fixed on the way. |

**Round 5 in more detail.** Sam found it beautiful but with little to do. To check the new things
work with real input:
1. **Where can you tap?** `tools/bench/thermostat-tap-map.js` sweeps the screen every 6 px and asks
   the page what a tap there would hit (a ray from the eye to the LCD face, then the segment boxes).
   That gave the middle of each tappable area to aim real clicks at.
2. **Tapping.** Four real clicks at 18 °C, on the person, the house, the pond and the tree; a
   screenshot during and after each. Each reaction started and then settled back.
3. **The flick.** A fast drag let go at 11 °C left the ring coasting at 39 degrees a second, clicking
   through each degree, and it came to rest against the stop at 40.
4. **The riddles.** The secrets list read back as clues, not numbers.

![Round 5: the panel at 18 °C at rest, during taps (smoke from the chimney, leaves falling, the person waving), and after a turn (SET showing)](diary/round5-taps.jpg)

**Round 6 in more detail.** More to touch, taps that matter, and the phone as part of it.
1. **Are the small things big enough for a finger?** The tap map at 390 px with touch said no: the
   ducks were about 23 px across, the bird 27, the skater 29 (a fingertip is about 44). A tap now
   finds a small thing within 22 px of it first; after, 60, 57 and 70 px.
2. **Does each new tap do something?** Real clicks and finger taps on the ducks, the bird, the
   swallows, the snowman and the skater each started the right reaction. My pictures of the snowman
   missed his reaction twice: screenshots take longer here than the 0.6 s his hat was off. Sampling
   the segments every 50 ms showed it working, and the hat now stays off about a second.
3. **Can the tap secrets be found?** Tapping the person with the ducks out found the feeding secret,
   on a laptop and on a phone. Three knocks on the ice found the other, though one run missed: the
   page had been busy between press and release, so a quick tap looked like a press. Taps are now
   timed by the input events, not by when the page gets to them.
4. **Does tilt work?** A new `orient:` step in `cdp.py` sets the phone's angle through the browser's
   own override, so the page gets real orientation events: the view turned each way and eased back
   to the middle when held still.

![Round 6: new taps at 20 °C and 0 °C](diary/round6-new-taps.jpg)
![Round 6: the two tap secrets step by step](diary/round6-tap-secrets.jpg)
![Round 6: the phone tilted left, level and right](diary/round6-tilt.jpg)

**Round 7 in more detail.** Sam: "there isn't really any intuition or logic or intelligence required
to work out the secrets". Eight of the eleven were "hold the ring on a number"; the riddles only hid
which number. I rebuilt them as nine small puzzles, each with three parts: something on the panel
that wants something (a hedgehog asleep under the tree, a sun squinting in the heat, a frog waiting
for a kiss, a cat that hates rain), an action with verbs the world already had (a tap, or a tap just
after another), and the right season or weather. A near miss answers back: the hedgehog twitches and
sleeps on in winter, the frog just hops, the sun just winks.
1. **The right move and the wrong one, by real clicks.** For each puzzle I made the near miss first,
   then the answer, and read back the secret and the found list after each click. Hedgehog: asleep at
   12 °C going down and at 0 °C, woken at 11 °C going up. Skater alone, nothing; snowman then skater,
   the figure of eight. Sun at 13 °C, the rainbow; at 16 °C with no rain, nothing. Door while raining,
   no cat; door at 16 °C after the rain, the cat. Frog alone, a hop; person then frog, the heart.
   Sun at 40 °C alone, a wink; person then sun, the shades.
2. **What the first run found.** The rainbow and the cat failed at first. Reading what each click hit
   showed why: my tap on the sun landed on the swallows the bird had just sent up, and a quick turn
   from 0 to 20 had counted as rain, so the cat went out at 20 °C. Rain now has to last two seconds,
   and the sun has its own small tap area.
3. **Can you tap the house?** A map of what a tap hits round the house (one letter for each spot)
   showed the bird on the roof covering most of it and the person in front covering the door. The
   door now has its own area, so "let them out" works where you would tap. The map after shows the
   door, the bird on the roof and the person's body each clear.
4. **Old secrets still work?** Three knocks on the ice, yes. The cold snap failed after resting at
   40: it was timed from arriving at 40, not leaving it, a fault since round 5. Fixed; a slow turn
   down still does not count.
5. **On a phone.** Finger taps at 390 px: snowman then skater, and person then frog, both found.

![Round 7: each puzzle step by step (stills)](diary/round7-puzzles.jpg)
![Round 7: on a phone, the figure of eight and the frog prince found by finger taps](diary/round7-phone-taps.jpg)

**What I could not confirm:** a real finger on a real phone (touch and tilt were emulated), the sound
by ear, and a stronger graphics chip.

## What was hard
- **Fitting a whole world into 259 segments with no overlaps.** A real panel has one electrode layer.
  Segments that are never on together still share space in places (the pond, the tree's blossom and
  leaves, the secrets' frames). It shows in the power-on test and faintly in the ghosts.
- **Making a flat LCD look photographed.** It needed the reflector shadow, the ghosts, the colour drift
  at a slant and the window light falling off across the wall before it stopped looking like a render.

## What was interesting
- **The power-on test**: every LCD of the time lit all its segments for a moment at switch-on. Doing
  that here also shows, in the first second, the whole world the panel can draw.
- **The room joins in**: low cool light in winter with a long blue shadow, high warm light in summer,
  and each lightning frame on the LCD flashes the real room.

## The aha moments
- **The secrets list gave the answers away.** It showed "Something at 13 °C?", which turned discovery
  into a checklist. Riddles ("Unlucky for some.") kept the hunt, but only for a while: a riddle that
  hides a number is still "find the number". Sam saw that; I had not. A secret is worth finding when
  the world shows a want and you work out how to meet it.
- **The interaction was already drawn.** The person, the pond, the smoke and the leaves were all
  segments that existed. Tapping them only needed a way to find what was under a finger and a quicker
  beat for the reaction.

## How much was reused
About 1,930 lines. Reused: the WebGL helper from 02 (223 lines, 12%). New: the LCD engine
(`engine/lcd.js`, reusable for any segment display), the art, the world, the renderer and the sound.

## Where I would take it next
Done in round 6: more to tap, two secrets that combine a tap with the temperature, tilt, and tap
areas sized for a finger. Done in round 7: the secrets are puzzles you work out. Still to do:
1. **Remove the remaining overlaps** by laying the art out on a strict electrode plan.
2. **A real phone**: check the tap areas and the tilt in the hand.
3. **A clock mode**: let the thermostat keep the real time of day, so the world is dark at night.
4. **Watch someone try the puzzles.** I know the answers, so I cannot tell which are too hard or
   too easy. The clues may need tuning once Sam (or anyone) has played them.
