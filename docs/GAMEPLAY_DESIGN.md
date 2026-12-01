# FARSHORE — gameplay design

Eight encounters, each a distinct arcade genre, connected by a voyage from Troy to Ithaca. This document describes mechanics, controls, scoring and win/lose conditions as implemented. Where an encounter has been fully rebuilt this session, that is noted; the other seven retain their pre-existing, tested mechanics, described as they stand.

## Progressive difficulty (2026-11-30)

Every trial now grows harder as it is played, in three named stages, and Easy, Medium and Hard each climb at their own rate. One table per trial in `src/lib/encounters/progression.ts` holds, for each difficulty, the value of each tuning in stages 1, 2 and 3. The engines play by it, and the AI Lab's *Difficulty* tab draws the same table.

**The rules:**
- Stage 1 is where each difficulty always started.
- A round only ever gets harder (`tests/progression.test.mjs` checks every tuning).
- At every stage Medium is at least as hard as Easy, and Hard at least as hard as Medium.
- No stage breaks a fairness guarantee:
  - a thrown boulder keeps its full warning;
  - a raft strike is still only thrown with a verified safe hop and at least 1.5 s of warning;
  - every wind gate stays at least 90 px wider than the ship;
  - the strongest draught in Ithaca can still be aimed into.
- Practice stays in stage 1.
- The Rescue Race, the Lotus Hunt and the PPO training keep the garden the policy learned.

When a stage begins, the round says so: a banner names it with one line ("The gale rises. The gates narrow."), beside the lyre for the Sirens so no note is hidden, and fading to half strength after its first second elsewhere. The HUD shows the stage beside the difficulty.

| Trial | Stages advance with | What tightens |
|---|---|---|
| Lotus-Eaters | sailors brought home | guardians step faster (Hard 600 → 495 ms) and chase from further off; Easy's guardians, which only patrolled, begin to chase for the last two sailors |
| Cyclops' Cave | its three sections | Polyphemus' pause between attacks (Hard 2.3 → 1.75 s) and the spacing of hazard waves (35 → 28 m); his warnings are unchanged |
| Aeolus | time at sea | gates narrow (Hard 155 → 130 px), move faster, come closer together and swing wider; the wind strengthens, and Easy gains a light wind in the storm |
| Circe | thirds of the clock | your time to place a potion (Hard 4.6 → 3.6 s) and Circe's pace |
| Sirens' Passage | verses of the song | later verses add pickups, eighth-note runs and chords, and a miss costs more temptation; the tempo never changes mid-song |
| Scylla & Charybdis | its three phases (unchanged) | shorter warnings and rests, a stronger pull |
| Calypso | crossings (1-2, 3-4, the last) | faster currents (Hard 0.44 → 0.56 tiles/s), more frequent and slightly shorter-warned lightning |
| Ithaca | arrows (1-2, 3-4, the last) | a stronger possible draught, and Antinous' hand steadies (on Medium and Hard) |

**Checked by simulation** (2026-11-30):
- A scripted pilot with 120 ms and 200 ms reactions clears Aeolus on every difficulty and tactic.
- A careful raft-hopper clears Calypso on every difficulty and tactic; its log shows the currents quickening at crossings 3 and 5.
- The shipped PPO policy still rescues every crew in the ramped Lotus garden on all three difficulties over 24 gardens. The ramp shows on Easy and Medium as more catches and slower rescues (Easy 13 s and no catches before, 29 s and 0.46 catches after).
- The Antinous test still finds him sharper on Hard than on Easy.

## Shared structure

- **Difficulty**: Easy / Medium / Hard, chosen per attempt, selectable independently of campaign progress once an island is unlocked.
- **The rival**: every attempt is played against a rival that plays by the game's rules. At the briefing the game reads your last two attempts and picks one of the encounter's two tactics (`gamePlan`): the gentler after two losses in a row, the sharper otherwise. The tactic changes how the rival plays. During play the rival's moves come from its engine: pathfinding, forecasts and menus of fair options scored by the game. No language model decides anything in play. See `AI_ARCHITECTURE.md`.
- **The language model**: it writes the Oracle's question before a campaign round, the rival's opening taunt, the live commentary (spoken by Kokoro) and the closing recap. The Sirens' song has no commentary during play. Online, a model service must be reachable to start any encounter. In no-internet mode with no model on this computer, the trials are played without AI: the same rivals, but no Oracle's question and no commentary.
- **Medals**: gold (0 hits, 0 misses), silver (≤2 combined), bronze (any clear). `medalFor()` in `src/lib/arcade/arcade.ts`.
- **Progression**: clearing an island unlocks the next (`unlocked()` in `src/lib/arcade/arcade.ts`). Practice and AI-demonstration runs never touch campaign state. An "Assisted" accessibility passage is available after a failed attempt, explicitly confirmed, and earns no medal.
- **Saves**: per-device by default; versioned and validated (`readArcade`, `validSummary`) so a corrupted or tampered save is rejected rather than silently accepted.

---

## 1 · Lotus-Eaters — maze rescue

**Genre**: Pac-Man-style top-down maze. **File**: `src/lib/encounters/odyssey-games.ts` (`LotusState`), rendered by `src/components/play/adventure-game.tsx`.

**Objective**: find a sailor, carry them back to the ship at the maze's entrance, repeat (1 for practice, 3 for a full attempt). Laurel relics are optional bonus pickups (+125 each). A moly pickup grants 14 seconds of guardian immunity.

**Controls**: WASD / arrows, one tile per press (170ms move cooldown).

**AI**: guardians patrol waypoints and, from Medium up, pursue with A* once they detect you. The briefing tactic shapes the second guardian from Medium up. Under *pincer* it circles round to cut you off from the far side; under *undertow* it takes the junction ahead, or the path home while you carry a sailor. It may hold one spot for at most four steps before it patrols again.

**Win/lose**: win by delivering the required number of sailors before the duration elapses; a caught player (guardian collision without moly active) drops any carried sailor and returns to the ship, costing a life — three hits ends the attempt.

---

## 2 · Cyclops' Cave — three-lane perspective runner

**Genre**: Subway-Surfers-style endless runner with a finite, winnable ending. **File**: `src/lib/encounters/cave-runner.ts`. **This is the fully rebuilt flagship encounter** — see `AI_ARCHITECTURE.md` and `UI_DESIGN.md` for the explainable-AI and rendering detail.

**Objective**: outrun Polyphemus through a collapsing cave to daylight. The cave has three sections (narrow passage → collapsing hall → daylight), each with its own hazard mix and pacing.

**Controls**:

| Input | Action |
|---|---|
| A / Left, D / Right | Change lane |
| W / Up / Space | Jump (700ms arc, with coyote time and a short input buffer) |
| S / Down | Slide (600ms, lowers the hitbox) |
| Escape | Pause |

**Hazards**, each with a stated, on-screen avoidance method (`AVOIDANCE` in `cave-runner.ts`): pillars and boulders must be dodged by changing lane; crates, low rocks, fire vents, falling debris and cracked floor are jumped; overhead beams are slid under.

**Collectibles**: sheep (restore one life, +150 score, widen the chase gap, animated with a real trot cycle), coins (+60, safe-lane bonus route).

**Procedural generation**: waves are built from a weighted pattern table, then validated by `patternIsFair()` — any pattern that would close every lane without an answerable escape is rejected and retried (up to 8 attempts) or trimmed down to something survivable before it ever reaches the world. See `AI_ARCHITECTURE.md` §4 for the matching guarantee on the opponent's own attacks.

**AI**: Polyphemus aims each throw by the game's rules: on Easy he tracks the lane you are in; on Medium and Hard he forecasts where you will be when the boulder lands (a Markov model of your lane changes) and weighs the lanes you escape worst. Every throw is telegraphed and always leaves an escape lane. The section doctrines (*Lane rotation*, *Hunt your lane*, *Cut off your next move*, *Press your weak spot*) belong to the switched-off design in which the model picked one per section; see `AI_ARCHITECTURE.md`.

**Win/lose**: survive to the end of the duration (daylight) to win. Three hits, or the chase gap reaching zero, ends the attempt. A committed boulder throw is always telegraphed (1.25–2.05s depending on difficulty) and the target lane is locked for that whole window.

**Scoring**: dodges, precise jump/slide timing (+200, vs +100 for a lane-change dodge), sheep (+150), coins (+60), and a clear-run bonus on victory.

---

## 3 · Island of Aeolus — wind sailing

**Genre**: Flappy-Bird-style vertical navigation. **File**: `src/lib/encounters/odyssey-games.ts` (`WindState`).

**Objective**: keep the ship inside a series of gate openings until reaching open water.

**Controls**: Space / Up / W to lift; gravity pulls the ship down otherwise.

**AI**: fixed wind (Easy), a time-varying wind field (Medium) and adaptive counter-gusts (Hard). The briefing tactic chooses the pressure: *pincer* swings the gate openings higher and lower, while *undertow* brings counter-gusts that answer your lift rhythm from Medium up.

**Win/lose**: colliding with a gate's edge costs a life; three hits ends the attempt. Collecting a blessing while passing a gate untouched earns a perfect-passage bonus.

---

## 4 · Circe's Palace — falling-potion duel

**Genre**: competitive match-3 (a two-board falling-block duel, not literal Bomberman — see note below). **File**: `src/lib/encounters/mythic.ts` (`PotionState`).

**Note on genre**: the original design brief called for a Bomberman-style arena. This codebase's established, tested implementation is a competitive falling-potion duel against Circe, matching three potions to clear lines, with moly purifying swine and sending curse blocks to her board. This session preserved that existing, working design rather than replacing it with an unbuilt genre, per the standing instruction to keep an established design unless clearly inadequate — the duel is a complete, winnable game with real stakes (a full board ends the attempt) and a genuine opponent.

**Controls**: A/D or arrows to choose a column, W to rotate, Space to drop.

**AI**: Circe places each potion by searching her moves: she scores every column and rotation by lines cleared, curses earned and the height of her stacks, and looks one piece further ahead. The briefing tactic decides her curses: *chain* sends them at once; *hoard* banks them until she holds four or your board is crowded.

**Win/lose**: outscore Circe before the clock runs out, or empty her board; losing means your own board fills to the top.

---

## 5 · Sirens' Passage — four-lane rhythm

**Genre**: a four-lane rhythm game on the golden lyre. **Files**: `src/lib/encounters/sirens-rhythm.ts` (the chart, the song clock, judgement), `src/components/play/scenes/sirens-scene.tsx` (the lyre, the Siren, the ship).

**Objective**: strike every note as it reaches the golden line and finish the song before the Temptation gauge reaches 100%.

**Controls**: A / S / D / F (red, blue, green, gold), or a tap on the lane. `[` and `]` shift the timing offset by 10 ms; after the practice notes the game shifts it for you if your strikes were consistently early or late. The offset is kept in `localStorage`.

**Flow**: four slow practice notes, one per string, under the line "Press the matching key when a note reaches the golden line.", then the song: 5 verses on Easy, 6 on Medium, 7 on Hard, 16 beats each. The first verse is half density on every difficulty.

| | Easy | Medium | Hard |
|---|---|---|---|
| Beat | 600 ms | 500 ms | 420 ms |
| Note visible for | 2.3 s | 1.9 s | 1.55 s |
| Perfect / Good window | ±75 / ±150 ms | ±60 / ±120 ms | ±48 / ±100 ms |
| Density | every other beat | every beat, off-beat pickups | every beat, pickups, eighth-note runs, two-string chords |
| Temptation per miss | 8 | 10 | 12 |

**Scoring**: Perfect +150, Good +75, times the combo multiplier (×1, rising by one every ten unbroken hits, up to ×4). A miss breaks the combo and raises temptation; a press on an empty lane raises it a little but keeps the combo; every hit lowers it slightly.

**AI**: the composition controller (`src/lib/ai/sirens.ts`) writes the song one verse ahead. As each verse begins, the one before it is learned from (which lanes were struck and which slipped) and the controller scores the patterns it could sing in the next: staircase, mirror, pedal, syncopated, the weave of your weakest lane, and more. When the next verse must be placed, a couple of beats before its first note appears, the controller plays its top-scored fair pattern. Play never waits. The pattern is laid out on the chart by difficulty (density, pickups, runs, chords); no pattern puts more than half its notes on your weakest lane. The plan leans the choice: *swell* toward the weave, *echo* toward syncopated patterns.

**Audio**: the passage brings its own music on the audio clock: a frame drum on each bar, a tick on the other beats, a sung chord under each verse, and the Sirens singing each note softly as it reaches the line. Each strike sounds the lyre at its lane's pitch (C, E flat, G, B flat over C minor); a perfect strike adds a chime, a miss a dull string. The backing is scheduled 120 ms ahead on the AudioContext clock from the engine's song clock, so beats land on time however the frames fall. The trial's score music steps aside while the song plays.

**Win/lose**: reaching the end of the song wins; the Temptation gauge reaching 100% loses.

---

## 6 · Scylla & Charybdis — naval boss

**Genre**: a 2.5D naval survival boss fight from a fixed three-quarter camera. **Files**: `src/lib/encounters/strait-physics.ts` (the ship's physics), `src/lib/encounters/scylla-boss.ts` (strikes, judgement, phases), `src/lib/ai/scylla.ts` (the phase planner), `src/components/play/scenes/strait-scene.tsx` (the scene), `src/lib/render/strait-world.ts` (the stage and sea plane), `strait-sea.ts` (the WebGL water and crag) and `strait-art.ts` (necks, wreckage, crests).

**Objective**: row clear of Charybdis (100% escape) before the hull breaks or she takes the ship.

**Controls**: W/S or Up/Down step the shield between the high, middle and low lanes (or tap a lane). Hold Space (or the Row button) to row; the shield is lowered while you row, and releasing Space raises it again. The player has to choose between rowing and blocking.

**Strikes**: Scylla's six heads strike two to a lane, by height. Before a strike, the head draws back and coils its neck, its rim, spine, eye and jaws light violet, and its lane burns violet from the crag to the bow. At the ship a gold ring closes on the moment of impact, labelled with the lane, and turns to "Now!" inside the perfect window. The head then lunges and a bolt flies down the lane; afterwards it sinks back, panting, while it recovers (the safe time to row). A strike that meets the raised shield in its lane is blocked (+100, the ship kicked on +0.9 m/s). A shield raised in the lane within the last 320/260/200 ms (Easy/Medium/Hard) is a perfect parry: +250, a +2.2 m/s surge, the shield recoils in a ring of gold, the bolt flies back to the head and Scylla rests 350 ms longer. Anything else strikes the hull (−1 of 5), knocking the ship 3 m/s back toward the eye.

**Escape is the ship's position** (`strait-physics.ts`): metres from Charybdis' eye over the 200 m strait, and nothing else; the bar and the drawn ship both read it. The water runs toward her eye at 1.6 m/s far out plus 6.5 m/s × e^(−d/36 m) near her, scaled by her strength (phase and difficulty), so an idle ship drifts in, faster the closer it gets. Water drag (0.45/s + 0.025/m × speed) acts on the ship's speed through the water, so momentum carries on for a second or two after the oars stop. Each stroke takes 0.9 s: the blades push only during the drive (the first 45%, a sine swell peaking at 10.5 m/s²) and swing forward through the air for the rest; releasing Row lifts them out at once, but the stroke must still recover before the next catch, so tapping cannot outpace a steady stroke. Physics runs in 1/120 s substeps. The oars, splashes, wake and the oar sound all follow the engine's stroke.

**Tutorial**: two practice strikes that cannot damage the hull. The first comes high while the shield waits in the middle ("Move the shield to block"). The second comes low with time to row first ("Row between strikes").

**Phases**, by escape: the ship starts at 30%; phase 1 to 50% (single strikes, long warnings), phase 2 to 75% (faster, alternating heads), phase 3 to the end (combinations and Charybdis at her strongest). Warnings shorten and her pull strengthens with each phase. During the practice strikes she pulls at 65% and the ship stays between 16 and 72 m. Strikes in a combination land at least 700/560/460 ms apart, each in a new lane, and each is warned before the previous one lands. Scripted players with reaction times of 350 to 750 ms clear every difficulty and tactic without a hull strike, in about 45 s (skilled), 55 s (average) and 75 s (cautious) on Medium. Rowing without guarding breaks the hull; guarding without rowing loses to Charybdis in about 20 s.

**AI**: the phase planner chooses how each phase attacks, once, at its start (during a 2.4 s lull while Scylla gathers). It never decides per strike. It scores the available plans from the player's record:
- strikes landed and blocked per lane;
- where the shield rests;
- how fast the shield reaches a warned lane;
- how much of each warning the player spends rowing.

The plans are an even floor, a ladder, leaning on the weakest lane, striking around the resting guard, alternating twin heads, combinations, and surges of Charybdis during warnings. Plans without evidence are withheld, and no plan puts more than half its strikes on one lane. The briefing plan leans the scores: *patrol* toward ladders and the guard, *pincer* toward twins and combinations, *undertow* toward surges. The planner's top-scored plan plays, and the record says so.

**Win/lose**: 100% escape wins; five hull strikes, or the ship reaching Charybdis' eye, loses.

**Scene**: Charybdis lies on the same sea plane as the ship, at the left of the strait on the ship's own row; the water is one WebGL pass (perspective sea, swell, flow-mapped chop carried by her current, sky reflection, glints, crest and current-streak foam, her turquoise funnel with rotating spiral foam and a black throat, surf at the crag, the ship's contact foam, bow wave and wake, oar-splash rings, rain rings) that also paints Scylla's crag as lit, cracked, mossed rock. Foam flecks and wreckage are carried by the same current field and the wreckage is pulled under at her eye. The ship rides the swell on a spring (heave and pitch from the waves under bow and stern, the bow lifting on each drive), with the water lapping its foot, a sail that fills with the apparent wind and a streaming pennant; near the eye its stern dips into the funnel. Browser checks: `strait-tests.mjs` in the session scratchpad (eight behaviours, real keys, real GPU).

---

## 7 · Calypso's Raft Escape — raft hopping

**Genre**: Frogger-style platform hopping across drifting timbers, under lightning. **File**: `src/lib/encounters/odyssey-games.ts` (`RaftState`).

**Objective**: cross seven currents (five for a full attempt) to reach the far shore.

**Controls**: WASD or arrows (forward/back/strafe), Space to hop forward.

**AI**: telegraphed lightning that is only thrown when a safe alternate hop is verified. The briefing tactic chooses the storm: *pincer* (storm watch) strikes more often at the timber you stand on; *undertow* (landing prediction) strikes where the current will carry you, from Medium up.

**Win/lose**: falling into the sea (missing a timber) costs a life and returns the player to shore; a lightning strike on the player's timber costs a life. Three driftwood pieces, gathered one per crossing, repair one life at a safe shore.

---

## 8 · Palace of Ithaca — archery contest then palace battle

**Genre**: first-person archery in a 3D great hall (Phase 1), described in the brief as leading into a tactical palace battle (Phase 2, not yet built). **Files**: rules in `src/lib/encounters/mythic.ts` (`BowState`, `BOW`); the hall in `src/lib/render/hall-world.ts` (three.js), its overlay and flat fallback in `hall-overlay.ts`, the shared camera and geometry in `hall-view.ts`, and the view in `src/components/play/hall-game.tsx`.

**Objective**: shoot through the line of twelve axe heads. Every axe the arrow passes scores a point; the arrow stops at the first axe it strikes. After five arrows each, beat Antinous' total. Ties go to him.

**Controls**: aim with the mouse (the sight sits exactly under the pointer), the arrow keys / WASD (Shift for fine adjustment), or a finger drag. Hold the mouse button, Space, or the touch DRAW button to pull the bow over 0.9 s; let go to shoot. Letting go below 30% draw, or pausing, lets the string down without spending an arrow. A weaker draw drops and drifts by the square of the shortfall, so a full draw flies flattest, but a full draw held more than 2.5 s starts to tremble and the arrow follows the trembling sight. The draught gauge shows which way the wind carries an arrow; aim into it. Easy shows the whole predicted flight, medium its first six axes, hard none; every tier shows the previous arrow's path.

**Presentation**: each turn opens on the gallery view of the numbered line and settles behind the bow, with the eye on the line itself: the twelve openings nest into one tunnel, so aiming into the holes the player sees is aiming the arrow down the line. (An earlier camera sat above the line; the nearest hole then showed well below the true aim, and aiming into it sent arrows into the first axe.) The player's arrow is chased down the hall, each axe ringing as it is threaded; Antinous' arrow is watched from the gallery. A track of twelve pips, the scoreboard and the result banner only reveal an arrow's score once it lands, and a miss names the axe struck, the side it missed on, and the correction.

**AI**: before each of Antinous' arrows the game measures his options with the hall's own physics, 40 simulated loosings each:

- reading the full draught
- a steady hand with half the allowance
- a showy half-draw, only when he leads by three
- on Medium and Hard, lodging an arrow in an axe that would actually cut your last line, never on the last arrow

He plays the option with the best measured score. A chosen block is announced before it lodges, and it is later judged by what it really cost your next arrow. His aim always carries a seeded execution error, so the choice sets what he tries, never how well it flies.

**Ask Athena** (switched off since 2026-11-14): a panel where the player could ask the model up to three questions about the shot. The code and its tests remain; the round no longer shows it.

Phase 2 (the palace battle against the suitors) is not implemented. Phase 1 is a complete, winnable encounter on its own.

**Win/lose**: higher total axes after five arrows each wins; Antinous wins ties. Each arrow short of twelve counts against the medal.

---

## The Rescue Race — you against the trained AI

An exhibition mode on the Lotus-Eaters briefing ("Race the trained AI"). You and a reinforcement-learning Odysseus rescue the crew from two copies of the same garden, side by side. **Files**: rules in `src/lib/encounters/lotus-race.ts`, the view in `src/components/play/lotus-race.tsx`, the model in `src/lib/ai/lotus-onnx.ts`.

**The rival**: a PPO policy trained with Stable-Baselines3 on the game's own rules, exported to ONNX and run in your browser with ONNX Runtime Web. At every movement opportunity it reads its board as 193 numbers (open directions, path distances to the goal, the ship, the sailors, the guardians and moly, the safe route) and picks one of five moves: up, down, left, right or wait. No language model is involved. On 120 held-out gardens it brought all three sailors home in 94.4% of runs, against 93.6% for a guardian-aware A* and 66.7% for plain A* (`docs/ai-eval/lotus-race.md`). Training, the observation table and the garden splits are in `training/README.md`.

**The race**: each board has its own guardians, and both run on one shared clock in 10 ms ticks; the clock waits for the rival's choice, so neither board runs ahead. The first to bring three sailors aboard wins. When time runs out, more sailors aboard wins, and an equal count goes to whoever reached it first. Pick the classic garden, the showcase garden with a patrolled crossing, or a new random garden. Races never change your voyage. If the model cannot load, the race shows an error and a retry, never a scripted rival.

---

## The Lotus Hunt — you play the guardians

An exhibition mode on the Lotus-Eaters briefing ("Hunt the trained AI"), beside the Rescue Race. The trained PPO Odysseus (the race's rival, run in the browser with ONNX Runtime Web) rescues the crew on one garden; you drive the guardians.

**Controls**: arrows or WASD step the hunter you possess; Tab or Q swaps; 1, 2, 3 select; Space summons or dismisses the third hunter; Escape pauses. Your hunter cannot enter the ship's lantern light (the ship tile and its four neighbours). The hunters you are not driving keep the game's own patrol and pursuit.

**The race**: he must bring the whole crew aboard, six sailors, three waiting at a time; each one he lands is replaced by another wandering out at least six steps from the ship. You must catch him three times. A catch makes him drop the sailor he escorts and return to the ship. When the clock (120 s) runs out, the larger share of its goal wins (sailors out of six against catches out of three); equal shares draw, so a camping villain gains nothing. The policy only ever sees three waiting sailors and a count aboard that rises for the last three, as in training.

**His two powers** (game rules applied at his decision time; the policy is unchanged):
- *Hermes' sandals* are always his: when a hunter comes within two steps by path, he sprints for 1.2 s, stepping every 90 ms instead of 170 ms, then they recharge (14 / 11 / 8 s by difficulty). Not while moly or a fresh catch already protects him.
- *The leap* is the price of your third hunter: Space calls it up; it rises three seconds later at the patrol point farthest from Odysseus (waiting if he stands on or beside the tile). While it is in the garden, and until it has fully faded after a dismissal, he can leap one hedge when cornered (no safe route and a hunter within two tiles), then not again for 12 / 10 / 7 s. He only half-sees a third guardian, since the model was trained on two.

His close calls are broken with a little randomness so no single trap works every time.

**Difficulty** (yours): your hunter steps every 140 / 150 / 160 ms on Easy / Medium / Hard, a little faster than his 170 ms (190 ms on Easy), so you can run him down unless he sprints or leaps. The scripted hunters use the board's Hard / Medium / Easy rules (600 ms with interception, 780 ms A* pursuit, 1050 ms patrol only).

**Balance**: `node --experimental-strip-types scripts/hunt-balance.mjs` plays the shipped policy against scripted hunters on six gardens. On 2026-11-17, a bot that drives roughly like a person (200 ms reactions, occasional swaps, knows every path) won about three hunts in four on Easy and Medium and one in four to one in two on Hard; hunts lasted 25-60 s. Nobody at the keys always loses. Expect a real player to do somewhat worse than the bot. Design: `docs/superpowers/specs/2026-11-17-lotus-hunt-design.md`; rules in `src/lib/encounters/lotus-hunt.ts`, tests in `tests/lotus-hunt.test.mjs`.

---

## Honest status summary

All eight encounters are playable, with real win and lose conditions and real scoring. Every rival plays by the game's rules, with a briefing tactic chosen from your last two attempts. The language model writes the Oracle's question, the taunt, the live commentary and the closing recap, and never decides play. The one model that plays is the trained PPO Odysseus, in the Lotus Rescue Race and the Lotus Hunt. See `AI_ARCHITECTURE.md`.
