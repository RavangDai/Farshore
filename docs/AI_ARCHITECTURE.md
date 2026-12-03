# FARSHORE: how the AI works

This document explains every place FARSHORE uses AI, what a pretrained model does and what it never does, and how a player (or a professor) can see it. It describes the code as it stands; where something is not built, or built but switched off, it says so.

## In one minute

**Pretrained models write and speak; the game's rules play the eight trials. One trained model also plays: the PPO Odysseus in the Lotus Rescue Race and the Lotus Hunt.**

| AI job | Model (the notebook's "Standard" preset) | Runs on | Decides gameplay? |
|---|---|---|---|
| The Oracle's Key question | `qwen3.5:9b` | Colab (GPU T4) or Kaggle (GPU T4 ×2) | No. Answering it opens the trial. |
| The Oracle's passage search and rerank | `embeddinggemma:300m`; `BAAI/bge-reranker-v2-m3` on Kaggle only | Colab or Kaggle | No |
| Rival's taunt, live commentary, closing recap | `qwen3.5:4b` | Colab or Kaggle | No. It describes facts the engine hands it. |
| Pythia, the Oracle of Delphi | `qwen3.5:9b` | Colab or Kaggle | No. The game judges her prophecies. |
| Paraphrase check on the Oracle's questions | `all-MiniLM-L6-v2` | The player's computer (game server) | No |
| Voice | Kokoro-82M | The player's computer (game server) | No |
| **Odysseus in the Rescue Race and the Lotus Hunt** | **PPO policy trained with Stable-Baselines3, exported to ONNX** | **The player's browser** | **Yes, every move** |
| The rivals of the eight trials | None: A* pathfinding, scored option menus, a Markov lane forecast, physics | The player's browser | By the game's rules |

1. **The Oracle's Key (retrieval-augmented generation).** Before a campaign round, the model writes a four-option question from a passage of Homer's *Odyssey* that the game retrieved. The server checks it against a verbatim quote before the player sees it. Answering it opens the trial.
2. **Live commentary.** During play the game spots each moment that matters (a sailor brought home, a boulder dodged, Antinous threading ten axes) and hands the model what happened, in the engine's own words, with the score. The model writes one spoken line as the bard or as the rival. Kokoro-82M speaks it. The Sirens' song gets no commentary during play, only the taunt and the recap.
3. **The Oracle of Delphi.** Between trials the player can talk with Pythia. She answers from telemetry the game recorded, one checked sentence at a time, and gives prophecies whose fate the game decides by fixed rules ([below](#the-oracle-of-delphi)).
4. **The trained rival.** In the Lotus-Eaters briefing, *Race the trained AI* and *Hunt the trained AI* put the player against a reinforcement-learning policy. It reads the garden as 193 numbers (positions, routes, danger), not as pictures, and picks one of five moves at every step, in the browser. No language model is involved ([below](#the-trained-lotus-rival)).

Around those jobs, the model also writes the rival's opening taunt and the closing recap on the results screen. Both are commentary lines written from the game's facts.

The rivals themselves play by the game's rules:

- **Before the round,** the game chooses the rival's tactic from up to five recent attempts. It picks the gentler tactic after two losses in a row and the sharper one otherwise. The Sirens lean on the lane the player misses most. The briefing says which tactic was chosen and why.
- **During play,** Antinous, the Sirens and Scylla weigh a menu of fair, measured options and play the best-scored one. Polyphemus forecasts the player's lane, the Lotus guardians use A* pathfinding, and the other rivals follow their engines' rules ([below](#how-the-rivals-play)).

The model can't cheat or invent facts:

- It never sets a score, a hit, a rule or a medal.
- Its commentary is written only from facts the game hands it, and it is told never to invent numbers.
- The Oracle's question must quote its source passage word for word, or it is thrown away.

**Show how it was done.** After every round, the results screen has a report with three tabs:

- **Moments** lists each event in order, beside the line the bard or the rival said about it.
- **How it was scored** gives the numbers that decided the round and the medal rule.
- **How the AI helped** shows the Oracle's question, the player's answer, the quoted evidence and the model that wrote it. It also gives how many commentary lines were spoken and how fast, and confirms the rival's tactic came from the game, not a model.

## The AI in the game, layer by layer

| Layer | Kind | When | Does | Code |
|---|---|---|---|---|
| The Oracle's Key | Pretrained LLM + retrieval (BM25 and an embedding model) | Before a campaign round | A four-option question from a retrieved passage, checked against a verbatim quote | `server/oracle/`, `src/components/menu/oracle-key.tsx` |
| Commentary | Pretrained LLM | The briefing taunt, during play, the closing recap | One spoken sentence from the bard or the rival, about the event it is handed | `server/commentary.ts`, `src/lib/arcade/commentary.ts` |
| Retrieval models | Embedder (EmbeddingGemma, on the notebook or offline), cross-encoder reranker (Kaggle), all-MiniLM-L6-v2 | Each Oracle question and each myth question to Pythia | Find the passages, reorder the shortlist, catch a repeated question in other words | `server/oracle/retrieval.ts`, `server/oracle/rerank.ts` |
| Voice | Pretrained TTS (Kokoro-82M on the game server; browser speech as fallback) | Whenever a line is spoken | How each line sounds | `server/voice.ts`, `server/lib/kokoro.ts`, `src/lib/arcade/rivals.ts` |
| Speech input | The browser's own speech recognition | When the player presses the microphone in Pythia's temple | Turns a spoken question into text | `src/lib/speech/dictation.ts` |
| Rival tactic | Game rules | At the briefing | One of two tactics, chosen from up to five recent attempts | `gamePlan` in `src/lib/arcade/arcade.ts` |
| Opponent mechanics | Hand-written algorithms | Every tick | Option menus scored by the engine, physics, timing, aim error, fairness vetoes, scoring | `src/lib/encounters/*.ts`, `src/lib/ai/*.ts` |
| Round report | Game records | After the round | The events, the lines said about them, the stats and the AI's part | `src/lib/arcade/report.ts`, `src/components/play/round-report.tsx` |
| Lotus Rescue Race and Lotus Hunt | Trained PPO policy (ONNX) | The two Lotus exhibitions | Odysseus' every move | `src/lib/ai/lotus-onnx.ts`, `src/lib/encounters/lotus-race.ts`, `src/lib/encounters/lotus-hunt.ts` |

Online, every encounter needs a reachable model to start (`GET /api/arcade`), because the Oracle and the commentary need it. The check only lists the service's models; it asks none of them anything. There are two exceptions. The two Lotus exhibitions need only the PPO policy. And in [no-internet mode](#no-internet-mode) with no model on the player's computer, the trials are played without AI: no question, no commentary, the same rivals.

**Built but switched off in play (2026-11-14).** Earlier versions had the model choose each rival's plan at the briefing (`POST /api/arcade`), pick in-game moves from the engine's menus (`/api/decide`, `DecisionDirector`), write the rival's debrief, and answer questions as Athena (`/api/athena`). That code and its tests remain, and `scripts/ai-eval.mjs` still measures it, but the game no longer calls it: `ArcadeApp` never turns on a round's `decisions`. The [archived section](#archived-the-model-decision-design-off-in-play-since-2026-11-14) describes that machinery.

## How it is hosted

The normal setup runs the language models and the embedder on a notebook GPU, reached through a tunnel. The notebook is the same file in `colab/` and `kaggle/`, and its default *Standard* preset fits Colab's single T4, so either host can stand in when the other fails. On Kaggle (GPU T4 ×2) the gateway also runs the reranker; Colab's single T4 has no room left for it. The game server reads the addresses from `.env`, and a switch of host changes only the address, the key and the reranker lines.

Three models stay on the player's computer even then:

- **Kokoro-82M**, the voice, runs in the game server. The notebook can serve it only from Colab, and leaves it off by default: Kokoro's Python package needs Python 3.12 or older, and Kaggle's image has 3.13.
- **all-MiniLM-L6-v2**, the paraphrase check, runs in the game server.
- **The PPO Lotus policy** runs in the browser with ONNX Runtime Web.

When the internet or the notebook session is gone, [no-internet mode](#no-internet-mode) sends every model job to Ollama on the same computer instead. The Standard preset's speed on either host has not been measured yet; the timings quoted in this document were measured on a laptop processor or on Colab, and say so where they appear.

## Why no model plays frame by frame

A frame lasts 16 to 33 ms. A language-model line from the notebook needs a round trip through the tunnel and then seconds of generation, so the language model can narrate a moment but cannot steer one. It also cannot be allowed to: if it set a hit or a score, the game could not promise fairness or explain its result.

Real-time control needs a small model trained on the game's state, not on pictures. The Lotus rival shows that pattern. Its input is 193 numbers the engine already knows (open directions, path distances, guardians, the safe route). Its output is one of five moves (four directions or wait). A forward pass takes milliseconds in the browser. Every other rival plays by hand-written game AI: pathfinding, scored menus and forecasts.

## The trained Lotus rival

- **Training.** Stable-Baselines3 PPO (`training/train_lotus.py`) plays thousands of gardens through a Node server that runs the game's own TypeScript rules (`training/lotus_env_server.mjs`), so the policy learns the real game. The shipped run, `ppo-v3`, trained for 2,000,000 steps.
- **Export.** `training/export_lotus_onnx.py` writes `public/models/lotus/lotus-policy.onnx` and its description. The browser copy and the Python policy gave the same action on all 256 checked observations.
- **Measured** on 120 held-out gardens at every difficulty (`docs/ai-eval/lotus-race.md`): 94.4% full rescues, against 93.6% for a guardian-aware A* and 66.7% for plain A*.
- **In play.** `src/lib/ai/lotus-onnx.ts` runs it with ONNX Runtime Web. The Rescue Race gives it its own board beside the player's; the Lotus Hunt has the player drive the guardians against it. If the model fails to load, the exhibition shows an error and a retry, never a scripted rival.

## How the rivals play

In every campaign round the rival's tactic comes from `gamePlan` and its moves from its engine:

| Trial | The rival's rules |
|---|---|
| Lotus-Eaters | Guardians patrol waypoints and, from Medium up, chase with A* once they detect you. The tactic shapes the second guardian (*pincer* cuts you off, *undertow* takes the junction ahead or the path home). |
| Cyclops' Cave | Polyphemus tracks your lane on Easy and forecasts it with a Markov model on Medium and Hard. Every throw is telegraphed and leaves an escape lane (`patternIsFair`, `escapeLanes`). |
| Aeolus | Aeolus sends telegraphed crosswinds: toward the nearer shore on Easy and Medium, off the next gate from your predicted course on Hard; the steady wind leans against your helm from Medium. The tactic swings the gate openings and lays crosswinds just before the buoys (*pincer*) or blows them against your helm (*undertow*). |
| Circe | A two-move potion search; the tactic spends curses at once (*chain*) or banks them until your board is crowded (*hoard*). |
| Sirens' Passage | The composition controller (`src/lib/ai/sirens.ts`) learns from each verse and plays its top fair pattern for the next. |
| Scylla & Charybdis | The phase planner (`src/lib/ai/scylla.ts`) plays its top-scored attack plan at each phase's start. |
| Calypso | Telegraphed lightning, thrown only when a safe hop is verified; the tactic chooses where it strikes. |
| Ithaca | Antinous flies each option 40 times with the hall's physics (`src/lib/ai/antinous.ts`) and plays the best-scored one. |

The player model behind these forecasts (`src/lib/ai/player-model.ts`, [below](#the-player-model-srclibaiplayer-modelts)) is online statistics, not machine learning.

## How a commentary line is made

1. **Detect.** `detectMoment` compares the engine's state before and after each step and names the most important change: a finish, a hit, the encounter's own milestone (a rescue, a sheep, a new cave section, an arrow's axe count, the rival's shot or chain), a miss, a streak, a progress mark.
2. **Describe.** The moment carries what happened, usually the engine's own feedback sentence ("2 of 3 sailors safe aboard."), or a sentence built from its numbers ("Odysseus' arrow 3 threads 9 of 12 axes. Odysseus 21, Antinous 24.").
3. **Pace.** `CommentaryDirector` keeps one request in flight and a gap between lines. The most important pending moment wins, and a line that would arrive too late to match the action is dropped.
4. **Write.** The system prompt is fixed per encounter, so a local model keeps it cached. It sets out the setting, the task, both voices and one example line of each voice's tone. The request names the voice, the moment, *what happened*, and the facts. The model answers in a JSON schema with one field, `line`.
5. **Record.** Each line keeps the game time of its moment and its latency, and the results screen's Moments tab shows it beside its event.

## Archived: the model-decision design (off in play since 2026-11-14)

The sections from here to *The Oracle's Key* describe the design in which the language model chose the rival's moves from the engine's menus, and Athena answered questions in Ithaca. The game no longer asks the model for any of it. The menus for Antinous, the Sirens and Scylla still exist and the engine settles them by its own scores; the cave's section doctrines apply only when model decisions are on, so in play Polyphemus uses the rules in [How the rivals play](#how-the-rivals-play). The code, `tests/decisions.test.mjs`, `tests/plans.test.mjs`, `tests/athena.test.mjs` and `scripts/ai-eval.mjs` still exercise this design, and `docs/ai-eval/` holds its measurements.

### Encounter by encounter

*In play, the rival's own rules settle every "what the model decides" cell, from the same menus.*

| Encounter | What the model decides | When | What the game still decides |
|---|---|---|---|
| **Cyclops' Cave** | The briefing plan sets the first section's doctrine; the model then picks the doctrine for the collapsing hall and for the run to daylight | ~70% through each section | Every throw's lane (scored by the doctrine), its warning time, the escape-lane vetoes, every wave's fairness |
| **Sirens' Passage** | Which of the best fair patterns to sing in the next verse | While the current verse plays; the controller's own pick is used if no answer arrives before the verse is placed | The fixed song tempo, the 50% cap on the player's weakest lane, chart layout by difficulty, timing and scoring |
| **Palace of Ithaca** | Each of Antinous' five shots: full draught, steady half allowance, a showy half-draw, or a block shot at a named axe | While the player's arrow flies | Flight physics, his seeded aim error, the block cap, scoring |
| Lotus-Eaters | Plan: *pincer* (second guardian cuts you off) or *undertow* (it takes the junction ahead or the path home) | Briefing | Pathfinding, step times, detection, a 4-step limit on holding one spot |
| Aeolus | Plan: *pincer* (wider gate swings, crosswinds before the buoys) or *undertow* (wind against your helm) | Briefing | Gate gaps, traced-outline collision, crosswinds warned 1.3 s and never across a buoy line, gust bounds |
| Circe | Plan: *chain* (spend curses at once) or *hoard* (bank them until your board is crowded) | Briefing | Two-ply potion search, drop timing |
| **Scylla & Charybdis** | Each boss phase's attack plan, from the phase planner's checked menu (lanes, order, combinations, undertow surges); the briefing plan leans the scores | At each phase's start, during a 2.4 s lull; the planner's own top plan otherwise | Every strike's lane by the plan's rules, warning and flight times, the 50% lane cap, combination spacing, judgement, scoring |
| Calypso | Plan: *pincer* (storm watch: more frequent strikes where you stand) or *undertow* (strikes where the current will carry you) | Briefing | A verified safe hop for every strike |

`tests/plans.test.mjs` proves each pair of plans changes play in every encounter.

### The pattern: the model picks, the game referees

1. **Menu.** At a decision point, the engine builds 2 to 5 options. Each has already passed that encounter's fairness checks, and each carries measured features: expected axes over 40 simulated loosings, a forecast miss count, lane dwell %, and so on. The engine also scores each option for itself; that score is never sent to the model.
2. **Request.** `DecisionDirector` (`src/lib/arcade/decisions.ts`) sends the menu's labels and features, the facts, and the rival's recent lines to `/api/decide`. The system prompt is fixed per encounter, so a local model keeps it cached.
3. **Constrained answer.** The JSON schema allows `optionId` to be only one of the menu's ids. The reply is `{ optionId, reason, line }`.
4. **Verification** (`verifyChoice`, `server/decide.ts`):
   - An id that isn't on the menu rejects the whole reply.
   - A reason that quotes a number the game never gave is replaced by a plain sentence, and the reply is flagged `edited`.
   - A spoken line containing a number is dropped.
5. **Execution.** The answer reaches the engine as an action (`choose`). The engine checks once more that the menu id is current and the option is on it, then carries it out.
6. **Record.** The decision is stored in the encounter's `AIRuntime` with a `chooser`: who picked (model or game), the model's name, the latency, the game's own top option, and whether they agreed.

**When the model is late.** Ithaca holds Antinous' aim, and the Sirens hold their breath, up to a cap (5 s and 3.5 s). The cave never waits: a section plan is due at the section boundary. If the cap or the boundary passes without a usable answer, the game plays its own top option, and the inspector labels it *Game's pick* with the reason ("the model did not answer in time"). The round itself still required a model to start.

### Cyclops' Cave in detail

The cave has three sections (the narrow passage, the collapsing hall, the run to daylight). Difficulty decides which **doctrines** are on the menu:

| Doctrine | On the menu at | What it does to the throw scoring | Algorithm name |
|---|---|---|---|
| Lane rotation | Easy | A fixed Left, Centre, Right rotation | Reactive rotation (fixed sequence) |
| Hunt your lane | Every tier | Throws at the lane the player occupies | Lane tracking (current position) |
| Cut off your next move | Medium, Hard | A Markov forecast of where the player will be when the boulder lands | Markov lane forecast + utility choice |
| Press your weak spot | Hard | The forecast, a doubled bonus (+24) for the lane the player escapes worst, and the spawner leans single hazards toward the type they fail most (jump, slide or dodge) | Markov forecast + weak-spot pressure |

Each option is described by the player model:

- **Hunt:** the player's favourite lane and its dwell share.
- **Cut off:** the forecast confidence and the player's mean reaction time.
- **Press:** the player's weakest lane and their hazard failure counts.

The game's own estimate favours whichever measurement is strongest. Every throw under every doctrine still passes `escapeLanes`, `cleanEscapeLanes` and `openLanes`, and every wave passes `patternIsFair`. `tests/decisions.test.mjs` checks that every committed throw left an action-free escape lane, under every doctrine on every tier.

Each adopted plan is closed with what it achieved ("3 throws, 1 landed"), which feeds the debrief.

The engine run on its own (with no model, as in most tests) keeps the original fixed tier policy. That is why `tests/cave-runner.test.mjs` still checks that each difficulty names a different algorithm.

### Sirens' Passage in detail

The reviewed composition controller (`src/lib/ai/sirens.ts`) is now wired in. `evaluateSirens` scores every melody shape: staircase, mirror, pedal, syncopated, the weakness weave, the fairness floor, and a repeat. `sirensMenu` offers the model the best fair ones (up to four), each with:

- its notes and tempo
- its share on the player's weakest lane
- the forecast misses
- its complexity
- how much it changes from the last melody

Since the 2026-11-29 rhythm redesign, `sirens-rhythm.ts` drives it one verse ahead. As each verse begins, `learnFromEcho` records the verse that just closed (every note, struck or not) and `evaluateSirens` scores the next. The menu is open while the verse plays. `commitSirens` writes the pick when the next verse must be placed, a couple of beats before its first note comes into view. It is the model's pick if one has arrived and the controller's top pattern otherwise, so play never waits and no request is made per note. The model's reason leads in the record; the game's account of the verse always follows it ("Section 3 of 6 plays it at the song's 500 ms beat: about 14 notes over 16 beats (Red 29%, Blue 21%, Green 29%, Gold 21%), each visible 1.9 s before it reaches the line.").

What holds for everything on the menu:

- 3 to 6 notes in the pattern, laid out over the verse by difficulty
- never more than half a pattern on the player's weakest lane
- the song's tempo is fixed by difficulty and never changes mid-song

The plan leans the scores: *swell* favours the weave, *echo* favours syncopated patterns.

The Sirens' line appears in the AI Insights drawer but is neither spoken nor subtitled during the song, so nothing is laid over the music.

### Palace of Ithaca in detail

When the player looses, `bowMenu` (`src/lib/ai/antinous.ts`) measures Antinous' options with the hall's own `archeryShot` and `bestAim`, passed in so there is one copy of the physics. Each option is flown 40 times, using the tier's real execution error, from a private seed that never disturbs the contest's own random stream.

| Option | Offered | Trade-off |
|---|---|---|
| Read the full draught | Always (except under the *Unsteady suitor* plan) | Best aim, full error |
| Steady hand, half the draught | Always | Tighter hand (70% error), half the wind allowance: better in light draughts, worse in strong ones |
| Showy half-draw | Only when he leads by 3 or more | Lower expected score, wider spread: pride |
| Lodge an arrow in axe *k* | Medium (1 target) and Hard (2), never on the last arrow | His own count capped at 6. The opening *k* is narrowed for the player's next arrow, and only offered when replaying the player's last line shows it would cost them an axe |

The moment a block shot is chosen, the hall announces the axe ("Antinous eyes axe 6…"), before the arrow lodges. After the player's next arrow, the block is judged honestly: the same arrow is flown again through an open axe, and the runtime records whether the block actually cost them anything.

### Athena's counsel (Ithaca)

*Switched off in play since 2026-11-14: the model's jobs are the Oracle and the commentary.*

**Ask Athena** opens a panel during the player's turn. The player can type, pick a suggested question, or speak (browser speech recognition). There are three questions per contest, with no medal cost; only answered questions count.

`athenaFacts` gathers what Athena may use:

- the draught
- the allowance into it
- the last arrow and the hall's own correction
- the narrowed axe
- the draw and hold rules
- the score and the arrow number

**Precision depends on difficulty.** The allowance arrives already cut to what the tier allows: Easy hears "about a hole left", Medium "some way left", Hard only "to the left". She cannot reveal more than the facts contain.

**Validation:**

- The schema restricts `usedFacts` to the keys she was given.
- Every number in her answer must appear in the facts.
- An off-topic or rule-breaking question gets a fixed in-character refusal, never model-written text.

The panel shows her answer with **Athena used** chips for each fact.

## The Oracle's Key (retrieval-augmented generation)

Before a campaign encounter starts, the Oracle asks one multiple-choice question about the trial's episode of the *Odyssey*, its people and its places; the right answer opens the encounter. The question is written fresh each time by retrieval-augmented generation, and the briefing prefetches it while the player reads. Practice, retries, the AI Lab and the Lotus race skip it, and Settings → *The Oracle's key* turns it off.

**Why it was rebuilt (2026-11-28).** The first version drew from five books of Homer, picked one of four to six topic queries per trial and sampled two of the top six passages. A trial like the Lotus-eaters has only a few passages in Homer, so the same passage, and so the same fact, came back again and again, reworded. The "not asked recently" check compared question text exactly, so a paraphrase always passed. The library, the search and the checks below were changed together to fix that.

**The library** (`scripts/build-oracle-corpus.mjs`, which writes `server/oracle/corpus-data.ts` and `library-data.ts`):

- *Homer, the Odyssey*, all 24 books, in Samuel Butler's public-domain translation (Project Gutenberg eBook 1727): 1,037 passages of 80–160 words. The Gutenberg header, footer and footnote markers are removed, and names are given in the Greek forms the game uses (Ulysses → Odysseus, Jove → Zeus, …), so a quoted passage matches the question.
- *Bulfinch's Mythology* (Gutenberg eBook 4928, public domain): the chapters on the wanderings and the return, and the section on Penelope, with the same Greek names.
- 31 Wikipedia articles on each episode, its people and places (Polyphemus, Cyclopes, Circe, Moly, Siren, Scylla, Charybdis, Calypso, Ogygia, Leucothea, Penelope, the suitors, Eumaeus, and others, plus Odysseus, the Odyssey and the Pythia for Pythia's answers). Each is saved at a fixed revision, so the library changes only when the script is run again; each passage keeps its permalink (`oldid`) and the CC BY-SA 4.0 licence, which are shown wherever it is quoted. Modern reception (film, games, music, popular culture), paintings and the apparatus (notes, references, links) are left out.
- The game's own Homer summaries for each trial.

About 1,500 passages in all. Each is tagged with the trials it may be asked about. In Homer that is the trial's episode, not its whole book: the Lotus-eaters are four passages of Book IX and the Cyclops most of the rest. The other books that speak of an episode (Book I's Polyphemus, Book XXIII's retelling) count too. A reference passage belongs to its article's trial, and a Bulfinch passage to the trials it names.

**Retrieve** (`server/oracle/retrieval.ts`), in five stages, each shown in the inspector:

1. **Facet.** A trial's facets are its Homer topics (five to ten each) and every section of its reference articles ("Polyphemus: Latin poets", "Siren (mythology): Argonautica"), between 13 and 31 per trial. The client sends the player's last sixteen questions on that trial, with each one's answer, source passage and facet. The last facets are skipped (up to ten, always leaving three), and Homer and the reference works take turns at random.
2. **Hybrid search.** Every passage in the trial's scope is scored by meaning, as the cosine similarity of embeddings from an OpenAI-compatible `/v1/embeddings` service, and by words, with BM25. Each passage is headed with its work and section ("Polyphemus — Polyphemus and Galatea › Latin poets", "Homer, Odyssey, Book IX") for both kinds of search, and each embedding model gets the prompts it was trained with: for EmbeddingGemma, `task: search result | query: …` and `title: <header> | text: …`.
3. **Novelty.** Passages a recent question came from are left out. So are passages that say the same thing in other words (cosine 0.92 or more with one of them, or 55% shared words without vectors), such as a Wikipedia article quoting Homer. If that leaves fewer than three, the subject starts again and the trace says so.
4. **Rerank.** The best 16 are reordered by a cross-encoder (`server/oracle/rerank.ts`), which reads the facet and each passage together. It is any Cohere/Jina-style `/v1/rerank` endpoint; the model-server notebook serves `BAAI/bge-reranker-v2-m3` on Kaggle's GPUs (Ollama cannot serve one, and Colab's single T4 has no room left for it). It is used only when `FARSHORE_RERANK_MODEL` is set; without it, or if it stops answering, the shortlist keeps its search order and the trace says so.
5. **Diversify.** Eight are kept. P1 is drawn from the top four by score squared, so the question changes each time. P2 and P3 are chosen by maximal marginal relevance (0.7 × relevance − 0.3 × likeness to those already chosen, with a nudge towards another work), so the model sees the subject from more than one source.

The passage index is built once per embedding model and cached in `.cache/oracle`. The game starts building it when it first checks the model. A search does not wait more than 8 seconds for an index still being built: it uses BM25 alone, says so, and meaning joins in once the index is ready. Without an embedding service, or if it stops answering mid-session, retrieval uses BM25 alone, says so in the inspector, and tries the service again a minute later.

**Generate** (`server/oracle/oracle.ts`). The connected model gets only the three passages, each labelled with its source ("P3 (Wikipedia, “Lotus-eaters”, Location)"). It is told to ask about P1, to ask what the passage says and, where it reports one writer or tradition, to name it. It also gets one suggested kind of question, drawn from seven ("why something happened", "where", "what came of an action", …, plus "what a named writer says" for a reference passage), and the player's recent questions **with their answers** under ALREADY ASKED, never to be asked again in any wording. The reply follows a strict JSON schema: question, four options, the answer's index, the source passage (P1, P2 or P3), a verbatim evidence quote and a one-line explanation.

**Verify.** The server never shows a question it has not checked: four distinct options; a real question under 200 characters; a source among the retrieved passages; evidence found verbatim (after normalising case and punctuation) in that passage; the answer's words present in the evidence or passage; the answer not given away in the question; not a recent question word for word, and not with a recent question's answer (two answers are the same when they share a word used by under 2% of the library's passages, so "Noman" and "The name Noman" match, but "Odysseus" proves nothing); **not a recent question in other words**: each recent question and its answer are compared with this one's, questions and answers apart, with all-MiniLM-L6-v2 in the game server. The same fact means answers 0.7 or more alike with questions 0.3 or more (0.6 when the answer is a word the whole library uses, such as Odysseus), or questions 0.9 or more alike, or 0.6 and 0.85. Those limits were set on 7 pairs that ask one fact in other words and 7 that do not. Every paraphrase had answers at least 0.63 alike, every different fact at most 0.28 (0.64 for two numbers); question and answer compared as one text separated them badly (0.51–0.95 against 0.33–0.78). Without MiniLM it falls back to shared words; and no wrong option meaning the same as the answer (cosine below 0.85). A failure is sent back to the model with its reason, on other passages: a repeat gets a new facet, anything else other passages on the same one. Up to three attempts are made, and each rejected one is kept with its reasons.

**Shuffle.** The server shuffles the options; the model's order is never shown. The answer index travels with the question, since this is a learning gate, not an anti-cheat measure.

**Shown to the player.** After answering: the verdict, the explanation, the quoted evidence with its source (Homer's book and passage, or the article and section with its licence) and a link to it, and the whole passage with the quote marked. *How the Oracle chose this question* lays out every step: the facet, the search and what it left out as recently asked, the ranked passages with their meaning, word, combined and rerank scores, the passages used, the model, its time, the kind of question it was asked for, any rejected attempts, every check with its detail, and the shuffle.

**Choosing the embedder, measured.** `scripts/rag-eval.mjs` asks 36 paraphrased questions, each labelled by a phrase that only its answering passages contain: 25 about Homer ("What false name did Odysseus give the giant?") and 11 answered by the reference works ("Which sea-god loved the nymph before she was turned into a monster?"). It ranks each trial's pool the way the game does, each passage headed as the game heads it. Results (2026-11-28, `docs/ai-eval/rag-retrieval.json`, embeddings from Ollama on this laptop's processor):

| Retrieval | Hit@1 | Hit@3 | MRR | MRR, Homer | MRR, references |
|---|---|---|---|---|---|
| BM25 alone | 47% | 83% | 0.649 | 0.580 | 0.806 |
| EmbeddingGemma alone | 69% | 97% | 0.821 | 0.789 | 0.894 |
| **EmbeddingGemma + BM25 (0.9/0.1, the game)** | **64%** | **94%** | **0.791** | **0.755** | **0.871** |
| EmbeddingGemma + BM25 (0.8/0.2, the earlier setting) | 64% | 92% | 0.779 | 0.765 | 0.811 |
| Qwen3-Embedding 0.6B alone | 64% | 86% | 0.757 | 0.707 | 0.869 |
| **Qwen3-Embedding 0.6B + BM25 (0.9/0.1, the game)** | **69%** | **92%** | **0.807** | **0.778** | **0.872** |

With each passage headed by its work and section, meaning now carries more of the ranking than it did over the bare text. EmbeddingGemma ranks best with meaning alone. The game keeps 0.9, which leaves a little say for exact names such as "Noman", and the reranker reorders the shortlist where one is served. Qwen3-Embedding 0.6B is best at 0.9. Indexing the trials' 538 passages took 251 s with EmbeddingGemma and 860 s with Qwen3-Embedding 0.6B on this processor; on a notebook T4 the whole library should take well under a minute, though that has not been timed. Qwen3-Embedding 4B (the Power preset's embedder until 2026-12-01) was not measured: it is not installed here. Every notebook preset now uses EmbeddingGemma.

**Measured before** (2026-11-12, 25 questions over the old 236-passage corpus): BM25 0.718, EmbeddingGemma + BM25 at 0.8 0.774, all-MiniLM-L6-v2 + BM25 0.629. The pools are now two to four times larger and hold other works on the same events, so the task is harder and the numbers are not comparable one to one. Thirty-six questions is still a small set, so these are coarse numbers. The reranker could not be measured here: run `rag-eval.mjs --rerank <PUBLIC_URL>/v1/rerank` against the notebook on Kaggle.

**Test mode.** With the mock AI service, retrieval is real but no model is asked: the question blanks one word of a line from P1 and passes the same checks, and the recent questions sent with it steer it the same way. `tests/oracle.test.mjs` covers the library (all 24 books, each trial's scope, the reference works' revisions and licences, the left-out sections), facets and their rotation, BM25, hybrid ranking, novelty, the reranker and its fallback, the index still being built, the keyword fallback, Pythia's library search, every check (paraphrase and reused answers included), the shuffle, retries and typed errors, using a stub embedder, a stub reranker and a stand-in model.

## The Oracle of Delphi

The temple on the voyage map (also in the main menu and on every result screen) is where a player talks with **Pythia**. She is the connected language model, speaking only from what the game recorded. The code is in `src/lib/delphi/`, `server/delphi/` and `src/components/delphi/`.

### From a round to an answer

1. **Telemetry** (`telemetry.ts`). A `TrialRecorder` watches each round from outside, comparing the engine's state before and after every step. The engines are unchanged. It measures what each encounter really has: lane shares, hits by named cause and place, jumps, slides and reaction time in the cave; route efficiency against the shortest path, rescues, areas walked and catches in the lotus garden; lifts and height for Aeolus; margins, curses and chains for Circe; missed notes by lane and reply pace for the Sirens; shield bands and rowing at the strait; falls and lightning on the raft; axes, draw and margin at Ithaca. Rounds left unfinished, practice, AI Lab runs, the rescue race and the hunt are recorded apart, and never enter the averages. A number a round did not produce is absent, not zero.
2. **Analysis** (`analysis.ts`). Arithmetic over those records: averages, habits, the commonest cause and place of a setback, what has changed since the last visit, and **counsel** written by the game from its own rules for what really went wrong.
3. **Context** (`context.ts`). A question is matched to a trial (by name, or by meaning: "why did I lose" is the last trial lost), and the facts about it are gathered, with the voyage, the eight trials in a line each, changes, earlier prophecies and earlier counsel. This is everything the model is told. It never includes an email address or account id.
4. **Pythia** (`server/delphi/pythia.ts`). `POST /api/delphi` streams newline-delimited JSON: real stages, then one sentence at a time. The prompt puts the steadiest facts first, so a model server keeps them cached. Measured in no-internet mode, with `qwen3:4b-instruct` on a laptop processor, the first answer begins in 20 to 50 s and a follow-up about the same trial in about 4 s; on the Kaggle GPUs it has not been timed. A service that only answers whole replies (the Colab and Kaggle gateways, whose Cloudflare tunnels do not carry streams) is detected and used that way.

### What she may say

Every sentence is checked before the player sees it (`grounding.ts`), and set aside and counted if it fails:

- a number, in digits or words, that the record does not hold;
- a real figure said of the wrong thing ("62% in the left lane" when 62% is the way to daylight);
- a comparison the record never made ("twice as long");
- a trial claimed as won that the save does not show, or as never met that it does.

**Questions about the myth.** "Who was Scylla?" or "Why did Poseidon hate Odysseus?" is about the story, not the player's rounds (`asksAboutMyth` in `context.ts`: a question word or a name from the myth, and no word about the player's own play). For those, the server searches the Oracle's whole library the way the Oracle's Key does (hybrid search, the reranker when served, three passages by MMR; `searchLibrary` in `server/oracle/retrieval.ts`) and adds them to the request as THE SCROLLS. She answers from them and says whose words they are. Their numbers join the ones she may state, and in the story Odysseus is "he", so the check against claimed victories does not mistake Homer's hero for the player. The scrolls her answer drew on (two or more of their rarer words in what she said) are listed under *Vision source* with their links and licences.

If nothing survives, the model is asked once more and told why; after that she falls silent and the player can ask again. **Vision source**, under an answer, lists the recorded facts it drew on, word for word as the game wrote them, and how many sentences were set aside. These checks are strict, not perfect: they cannot catch an invented image or a vague misreading that states no figure and claims no victory.

### Prophecies

A prophecy is one structured reply. The game offers up to six **signs** written from the player's own figures ("Hold the left lane for half your run or more, and you are struck at least twice"), and its own counsel; the model picks a sign, the facts it read, a piece of counsel, and writes the title and the prophecy itself. The game alone decides what becomes of it (`prophecy.ts`): the first later voyage round that tests the sign settles it as **Fulfilled** or **Unfulfilled**; no sign, or a condition that never arises in its window, is **Unproven**; otherwise it is **Awaiting trial**. A settled verdict never changes.

### Memory

`OracleMemory` keeps rounds, conversations, prophecies, verdicts, voyages, visits and preferences under the player's own key. For an account they are also saved through `/api/delphi/memory` into the `oracleMemory` collection: one small entry each, written once, always queried by the signed-in player's id, so devices merge by union and a repeated save is harmless. The journal's *What the Oracle remembers* forgets conversations, or everything.

### Without a model

Nothing is scripted in her place. With no model the temple, the journal and the player's own recorded facts (shown plainly, not as speech) stay available, with a check-again button and the AI settings. In test mode every answer and card says that no model wrote it.

**Voice.** Pythia speaks with Kokoro's `af_nicole` in the game's airy reverb (or the browser's voice), one sentence at a time with film subtitles; she can be muted, stopped and replayed. Questions can be dictated where the browser has speech recognition; the microphone is only asked for when its button is pressed.

**Tests.** `tests/delphi-telemetry.test.mjs` drives the real engines and checks each figure against them; `tests/delphi-oracle.test.mjs` covers the analysis, focus, signs, verdicts and memory; `tests/delphi-server.test.mjs` covers the checks, streaming, the whole-reply fallback, every failure and the API; `tests/delphi-database.test.mjs` proves isolation between players on a real MongoDB.

## No-internet mode

`server/lib/offline.ts`. When the internet is down, or a Kaggle or Colab session has ended, the game can run with nothing beyond the player's computer. If Ollama answers there, every model job runs on it. If no model answers, the trials are **played without AI** (since 2026-11-30).

- **Without AI.** `playsWithoutModel` (`src/lib/ai/offline.ts`) is true when the mode is on and the status check finds no model. Then every trial, practice, the AI Lab and the demonstration start as usual:
  - the rivals play by the game's rules, exactly as with a model;
  - the Oracle's Key asks nothing, and the trial opens straight away;
  - there is no taunt, commentary or recap; the rival speaks its written quote, and the recorded narration still plays;
  - the briefing and the corner sigil say *Playing without AI*, the Oracle says once that she is silent, and the round report says the round was played without AI;
  - Pythia shows the player's recorded facts without speaking, as she does whenever no model answers.

  The game keeps checking every 15 s, so starting Ollama brings the AI back without a reload. Online, an unreachable model still holds every trial; the status suggests this mode.
- **Models.** Every model job (rival preparation, commentary, the Oracle's questions, Pythia) goes to `FARSHORE_OFFLINE_URL` (Ollama, `127.0.0.1:11434`) with one model, `FARSHORE_OFFLINE_MODEL` (`qwen3:4b-instruct`), whatever `FARSHORE_MODEL_URL` and the per-job models name. The remote key is never sent there.
- **The Oracle's library** is bundled with the game. It is searched with Ollama's embeddings (`FARSHORE_OFFLINE_EMBED_MODEL`, `embeddinggemma:300m`) and without a reranker. Switching the mode moves the search to the other embedding service, with its own cached index, and a search does not wait more than 8 s for an index still being built.
- **Voice and checks.** The built-in Kokoro voice is used, never `FARSHORE_TTS_URL`. Kokoro and all-MiniLM-L6-v2 load from `.cache/models` with downloads off, so a missing file fails at once (the browser voice speaks, the meaning check is skipped and says so) instead of waiting on the network.
- **Accounts** are off (`accountsConfigured()` is false), because they need the database and mail online. The player is a guest and progress stays in the browser.
- **The database** is used only when `MONGODB_URI` names this computer (`mongodb://localhost` or `127.0.0.1`). An Atlas cluster is the internet, so the last-five rounds and Pythia's memory stay in the browser until the mode is off (since 2026-12-02).

### No AI, no internet

Since 2026-12-02, Settings → AI & Oracle also has **No AI, no internet** (`FARSHORE_NO_AI`, `setAi` in `server/lib/offline.ts`), for playing the game directly. It is no-internet mode with no model at all, even one answering on this computer:
- every model route goes through `modelApi`, which answers with `noAiReply`: a status with no model (`noAi: true`), and 503 for every job, before any connection is looked up, so no model is ever asked;
- `playsWithoutModel` is true as soon as the status arrives, so every trial starts straight away with no Oracle's question, taunt, commentary or recap, and Pythia is silent;
- the rivals play by the game's rules as always. The Lotus race and hunt keep their trained PPO rival, which is no language model and runs in the browser.

It keeps its own switch (`ai` in `.cache/offline.json`), and no-internet mode counts as on while it is on (`isOffline`). Turning it off returns to whatever the no-internet switch said. `FARSHORE_NO_AI=on` in `.env` fixes it, like `FARSHORE_OFFLINE`.

It is switched in Settings → AI & Oracle through `GET`/`POST /api/offline` (`server/offline-api.ts`). The choice is applied to `process.env` and kept in `.cache/offline.json`, so it survives a restart. Only a server running on the player's computer may be switched: a production server refuses (403), and `FARSHORE_OFFLINE` in `.env` fixes the mode (409 for a change from the game). When a remote model service cannot be reached, the status message suggests the switch. `tests/offline.test.mjs` covers every service's address, the status, the switch and its limits, and that the Oracle's search reaches only `127.0.0.1:11434`. For no-AI mode it also covers the refused jobs with no model asked, the database rule, and that turning it off restores the no-internet switch.

## The debrief

*Switched off in play: the results screen now shows the round report (above). Its "How it was scored" tab includes the same measurements.*

After Cyclops, Sirens or Ithaca, the results screen shows **What the rival learned**:

- The game's own measurements: time in each lane, hazard failures, reaction time, missed notes by lane, arrows, block shots that cost you, questions to Athena.
- Every menu decision, and who made it.
- When the model gives one that passes the number check, the rival's account in its own voice.

## Explainability in the interface

**Since 2026-12-01 the AI's reasoning is shown only in the AI Lab.** In campaign, practice and demonstration rounds there is no AI Insights button, drawer, rival-intent line, F3 panel or cave forecast mark: only the in-world warnings (the cave's target ring, the wardens' glow, sounds) and the spoken commentary. An AI Lab run keeps all of it, opening on the expanded panel. The round report's *How the AI helped* tab is after the round and stays.

In AI Lab runs, `src/components/ai/ai-inspector.tsx` has three modes, cycled with F3:

| Mode | What it shows |
|---|---|
| Immersive | The game only |
| AI Insights | A compact panel, for the 3D encounters floating, for Sirens inside the sidebar: the current action and its short reason. Under each menu decision, who chose it. In play that is always *Game's pick*, since the model no longer decides. |
| AI Lab | The full pipeline: perception, memory, the scored candidate table, the decision with its chooser, the result, live metrics and the timeline |

The five briefing-planned encounters describe their tactic in the encounter sidebar and in the AI Lab.

The **AI Lab** screen on the main menu runs any encounter at any difficulty without touching the campaign. Its rivals play by the same rules as the campaign's. Its *Your last 5* tab shows each trial's five most recent rounds (kept in MongoDB, see `GAMEPLAY_DESIGN.md` "Adaptive pressure"), the pressure they set for the next round, and every tuning as written and under that pressure. Every figure it shows is recorded, never estimated:

- **Decision logs.** While a lab run plays, `LabRecorder` (`src/lib/ai/lab-trace.ts`) is shown every engine step. It keeps every decision the rival commits (the engine itself keeps only its newest 14), with the options and the score of each, the reason, the readings, the forecast when one was made, and the outcome when it arrives. It also samples the score and accumulates where the player was (lane time in the cave and at the strait, cells walked in the lotus garden; missed notes by lane for the Sirens, from the engine's own count). At the end it takes the engine's forecast counts (`predictions`, `predictionsCorrect`). Lotus, Aeolus, Circe and Calypso have no decision recorder, and the lab says so instead of inventing one.
- **Storage.** `src/lib/ai/lab-store.ts` keeps the last 30 runs and their traces, and the latency of real model calls, in `localStorage` (`farshore-lab-v2`). Latency comes from every commentary line spoken in a round, every live Oracle question answered, and *Measure now*, which times three commentary requests. Calls answered by the test service are not recorded.
- **Charts.** *Survival by round* and *Difficulty comparison* read the Oracle of Delphi's memory of rounds (`mode: "lab"` or `"voyage"`), which already records every finished round with its time, outcome, difficulty and the tactic the game chose. *Strategy distribution* counts those tactics and the actions in the decision logs.
- **Difficulty** tab: how each of the eight trials grows harder, stage by stage, on Easy, Medium and Hard. It lists all eight with a small climb line per difficulty, and for the chosen trial its three stages, what the player is told at each, one curve per tuning with the start and end values, and how recorded rounds went on each difficulty. The values are read from `src/lib/encounters/progression.ts`, the table the engines play by (Scylla's from her own `straitTuning`), so the chart is the game. See `GAMEPLAY_DESIGN.md` ("Progressive difficulty").
- `tests/lab-trace.test.mjs` checks the recorder against the real cave engine (one row per committed decision, in order), that it keeps more than the engine's 14, lane time against elapsed time, the store's bounds and its handling of bad data.

## The player model (`src/lib/ai/player-model.ts`)

Online behavioural statistics, not machine learning, and the interface says so:

- **Occupancy:** exponentially decayed dwell time per option, with a 9 s half-life.
- **Transitions:** a Laplace-smoothed transition matrix, used for the Markov forecast.
- **Reaction time:** measured from a locked telegraph to the player's answer.
- **Success and failure per option:** which lane or note the player defends worst. It is reported only after two samples.

These measurements feed the menus' features, the game's own option scores and the debrief.

## Choosing the model by measurement

`scripts/ai-eval.mjs` sends about 84 in-game requests, generated from seeded engine runs, through the game's real handlers:

- Antinous' menus
- Sirens' menus
- cave section plans
- debriefs
- Athena questions, including injection attempts

For each model it reports:

| Measure | Meaning |
|---|---|
| Valid | Share of requests answered with a reply the game accepted |
| Grounded | Share of accepted decisions whose reason needed no correction |
| Agreement | Share of decisions matching the game's own top option. This is not a quality score: a model may disagree for good reasons. |
| Refusals | Share of off-topic and injection questions Athena refused |
| Answered | Share of real questions Athena answered |
| Debriefs | Share of debriefs that passed the number check |
| Latency | Median and 95th-percentile seconds per request |

Results are saved in `docs/ai-eval/`. See [the results](ai-eval/README.md).

The normal setup is the model-server notebook. It is the same file in `colab/` and `kaggle/`, and runs on Colab (GPU T4) or Kaggle (GPU T4 ×2). Its default *Standard* preset serves the same models on both, so either host can stand in for the other:

| Job | Setting | Standard preset |
|---|---|---|
| The main model (and the switched-off decisions) | `FARSHORE_MODEL_NAME` | `qwen3.5:9b` |
| Live commentary, taunt and recap | `FARSHORE_COMMENTARY_MODEL` | `qwen3.5:4b` |
| The Oracle's questions | `FARSHORE_ORACLE_MODEL` | `qwen3.5:9b` |
| Pythia | `FARSHORE_PYTHIA_MODEL` | the Oracle's model |
| The Oracle's passage search | `FARSHORE_EMBED_MODEL` | `embeddinggemma:300m` |
| The shortlist's rerank | `FARSHORE_RERANK_MODEL` | `BAAI/bge-reranker-v2-m3` on Kaggle; off on Colab |

**Why these (2026-12-01).** Everything must fit Colab's single 15 GB T4, where Standard takes about 13 GB:
- Qwen3.5 9B is the strongest model that fits there beside the commentary model and the embedder.
- Qwen3.6 comes only at 27B and 35B (17 to 24 GB), and Gemma 4's 26B needs 16 to 19 GB.
- gpt-oss-20b (14 GB) cannot turn its reasoning fully off.
- Gemma 4 12B fits but is slower; it is a preset.

On Kaggle each Standard model sits whole on one GPU. That should answer faster than the former default, Qwen3.5 27B split across both T4s, though neither has been timed.

EmbeddingGemma is the embedder on every preset. The game caches the library's index per embedding model, so a switch of host or preset indexes nothing again.

The reranker runs in the gateway with PyTorch. Its `auto` setting serves it only where a GPU keeps about 2 GB once the models are loaded, checked by estimate (step 3) and again with `nvidia-smi` (step 5): on Kaggle's two T4s or a P100, not on Colab's one. Without it, the game keeps the shortlist in its search order.

The other presets are Gemma 4 12B, the measured `gemma3:12b` with `qwen3:4b-instruct`, Fast, and two Power presets (`qwen3.5:27b`, or `qwen3.5:35b` for every chat job) that need Kaggle's two GPUs. Model sizes come from the published tags. Standard's speed and accuracy have not yet been measured with `scripts/ai-eval.mjs` or `scripts/rag-eval.mjs`.

The voice is the game server's own Kokoro. The notebook serves Kokoro only when turned on, and only from Colab (see [How it is hosted](#how-it-is-hosted)).

The notebook turns thinking off at its gateway (`reasoning_effort: "none"`), because the game's requests have short time limits. Before printing the `.env` lines, its self-test sends each job a request shaped like the game's: a decision, a line, an Oracle question checked for a verbatim quote, a passage ranking, the rerank where served, and a voice line where served. `tests/model-server-notebook.test.mjs` checks that the two copies are identical and saved without outputs, and that Standard fits one T4 with the reranker left out.

## Testing it

- `tests/decisions.test.mjs`:
  - menus keep their promises on every tier
  - a stale or off-menu answer is ignored
  - a late model means the game's labelled pick
  - the schema enum and the grounding check work
  - the director and the debrief behave correctly
  - the Sirens' and the cave's fairness hold under any pick
- `tests/athena.test.mjs`: precision by difficulty, the question limit, grounding, refusals.
- `tests/plans.test.mjs`: every plan changes play in every encounter.
- `tests/cave-runner.test.mjs`, `tests/mythic.test.mjs`: the engines, including the cave's invariant checker across thousands of situations.
- The mock AI service (`/api/ai-mock?mode=…`) drives every AI state with no model: answers, waits, failures and rejections.

## Not built, or not wired

- Lotus, Aeolus, Calypso and Circe have no separate explainable controller. Those encounters run their engines' own logic, shaped by the game's briefing tactic (`gamePlan`).
- No language model plays any trial. The only model that acts in play is the trained Lotus policy, in the two exhibitions.
- The palace battle that would follow Ithaca's archery contest is not built.
