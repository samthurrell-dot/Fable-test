# 04 The thermostat: rounds

## Rules of the medium (decided before code)
- **Segments**: black shapes that are only on or off, each fixed in one place. No moving, no
  scaling, no in-between states. Motion is one figure going off as the next comes on.
- **Edges**: crisp, drawn once in code; bold lines (6-9 units in a 1000-unit panel), round ends,
  cut gaps of 4 units or more between the parts of a figure.
- **One layer**: real segments are one layer of electrodes, so no two may overlap. A checker
  (`findOverlaps` in `engine/lcd.js`, shown on `demo/segments.html`) lists any pair that does.
- **Colour**: grey-green reflective backplane, near-black segments; a segment's shadow falls on
  the reflector about half a millimetre behind, offset away from the window light; the segments
  that are off show as faint ghosts, more so at a slant; the polariser drifts yellow toward the edge
  and as the view slants; contrast drops at a slant.
- **Time**: a segment takes about 90 ms to go dark and a little longer to clear. The figures
  move on the panel's own slow clock (one step every 0.38 s).
- **The object**: a photograph: brushed steel ring turned on a lathe (highlights stretch across the
  grooves), knurled grip, white wall plate, glass with a faint sheen, smudge and dust, painted
  plaster wall with a soft shadow, window light from the upper left.

## v1
- 250 segments in a round panel: a 40-step dial bar, two seven-segment digits, °C, SET (blinks
  after a turn), AUTO (the year turning by itself), frost and sun icons, and the world: a house with
  smoke, curtains, icicles (two lengths), drips and roof snow; a hill with a snow cap; a tree whose
  eight clusters go bud, blossom, leaves (and drop leaves when the dial goes down: autumn); apples;
  a pond with ice, a crack, a skater in four poses, ripples, two duck places, a jumping fish, a lily
  pad and frog, reeds and cattails, and dry cracks at 38+; a person with scarf, umbrella, shades, an
  ice cream that melts in five stages, sweat and a fan; three flower beds in five stages; a snowman
  that melts part by part; parasol and deckchair; a cactus that flowers; snow, rain, a storm, a sun
  with three sets of rays, geese, swallows, a bird that hops between three perches.
- Nine secrets: eight at exact values held for 0.7 s (0, 4, 10, 13, 21, 30, 37, 40) and a cold snap
  for 40 to 0 inside two seconds. Found ones are kept in the browser and listed.
- With no input the year turns (0 to 40 and back in 64 s); hands back to the year 6 s after input.
- Render: one ray-marched pass (revolved profile) plus a finishing pass; wall paint baked once.
  About 57 fps at 1920x1080 on the Intel UHD 615 at full scale.

## Round 1: leaves, light, phone
Weakest three (from stills at 0, 4, 24, 31 and 40 degrees, the angled view, and 390 px portrait;
checked dragging round the ring to 0, the wheel up to 4, both secrets found and listed):
1. **The tree's clusters read as flowers**: a ring of round lumps with a hole round a dot. Each
   cluster is now a foliage puff (a body with a scalloped edge of uneven lumps and curved cuts for
   leaves); apples hang under four of them in late summer instead of sitting in the middle.
2. **The light was flat**: the wall was evenly lit, which reads as a render. The window light now
   falls off across the wall from the upper left, warm where it is strong and cooler away from it.
   Far out to the side the wall no longer goes black (a falloff term went below zero).
3. **On a phone the device floated small in a tall wall**: it now fills the width (97 %).
Also: the glass shows a faint soft box sheen; fewer dust specks; the auto-scaler ignores one-off
stalls (it had dropped to half scale on this PC; it now holds full scale at about 57 fps).

## Round 2: phone size, viewing angle, the ground line
Stills at 0, 2, 14 (close view), 21 and 24 degrees, the angled view, 390 px portrait at 24 and 36.
1. **On a phone the scene was still too small to read** (the figures were 3-4 mm tall). The ring
   now fills the width and the wall plate runs off the edges, so the LCD is about 30 % bigger.
2. **Turning the camera barely changed the LCD**, which is the tell of a real twisted-nematic
   panel. The panel now has a best viewing side: looked at from above or across, the backplane
   goes browner and yellower and the black segments wash out toward blue, as on old clocks.
3. **The ground line was broken by a 34-pixel gap** where the snowman's hat had to cross it. The
   snowman now stands lower, the hat clears the ground and the gap is closed; the snowman's
   sunglasses (the snap secret) now sit inside his head instead of touching its edge.

## Round 3: secrets worth finding
Stills of each secret in the close view (with the LCD clock running, three frames apart), the
power-on, a turn to 40 with the keyboard, and 3 s of frame timing at 1920x1080 (57 fps, scale 0.99).
1. **Three secrets were one small still segment**: the balloon (a 50 px blob that flicked between
   two spots), the hedgehog (a bump) and the heart (20 px). Now the balloon is bigger and drifts up
   across the sky in three steps; the hedgehog sleeps as a ball of spines, uncurls and walks two
   steps; the heart beats big-small-big with a pulse round it, beside the person.
2. **Finding a secret gave no words**: only the counter flashed. A line now says "Found: …" above
   the counter for a few seconds (and is read out by screen readers).
3. **The first second showed nothing new**: now the LCD does the power-on test every LCD of the
   1980s did, all 259 segments at once for 0.8 s, which also shows the whole world it can draw
   before it settles to the season. Finding all nine runs the test again, longer.
Checked: sound on (detent clicks, piezo chirp, tunes) throws no errors.

## Round 4: the room lives through the year too
Stills at 1, 27 (before and during a lightning frame) and 38 degrees at 1280x720, and the angled view.
1. **Only the LCD knew the season**: the room around it was the same at 0 and 40. The window light
   now follows the dial: low, cool and dimmer in winter (the device's shadow falls long and blue),
   high and warm in summer (a short, warm shadow), greyer while the LCD's rain clouds are up.
2. **The storm happened only on the LCD**: now each lightning frame flashes the real room, so the
   wall, the steel and the glass all jump for a moment (but not during the power-on test).
3. **The light changed in steps** at each degree: it now eases over about half a second, so
   turning the ring quickly sweeps the light smoothly.
Measured: 1920x1080 at 56 fps while turning on the UHD 615; the auto-scaler had stepped down to
0.83 scale in the busy first seconds after load and climbs back once things settle.
Not done: segments that are never on together still share space in places (the pond, the tree's
blossom and leaves, the secrets' frames). A real panel could not do that; it shows in the power-on
test and faintly in the ghosts.

## Round 5 (5 Dec 2026, after Sam played it): more to do with it
Sam: "visually impressive but not that engaging to interact with". The ring was the only thing to touch, and the secrets list gave every answer away ("Something at 13 °C?").
1. **The little world answers a tap.** Tap the person and they wave (or twirl the umbrella), the house and the curtains go across and the chimney puffs, the pond and it ripples and a fish jumps (in winter the ice cracks and a fish shows under it), the tree and leaves come down, the sky and the sun winks while its rays turn (snow or rain comes harder when there is no sun). Each uses segments the LCD already had, on a beat twice as quick as the scene's, with the piezo chirp. A tap is found by sending a ray from the eye to the face and looking up the segment boxes in LCD units.
2. **Flick the ring.** Let go while turning fast and the ring spins on, slows by itself, clicks through every degree and knocks against the stops at 0 and 40. A flick from 40 is now the natural way to find the cold snap.
3. **The secrets are riddles now.** The list shows a clue for each one not yet found ("Unlucky for some.", "Water is heaviest at this temperature. Look under the ice.", "Body heat.") instead of the number.
Checked in headless Edge: four real clicks on the person, house, pond and tree at 18 °C each started its reaction (screenshots during and after); a flick from 11 °C left the ring coasting at 39 degrees a second, and it came to rest against the stop at 40.

## Round 6 (6 Dec 2026, from the dev diary's "where next"): more to touch, taps that matter
1. **More things answer a tap**, each only while it is on the panel: the snowman tips his hat, waves his twig arms and blinks; the skater runs along the ice and twirls; the bird on its perch takes off, flies over and comes back; geese flap hard and swallows dart; the ducks upend, tails up.
2. **Two secrets need a tap at the right temperature** (eleven now): tap the person while the ducks are out and they throw bread, the crumbs land as ripples, the duck paddles over and dips for it and a fish jumps; knock three times within three seconds on the thickest ice (0–2 °C) and it cracks, the ice marks go and a fish leaps out through the hole. Both duck places overlap on the panel, so the duck is never shown twice: it swims to the nearer place instead.
3. **Tilt the phone** and the view swings up to 14° each way, so the ring's reflections slide and the LCD's colour shifts as a real one does when tilted. The rest position follows how you hold it over about ten seconds. iPhones are asked on the first touch.
4. **Tap areas sized for a finger**: a tap within 22 px (8 px with a mouse) of a small thing finds it, before anything bigger round it.
Also: a tap is now timed from the input events themselves, so a slow frame between press and release cannot turn a quick tap into a press (one of my test runs lost a knock that way).

How it was checked:
- `tools/bench/thermostat-tap-map.js`, now over the whole screen, at 0, 7 and 20 °C, at 1280×800 and at 390×844 with touch. Before the finger reach, on the phone the ducks were about 23 px across, the bird 27 px, the skater 29 px; after, about 60, 57 and 70 px. The new areas only exist while their thing is on (no "ducks" at 0 °C, no "snowman" at 20).
- Real clicks in headless Edge on each new thing: the page logged the right reaction each time (ducks, bird, flock, snowman, skater). Sampling the snowman's segments every 50 ms after a tap showed the hat off and the arms waving, then back; the hat now stays off about 1 s (it was 0.6 s, too quick to see). A tap on the person with the ducks out found "Feeding the ducks"; three clicks on the ice at 0 °C found "A fish escapes through the ice". The same four taps by touch on a 390 px phone: ducks, bird, swallows, then the feeding secret, "Secrets 1 of 11".
- Each secret's steps as fixed stills (`diary/round6-tap-secrets.jpg`); pictures after the new taps (`diary/round6-new-taps.jpg`).
- Tilt through the browser's own orientation override (a new `orient:` step in `tools/cdp.py`): 22° to the right gave a view turn of 0.75 of the range, left and back gave −0.92 and −0.68, and after 12 s held there it had eased back to −0.21 (`diary/round6-tilt.jpg`). No page errors at any point.

## Round 7 (6 Dec 2026, after Sam played round 6): secrets you work out
Sam: "there isn't really any intuition or logic or intelligence required to work out the secrets. Now that the whole experience is more interactive shouldn't the secrets be a bit more than just set the thermostat to the right temp."
Eight of the eleven were "hold the ring on a number"; the riddle only told you which number. Now there are nine, and each is a small puzzle in the little world: something you can see that wants something, a tap (or two in a row) that gives it, and the right season. Most answer a near miss in a way that points at the answer.
- **The hedgehog** sleeps curled up under the tree from the first cold (it is on the panel from 0 to 14 °C, a hint in plain sight). Tap it in winter, or in autumn when it is getting colder, and it twitches and sleeps on. Tap it in spring (the ring last went up, 10 °C or more, blossom on the tree) and it uncurls and walks off. It sleeps again at the next frost.
- **The skater** only shows off for applause: tap the snowman (it waves its twig arms) and then the skater, and it draws a figure of eight while the snowman keeps clapping.
- **A rainbow** needs sun and rain at once: at 12–14 °C (sun and showers) or in the summer storm (26–28 °C), tap the sun. Elsewhere the sun just winks.
- **The cat** in the house hates getting wet: once it has really rained (two seconds or more) and stopped, tap the door and it walks out. While it is raining, the door only moves the curtains.
- **The frog prince**: tap the person, then the frog, and a heart beats beside the person while the frog is gone (a prince now). The frog on its own just hops.
- **The sun borrows the shades**: from 34 °C the sun screws its eyes up against the glare. Tap the person (in sunglasses), then the sun: the shades go up to the sun.
- Kept: feeding the ducks, three knocks on the thickest ice, and the cold snap (now with a riddle about the snowman).
- Dropped: the fish at 4 °C (the ice knock already shows it), the balloon at 30, the heart at 37 and the shades at 40. Found secrets are kept under a new name, so old finds do not count.
Also fixed: the cold snap was timed from arriving at 40, so resting there first spoiled it; it is now timed from leaving 40. The sun and the house door have their own small tap areas: a tap on the sun used to land on the swallows round it, and a tap on the house found the bird on the roof or the person in front.

How it was checked:
- Every puzzle by real clicks in headless Edge, near miss first: the hedgehog stayed asleep at 12 °C going down and at 0 °C, and woke at 11 °C going up. The skater alone did nothing special; snowman then skater gave the figure of eight. The sun at 13 °C gave the rainbow; at 16 °C (no rain) nothing. The door at 13 °C while raining gave no cat; at 16 °C after it gave the cat. The frog alone, nothing; person then frog, the heart. The sun at 40 °C alone, nothing; person then sun, the shades. Three knocks on the ice at 0 °C, the fish. End then Home after resting at 40, the snap; 40 → 35, wait, → 0, no snap.
- The first click run found two faults: a quick turn from 0 to 20 had counted as rain (the cat went out at 20 °C), and the sun tap at 13 °C hit the swallows the bird had just sent up. Mapping what a tap hits round the house showed the bird on the roof covering most of the house. All three are fixed above and re-tested.
- Finger taps on a 390 px phone: snowman then skater, and person then frog, both found (`diary/round7-phone-taps.jpg`). Stills of each puzzle's steps: `diary/round7-puzzles.jpg`.
