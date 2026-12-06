# Wind-up derby – rounds

## v1 (5 Dec 2026, Opus 5.5)
Four tin toys (Scarab the beetle car, Hopper the bird, Comet the rocket, Dabbler the duck on a trike) race three laps round a kitchen table: a ramp of books, spilled sugar, a colander tunnel on two tins, a slalom of salt pots, a card ramp over the butter dish. Hold Space or press and hold to wind (ratchet clicks; over-wind slips); torque falls as the spring runs down. Three bots with their own habits, a hand that rights toys that are stuck or upside down, attract mode, countdown bell, slow motion and a photo finish.

Light is baked on the GPU at load (about 1.7 s on this PC): a table atlas of room light and soft sun visibility, per-vertex bakes for props and toy shadows, and a cube map of the baked table for toy reflections.

Checked: a full race (seed 3, headless) finishes all four toys between 52 and 63 s. The start view had been too dark: the window was widened and the sun moved so the start tape sits in the sun patch.

Not yet checked: a real phone, sound by ear, the duck's legs in motion.

## Round 1 (5 Dec 2026)
Three weakest things, from screenshots of the chase, colander, books and sugar views:
1. The attract mode cut to set-piece cameras on a timer, so the colander and sugar shots were often empty table. Now it cuts to a set piece only when a toy will reach it in the next second or so, and the shot pans a little towards the nearest toy.
2. The chase camera sat so close behind the toy that the bird filled the frame and hid the course. It now sits further back and higher, and looks ahead of the toy.
3. The sugar shot faced the window and the varnished table glared white. The table's coat is thinner and rougher, and the sugar camera now looks away from the window, so the grains catch the sun from behind the lens.
Also: a darker scrim behind the title so the hint reads over the bright wall.

## Round 2 (5 Dec 2026)
Checked at phone size (375×812) and at link-preview size (1200×630).
1. On a tall phone screen the set-piece cameras saw only the nearest prop (the book spines filled the screen and the toys were out of frame). In portrait the set-piece cameras now step back half as far again along their line of sight, and the chase camera sits further back.
2. No link-preview picture: `share/og.jpg` is now a low shot of the four toys from the side away from the window, and `share/books.jpg` is the climb up the books.
3. No home page card: added, with a link to the four toys lined up.
Checked on the phone: the gauge, countdown and status line fit and read; winding by press and hold works.

## Round 3 (5 Dec 2026)
Played to the line (with `__pump(seconds)`, which runs the real game loop at 60 steps a second however slow the page is).
1. The photo was grabbed on the frame the flash went off, so it came out bleached, and from wherever the camera happened to be. Now the photo is taken first, from a low camera beside the tape aimed at the winner, and the flash follows. The sepia is a firmer, warmer print.
2. The result card came up the moment the winner crossed, with you "still going". Now the race goes on after the winner's photo ("Dabbler wins! Finish the race"); you get your own place when you cross, and the card shows every time (or after 25 s). Slow motion at the line is only for the winner and for you.
3. A white screen after the finish: frame times can arrive out of order, so the frame step went negative and the flash grew instead of fading. The frame step can no longer go below zero (this also protects the physics).

## Round 4 (5 Dec 2026)
Followed the duck round a lap and ran eight bots-only races (`__sim(seed, 150)`).
1. The chase camera could sit behind the card ramp or a salt pot, so the toy vanished behind it. The camera now checks the line from lens to toy against the course surfaces and the pots and tins, and rises over anything in the way.
2. The bird never won: over four seeds it was last every time (66–76 s against 49–67 s). Its hop is a little longer; it now wins some races and the field finishes within about 15 s.
3. The duck can tip at the card ramp. Left as it is: the toys are meant to tip, and the hand rights it within a second or two.

## Round 5 (5 Dec 2026, after Sam's screen recording)
Sam: "the racers get stuck on the course a lot and the track is very simple". His recording shows the beetle sitting on top of the books, again and again. A bench of six bots-only races (`handAt` events log where and why the hand was needed) found 70 rescues, and each toy spent 75–105 s stalled over the six races.
1. The book ramps rested on top of the stack, so the way down began with a 12 mm lip that any toy with a low nose could not climb. The ramps now lean on the ends of the stack with their top edges flush with the top book, and are wider.
2. Toys in the outer lane ran off the edge of the card into the butter dish and stopped against the dish's rim. The card is wider and longer (its end now hangs over the rim, resting on the matchbox), and the toys go single file on the card, through the dish and over the see-saw.
3. A stuck toy waited 2.2 s for the hand. Now a fingertip flicks it free after 0.7 s; the hand comes only if that fails (1.8 s).
Track: the course is now marked out with blue painter's tape down both edges, and there is a new set piece on the run-in to the line: a bread board on a rolling pin. The pin sits off the middle, so the board rests with its near end on the table; a toy past the pin tips it with a clack, and it rocks back when the toys leave. The start line moved 18 cm on to make room.
Speeds evened out: the rocket was fastest by far once the books stopped holding everyone up. Its top speed is lower, the duck's a little higher, and the bird hops shorter and quicker and turns harder (longer hops made it overshoot the bends and fall off the table).
After: six races, 2 rescues in all, stalled time 0.3–4 s per toy; the three wheeled toys finish within about 4 s of each other (33–40 s), the bird 37–55 s.

## Round 6 (6 Dec 2026, from the dev diary's "where next")
Sam asked for the next steps from the diary to be made. Three things, so that what you choose and how you wind matter more:
1. **A reason to pick each toy.** The picker now says what each toy is good and bad at, and the physics backs it: Scarab's wide wheels plough through the sugar (a third of the rolling drag there), Comet is fastest flat out but has a short spring (5.2 s), Dabbler has the biggest spring (10 s) but is not quick, Hopper hops up the books faster than anyone. The sugar spill is bigger and heavier going, so the difference shows.
2. **A perfect wind.** A gold band on the spring gauge (90–100% wound). Let go inside it and that spring runs 14% stronger, with a toast, a glow on the gauge and two bright notes. Wind past it and you are in the red, where the spring can slip. The bots land in it sometimes too.
3. **A time trial against your ghost.** "Time trial" (or T) runs your toy alone for three laps. Your best run with each toy is kept in the browser and races beside you as a pale, see-through toy; the status line says how far ahead of or behind it you are ("behind your ghost by 1.3 s"), and the card says if you beat it. The picker shows your best time for that toy.
Also: the result card stays up for 30 s from when it appears (it could vanish at once if you had not pressed anything for 30 s).

How it was checked:
- `tools/bench/derby-toys.js`, eight bots-only races. Before: Comet won 5 of 8. After: every toy won at least once (Scarab 4, Comet 2, Hopper 1, Dabbler 1) and the means are 34.7–37.1 s. Time on the sugar per lap: Scarab 0.46 s, Hopper 0.77, Dabbler 0.88, Comet 1.16 (its spring often runs down there). Up the books: Hopper 1.26 s, Comet 1.49, Scarab 1.74, Dabbler 1.84. The picker's words were changed to match these numbers (the bird's first line said it hops over the sugar; the numbers said it does not).
- `tools/bench/derby-stalls.js` after the changes: 4 rescues over six races, stalled time 1.9–3.6 s per toy (round 5 was 2 rescues, 0.3–4 s).
- `tools/bench/derby-trial.js` plays through the real game loop as a player would. A time trial finished in 30.57 s, saw a perfect wind and saved a ghost (914 frames, 30.5 s). The same driving again read "level with your ghost". Winding only to 75% read "behind your ghost by 3.0 s" by lap 2. The ghost's position was read back with `__ghost()` and pictured from a set-piece camera (it shows as a pale dotted toy). A full four-toy race played to the card: the scripted player who always lets go in the gold won in 31.7 s.
- Phone (390×844 with touch): the picker and the two buttons fit; the picker's words were hard to read over the bright table, so it has a dark backdrop.

## Still open
- The perfect-wind notes and the ghost have not been heard or seen by a person yet.
- Sound has not been heard on this PC (all of it is event-tied and quiet between events, as Sam likes).
- Not tried on a real phone or a stronger graphics chip. Frame time on this PC: about 21–30 ms at 0.45–0.85 scale; the scale follows the frame time.
- The duck's legs follow the pedals by IK; they look right in stills, not yet checked closely in motion.
