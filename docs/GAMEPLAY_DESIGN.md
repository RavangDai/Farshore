# FARSHORE — gameplay design

Eight encounters, each a distinct arcade genre, connected by a voyage from Troy to Ithaca. This document describes mechanics, controls, scoring and win/lose conditions as implemented. Where an encounter has been fully rebuilt this session, that is noted; the other seven retain their pre-existing, tested mechanics, described as they stand.

## How to play: the narrated film (2026-12-01)

Every round of a trial opens on a short narrated film, and any key that skips it is one press away. The bard talks the player through a live demonstration of the trial in four or five lines, about 25 seconds in all. The film replaced a glass card of written instructions, because a player should see and hear the game before reading anything. Since 2026-12-02 it plays before every round, not only the first, and it is shot as a film from its first frame to its last.

- **Opening titles:** the film opens on black, with the letterbox closed. A line of gold light draws out from the middle along the seam where the bars meet, "How to play" appears above it and the trial's name rises below it letter by letter, while gold dust drifts up out of the gap. After 2.3 s the bars part. Light spills out of the seam, and the demonstration comes into focus out of a bright blur. The bard's first line begins 0.4 s later.
- **A camera shot for each line** (`shotFor` in `src/lib/arcade/tutorial.ts`): the round moves its camera on the demonstration over 3.6 s per line. It starts in close under the title and eases out as the bars part. It moves in and lifts the field above the subtitle bar for a line that teaches a control, and sits a little wider for a line that sets the scene or warns. Each line is shot from the other side to the one before. The last line is back on the trial's own frame, so the hand-over is not a jump. No shot moves further than its zoom leaves to spare, so the frame's edge never shows, and the zoom stays small enough that text a scene draws near its edge stays in frame.
- **Film texture:** animated grain over the whole frame, a vignette that tightens while a move is shown, gold hairlines along the bars' inner edges, and a run of light along the subtitle bar at each new line. The subtitle's words rise into place out of a blur, one after another.
- **"Your turn":** after the last line, the words "Your turn" are stamped into the middle of the frame across a streak of light. They hold for 1.5 s, then the bars leave by the frame's edges and the trial's own title film and countdown begin.

- **The demonstration** is the real engine at the chosen difficulty, played by a steady demonstration player (`src/lib/arcade/demo-bots.ts`). It restarts when it ends or after 26 s, and the cave's starts 3 s in, so a hazard comes soon. It is heard (jumps, potions, lyre notes) but never recorded, scored or commented on, and its ending is not a victory or a defeat.
- **The lines** (`src/lib/arcade/tutorial.ts`): one sets the scene, one per control says which key does what, and the last ends "Your turn." They are pre-rendered in the bard's own Kokoro voice (`scripts/audio/render-tutorial.mjs`, then `scripts/audio/master_tutorial.py`, which uses the same compressor and −18 LUFS target as the pack's voice lines). The files are in `public/audio/farshore/tutorial`: 36 lines, 2.1 MB as OGG and MP3. Letter keys are respelled for the voice ("Eigh" for A, which the British voice otherwise reads as "I"). Every line was transcribed back with Whisper to check what the voice really says.
- **Keys on screen:** a line that teaches a control shows its keys as keycaps in the lower bar, with a short word under them ("Jump", "Change lane"). The key goes down in gold the moment the demonstration presses it, and it is the exact key (A for a lane to the left, D to the right). The Sirens' four keys carry their strings' colours. A key the player presses goes down too, in sea-glass, so trying the controls during the film gets an answer.
- **Showing, not just saying:** as each line begins, the film tells the demonstration which control it describes (`demoWant`). The player waits 1.8 s for a natural chance to use it. Then it makes the move anyway where that is safe: a slide with nothing to trip over, a step along a broad stretch of timber. A line waits until the move has been shown (at most 6 s more). The first time it is shown, the game drops to a third of its speed for 0.65 s while the camera pushes in, so the move itself can be seen. Over the whole film the camera drifts slowly closer.
- **A demonstration that does not stumble:** a first-time player should not watch the hero get hit.
  - **In the cave**, the player crosses the middle lane to reach a clear far lane while there is time to pass through. It crosses a lane where Polyphemus is only winding up, but never one where his boulder is already flying. It never changes into a lane whose next hazard is too close to jump or slide.
  - **In the Lotus garden**, it plans against the clock: a tile is safe if it gets there with a tile to spare before any guardian could. With no safe way home, it runs for the moly, and failing that waits at a junction rather than in a corridor the pincer can close.
  - **Measured** over 10 seeds and 23 s on each difficulty: the cave went from 1, 4 and 11 hits (Easy, Normal, Hard) to none. The garden went from a catch on every Easy and Normal seed to none, and still brings all three sailors home within 26 s. Aeolus, Calypso and Scylla take no hits.
- **Sound:** the line plays as a chapter narration, so the score steps back under the bard. While the film runs, the director holds the rival's opening line until the round itself begins, and the demonstration earns no character lines.
- **Without a voice** (voice or narration off, or the audio locked), the subtitles carry the film at a reading pace. With the voice on, the subtitle follows the player's Subtitles setting.
- **Leaving it:** *Skip* (on screen from the first frame), Enter or Escape stops the bard and closes the bars to black in 0.4 s. Then the usual title film and countdown begin. The real round is untouched until then.
- **Every round:** a trial launched from the map, a replay from the results, and *Restart* from the pause menu each open with the film. The pause menu's *How to play* plays it over a fresh demonstration, and *Back to the trial* resumes the round where it was.
- **Skipped** for the menu's demonstration, AI Lab runs and the original cave tactics.
- **The Rescue Race and the Lotus Hunt** (since 2026-12-02) open the same way before every race or hunt, with a replay, a new garden and the pause menu's *How to play* included. The film plays once the trained policy has loaded, in the garden about to be played, over a live demonstration against the real trained policy, asked move by move as in play. The lines are `EXHIBITION_TUTORIAL` in `tutorial.ts`, with the controls in `EXHIBITION_CONTROLS` (`how-to.ts`). Each film has five lines, rendered and mastered like the trials' lines and checked with Whisper. The film's side of each round is in `components/play/exhibition-film.tsx`.
  - **The race:** the garden demonstration walks your board against the trained rival on the other board. It rests and starts again once two sailors are home. Its lookahead is now 4.5 s for the trials' garden too: with 3 s, one generated garden let it walk into a dead end ahead of two guardians.
  - **The hunt:** a steady hunter (`src/lib/arcade/exhibition-demo.ts`) steps toward Odysseus by the hunters' own ways (the ship's lantern light is closed to them). Every six seconds or so it switches with Tab to whichever hunter is three steps nearer him. It switches at once when the bard asks for Tab, and raises the third hunter with Space only when the bard asks for it. A hunt rests and starts again after it ends or after 40 s.
- **Reduced motion** (the in-game setting): the same title, lines and "Your turn", but shorter (0.9 s of title, 0.7 s of "Your turn"). Nothing travels, there is no grain or flash, the camera stays still, and a skip cuts at once.
- **Tests:** `tests/how-to.test.mjs` plays every demonstration for 20 s on Easy, Medium and Hard. It checks that it never loses, that it scores, and that it presses only keys the film shows. It also checks:
  - that each line's control appears within 30 s;
  - that a requested slide, jump, lane change or step along the timber comes within 6 s and costs no hit, over 5 seeds per difficulty;
  - that every line has its OGG and MP3;
  - that letter keys are respelled for the voice;
  - that no camera shot shows the frame's edge, that a taught move is shot closer than the opening line, that each line is shot from the other side, and that the last line is on the trial's own frame;
  - that the film's timings keep their order: the bars part before the first line, a skip is no slower than the ending, and the title holds 3 s at most.

  `tests/exhibition-demo.test.mjs` plays the race and hunt demonstrations in five gardens on every difficulty, with the A* rescuer standing in for the trained policy. It checks:
  - that the race demonstration is never caught and gets a sailor home in nearly every garden;
  - that the hunt demonstration shows every control, presses Tab and Space within the line's wait, raises the third hunter only when asked, and closes on Odysseus;
  - that both films teach their controls, end "Your turn.", and have their recordings.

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
| Lotus-Eaters | sailors brought home | wardens step faster (Hard 315 → 250 ms since 2026-12-01) and chase from further off and for longer; Medium gains a third warden for the last sailor |
| Cyclops' Cave | its three sections | Polyphemus' pause between attacks (Hard 2.3 → 1.75 s) and the spacing of hazard waves (35 → 28 m); his warnings are unchanged |
| Aeolus | distance sailed | gates narrow (Hard 155 → 130 px), the ship sails faster, gates come closer together and swing wider; the steady wind strengthens and Aeolus's crosswinds come more often and shove harder |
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

## Adaptive pressure: your last five rounds (2026-12-01)

Every trial remembers the player's last five rounds and plays harder as they master it. The rounds are kept on the device and, when a database is connected, in MongoDB (`recentAttempts`, see `ONLINE-SETUP.md`). The AI Lab's *Your last 5* tab shows them.

- **What is kept** (`src/lib/arcade/attempt-history.ts`): for each finished campaign or AI Lab round, when, where, the difficulty, won or lost, time, score, hits, the furthest stage, the pressure it was played under, the trial's own measurements (up to 12, from the Oracle's telemetry), up to 6 setbacks with cause and place, and the arcade summary the rival's tactic reads. Practice, demonstrations, the Rescue Race and the Lotus Hunt are not kept. Each trial keeps its newest five.
- **Pressure** (`src/lib/arcade/adaptive.ts`), 0-100%:
  - each round scores 1 for a clean win, less per hit taken, and little for a loss (a bit more the further it got);
  - the recency-weighted mean (weights 1, .85, .7, .55, .4, newest first) above 50% becomes pressure, so a run of clean wins is full pressure;
  - only rounds on the chosen difficulty or a harder one count, and it needs two of them;
  - two losses in a row halve it, and it is never negative: the table is the floor, so a trial never plays easier than the difficulty chosen.
- **What it does** (`tuned(table, d, stage, adapt)` in `progression.ts`): every tuning moves toward the next difficulty's value at the same stage, by the pressure. On Hard it moves beyond the table by up to 60% of Hard's own stage-1→3 climb. Each tuning has a **fairness limit** it never passes: Lotus wardens step no faster than 230 ms (Odysseus is 170 ms), cave throws come no closer than 1.5 s, wind gates stay 120 px wide (90 px beyond the ship), lightning is warned 1.5 s, Scylla warns 650 ms. Scylla's own phase tuning applies the same idea (warnings and rests up to 15% shorter, the pull up to 12% stronger). Medium gains the Lotus's third warden at 60% pressure.
- The rival's tactic (`gamePlan`) now reads the same last five rounds (the save's last two are the fallback).
- The briefing says it in one line, e.g. "The trial remembers you: warden step 9% shorter (pressing pressure)." Practice and AI Lab runs play the table as written; Lab rounds are still recorded.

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

**Objective**: find a sailor, carry them back to the ship at the maze's entrance, repeat (1 for practice, 3 for a full attempt). Laurel relics are optional bonus pickups (+125 each). At baseline, moly protects for 6 seconds on Easy, 4 on Medium and 3 on Hard, a second less with each sailor home.

**Controls**: WASD / arrows, one tile per press (170ms move cooldown).

**AI** (the campaign garden, rebuilt 2026-12-01): wardens sense you by steps along the paths, never through hedges, and keep hunting for a few steps after losing you (Medium 4, Hard 8-10). Each has a role: the first hunts you by A*; the second cuts ahead to the junction on your route to the next sailor or the ship (under *pincer* it flanks, under *undertow* it blocks the way home while you carry a sailor); the third, on Hard from the start and on Medium for the last sailor, guards the way home. Within two steps every warden simply comes for you, so none stands still beside you.

| | Easy | Medium | Hard |
|---|---|---|---|
| Warden step, stage 1→3 | 760 → 620 ms | 480 → 390 ms | 315 → 250 ms |
| Chase range (path steps) | 3 → 5 | 6 → 8 | 8 → 12 |
| Wardens | 2 | 2, then 3 | 3 |
| Moly ward, stage 1→3 | 6 → 4 s | 4 → 3 s | 3 → 2 s |

Odysseus steps every 170 ms, so he always stays quicker; Hard is won by route choice, not by outrunning. Simulated (a warden-aware bot at human pace, 150-300 ms reactions): Easy and Medium are cleared every time, Hard 55-75% with 1.2-2.1 catches; a player who ignores the wardens loses Hard every time. Before the rebuild the same bot cleared Hard in 17 s without a catch.

**Moly, shortened 2026-12-02**: the ward used to last 14 / 10 / 7 s, while a direct player clears a garden in 15-20 s. A player who picked one flower on the way was warded for 65-91% of the round and could walk straight between the wardens. On Easy, a player who ignored the wardens won 24 gardens in 24 without a catch. With the shorter ward, the same careless player loses every garden. The warden-aware bot still clears Easy and Medium every time (Medium now with 0.7-1.4 catches, before none) and Hard 56-63%. Adaptive pressure may shorten the ward to 1.5 s at most.

**Catches**: a warden's body covers the tile it is leaving for the first half of its stride, so stepping into a warden that is still drawn there is a catch, exactly as it looks. The 3D view glides each warden over exactly the engine's stride (`lotusGlideMs`), and wardens are drawn under one tile wide, so a warden on the next tile no longer looks like it touches you. After a catch the protection lasts only until your first step off the ship (at most 1.2 s), where it used to be a flat 1.8 s anywhere. The Rescue Race, the Lotus Hunt and PPO training keep the garden the policy learned: 2 wardens, `[1050, 780, 600]` ms, same-tile catches (`LOTUS_TRAINED`).

**Win/lose**: win by delivering the required number of sailors before the duration elapses; a caught player (warden contact without moly active) drops any carried sailor and returns to the ship, costing a life — three catches ends the attempt.

**Characters (2026-12-09)**: Odysseus, the sailors and the Wardens are rigged 3D figures (see `DEVELOPMENT.md`); the painted billboards remain as the fallback. Odysseus turns toward where he walks and walks or runs at his real glide speed, and he reaches down to free a sailor. The freed sailor follows the path he walked, never through a hedge. Wardens' bodies show their AI errand: patrolling, searching with a lantern and a head scan, a startle on spotting him and then a run, guarding, and returning. Rescued crew walk the dock and fade aboard. **Diagonals**: holding two directions alternates the axis each step and slides along a wall when one is blocked; one held direction moves as before. No rule, timing or hitbox changed.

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

**AI** (re-aimed 2026-12-01): while Polyphemus winds up, his aim follows you; it **locks** 1.5 s (Easy), 1.2 s (Medium) or 0.95 s (Hard) before impact, never under 0.85 s, and never moves after. On Hard, when a pillar in your lane will reach you before the boulder, he aims at the lane you must dodge into. At the lock the fairness check runs again; with no fair lane he lowers the boulder. The reticle slides after you in amber and snaps red at the lock, and the boulder lands at your own depth, so a hit visibly hits you. Before, he chose the lane at the start of a 2-3 s wind-up and flight, by a lane-habit forecast that predicted you would leave: a runner who never reacted was hit by only 45-48% of Medium and Hard throws. Now 75-92% hit such a runner, and 2-15% hit one who moves 300-450 ms after the lock. The forecast no longer learns from dodges out of his own lane, counts staying put, and is only a tie-break. Every throw is telegraphed and always leaves an escape lane. The section doctrines (*Lane rotation*, *Hunt your lane*, *Cut off your next move*, *Press your weak spot*) belong to the switched-off design in which the model picked one per section; see `AI_ARCHITECTURE.md`.

**Win/lose**: survive to daylight to win. The attempt ends after three hits or when the chase gap reaches zero. The boulder lane is telegraphed. Tracking throws can follow lane changes throughout the wind-up, then hold their target from lock through impact.

**Scoring**: dodges, precise jump/slide timing (+200, vs +100 for a lane-change dodge), sheep (+150), coins (+60), and a clear-run bonus on victory.

**Runner (2026-12-09)**: Odysseus is a rigged 3D runner (see `DEVELOPMENT.md`). His stride follows his speed. A lane change leans and twists him, and the jump has a crouch, a rise, a fall and a landing. The slide drops him to the hitbox's height with dust behind. Each kind of hit has its own reaction: a missed jump trips him into a stumble, a beam snaps him back, a pillar stops him dead, and a boulder knocks him down. His feet raise dust and sound on stone or sand, and the camera bob follows his stride. The run holds 1.8 s on its last moment (0.6 s in reduced motion), his fall or his arms raised in the daylight, before the results. Hitboxes, timings and the AI are unchanged.

---

## 3 · Island of Aeolus — wind sailing

**Genre**: a 2.5D sailing run (rebuilt 2026-12-01 from the supplied reference "Aeolus Wind Gauntlet: Aegean Run" and its sprite sheets; it replaced a Flappy-Bird-style lift game). **Files**: `src/lib/encounters/odyssey-games.ts` (`WindState`, `windTick`), `src/lib/encounters/aeolus-course.ts` (the channel's geometry, shared by engine and scene), `src/components/play/scenes/wind-scene.tsx` (the canvas scene).

**Objective**: sail the channel to the harbour, threading every gate between its golden buoys. The course is a distance: at half sail and with no wind it takes the trial's 75 s (20 s in practice); full sail and golden gusts get there sooner. The HUD clock counts down to the harbour at the current pace, and "Gate n/N" counts the gates laid out for the voyage at its start.

**Controls**: Up / Down (or W / S) put the helm over while held; the ship accelerates across the channel (helm 1000 field units/s², drag 4/s). Space held is full sail: 1.25× speed, a 15% heavier helm, and every wind pushes 100% instead of 60%. Touch has a ▲ ▼ helm and a Sail button.

**The channel**: 400 field units across, the ship held at x 155 while the sea, coasts and gates stream past. Each gate is a narrows between a far headland (a coast piece reaching down from the northern shore) and a near one (rising from the southern), with golden buoys on their tips. The pieces are the supplied coastline and islet sprites; `scripts/build-aeolus-assets.py` traces each one's outline (`aeolus-shores.ts`) and the engine collides the hull (±48 along, ±15 across) against that outline, so the rock on screen is the rock the hull strikes. The narrowest water anywhere on the course is a gate's own opening (`tests/aeolus.test.mjs`). The open shores bound the channel at 24 and 376.

**The winds** (drawn procedurally on the canvas):
- **Blue, the steady current**: Aeolus's breath across the channel, a slow sine of the table's `windPush`; from Medium (and always on Hard or under the undertow) it leans against the helm's motion and rhythm.
- **Gold, the golden gust**: a lane on each gate's centre line, 300 units upstream of its buoys. Entering it catches the gate's blessing once (+125; every fourth gate's gust mends a hull point instead of scoring a plain blessing), gives 1.35× speed while in it and 0.6 s after, and draws the ship toward its centre.
- **Purple, Aeolus's crosswinds**: he draws breath (the band shimmers on the water for 1.3 s), then blows a band across the whole channel that shoves the ship north or south (`crossPush`) with a headwind (0.82× speed). Never across a gate's buoy line (±60). How often and how hard ramp with the stage (`crossEveryMs`, `crossPush`).

**AI**: where and which way Aeolus shoves decides the round. Easy and Medium shove toward the nearer shore; Hard predicts where your course will carry you and shoves you off the next gate from there. The briefing tactic: *pincer* swings the gate openings further and lays the crosswind just before the next gate's buoys, shoving you off its centre; *undertow* turns the steady wind against your helm (from Medium) and blows each crosswind against the way you are steering. Aeolus's mood (watch, inhale, blow) is in the state, so the scene animates him and the AI Lab reads his decision.

**Win/lose**: touching rock costs a hull point (1.8 s of grace, the ship set back into clear water); three ends the voyage. Each gate passed scores 50, or 125 for a perfect passage (its gust caught and no rock touched); the harbour adds 150 per unspent hull point. Measured over 12 seeds per tier and tactic: a careful pilot wins everywhere with under one hit on Hard; a sloppy one (320 ms reactions, no lead, never reefs) loses some Hard pincer runs; an idle ship is wrecked on every tier.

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

All eight encounters have win and loss conditions and scoring. The game chooses each rival's tactic from up to five recent attempts. The language model writes the Oracle's question, taunts, commentary and recaps. Trained PPO Odysseus competes in the Lotus Rescue Race and the Lotus Hunt. See `AI_ARCHITECTURE.md`.
