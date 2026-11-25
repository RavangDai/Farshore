# FARSHORE: how the AI works

This document explains every place FARSHORE uses AI, what a pretrained model does and what it never does, and how a player (or a professor) can see it. It describes the code as it stands; where something is not built, or built but switched off, it says so.

## In one minute

**A pretrained language model does three jobs: it asks the Oracle's question, it voices the commentary, and it speaks as Pythia in the Oracle of Delphi. The game does everything else.**

1. **The Oracle's Key (retrieval-augmented generation).** Before a campaign round, the model writes a four-option question from a passage of Homer's *Odyssey* that the game retrieved. The server checks it against a verbatim quote before the player sees it. Answering it opens the trial.
2. **Live commentary.** During play the game spots each moment that matters (a sailor brought home, a boulder dodged, Antinous threading ten axes) and hands the model what happened, in the engine's own words, with the score. The model writes one spoken line as the bard or as the rival. Kokoro-82M speaks it.

3. **The Oracle of Delphi.** Between trials the player can talk with Pythia. She answers from telemetry the game recorded, one checked sentence at a time, and gives prophecies whose fate the game decides by fixed rules ([below](#the-oracle-of-delphi)).

Around those jobs, the model also writes the rival's opening taunt and the closing recap on the results screen. Both are commentary lines written from the game's facts.

The rivals themselves play by the game's rules:

- **Before the round,** the game chooses the rival's tactic from the player's last two attempts. It picks the gentler tactic after two losses in a row and the sharper one otherwise. The Sirens lean on the lane the player misses most. The briefing says which tactic was chosen and why.
- **During play,** Antinous, the Sirens and Polyphemus weigh a menu of fair, measured options and play the best-scored one.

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
| The Oracle's Key | Pretrained LLM + retrieval (BM25 and EmbeddingGemma) | Before a campaign round | A four-option question from a retrieved passage, checked against a verbatim quote | `server/oracle/`, `src/components/menu/oracle-key.tsx` |
| Commentary | Pretrained LLM | The briefing taunt, during play, the closing recap | One spoken sentence from the bard or the rival, about the event it is handed | `server/commentary.ts`, `src/lib/arcade/commentary.ts` |
| Voice | Pretrained TTS (Kokoro-82M; browser speech as fallback) | Whenever a line is spoken | How each line sounds | `server/voice.ts`, `src/lib/arcade/rivals.ts` |
| Rival tactic | Game rules | At the briefing | One of two adaptive tactics, from the last two attempts | `gamePlan` in `src/lib/arcade/arcade.ts` |
| Opponent mechanics | Hand-written algorithms | Every tick | Option menus scored by the engine, physics, timing, aim error, fairness vetoes, scoring | `src/lib/encounters/*.ts`, `src/lib/ai/*.ts` |
| Round report | Game records | After the round | The events, the lines said about them, the stats and the AI's part | `src/lib/arcade/report.ts`, `src/components/play/round-report.tsx` |
| Lotus rescue race | Trained PPO policy (ONNX) | The exhibition race | The rival's moves on its own board | `src/lib/ai/lotus-onnx.ts` |

Every encounter needs a reachable model to start (`GET /api/arcade`), because the Oracle and the commentary need it; there is no model-free play.

**Built but switched off in play (2026-11-14).** Earlier versions had the model choose each rival's plan at the briefing (`POST /api/arcade`), pick in-game moves from the engine's menus (`/api/decide`, `DecisionDirector`), write the rival's debrief, and answer questions as Athena (`/api/athena`). That code and its tests remain, and `scripts/ai-eval.mjs` still measures it, but the game no longer calls it. The sections below on menus, the cave's doctrines, Ithaca's options and Athena describe that machinery. The menus and doctrines still drive the rivals, settled by the engine's own scores.

## How a commentary line is made

1. **Detect.** `detectMoment` compares the engine's state before and after each step and names the most important change: a finish, a hit, the encounter's own milestone (a rescue, a sheep, a new cave section, an arrow's axe count, the rival's shot or chain), a miss, a streak, a progress mark.
2. **Describe.** The moment carries what happened, usually the engine's own feedback sentence ("2 of 3 sailors safe aboard."), or a sentence built from its numbers ("Odysseus' arrow 3 threads 9 of 12 axes. Odysseus 21, Antinous 24.").
3. **Pace.** `CommentaryDirector` keeps one request in flight and a gap between lines. The most important pending moment wins, and a line that would arrive too late to match the action is dropped.
4. **Write.** The system prompt is fixed per encounter, so a local model keeps it cached. It sets out the setting, the task, both voices and one example line of each voice's tone. The request names the voice, the moment, *what happened*, and the facts. The model answers in a JSON schema with one field, `line`.
5. **Record.** Each line keeps the game time of its moment and its latency, and the results screen's Moments tab shows it beside its event.

## Encounter by encounter

*The table below describes the model-decision design that is now switched off. In play, the rival's own rules settle every "what the model decides" cell, from the same menus.*

| Encounter | What the model decides | When | What the game still decides |
|---|---|---|---|
| **Cyclops' Cave** | The briefing plan sets the first section's doctrine; the model then picks the doctrine for the collapsing hall and for the run to daylight | ~70% through each section | Every throw's lane (scored by the doctrine), its warning time, the escape-lane vetoes, every wave's fairness |
| **Sirens' Passage** | Which of the best fair melodies to sing next | During each rest between melodies | Tempo bounds, reply windows measured against the player's pace, the 50% cap on the player's weakest lane, scoring |
| **Palace of Ithaca** | Each of Antinous' five shots: full draught, steady half allowance, a showy half-draw, or a block shot at a named axe | While the player's arrow flies | Flight physics, his seeded aim error, the block cap, scoring |
| Lotus-Eaters | Plan: *pincer* (second guardian cuts you off) or *undertow* (it takes the junction ahead or the path home) | Briefing | Pathfinding, step times, detection, a 4-step limit on holding one spot |
| Aeolus | Plan: *pincer* (wider gate swings) or *undertow* (counter-gusts that answer your lift rhythm) | Briefing | Gate gaps, collision, gust bounds |
| Circe | Plan: *chain* (spend curses at once) or *hoard* (bank them until your board is crowded) | Briefing | Two-ply potion search, drop timing |
| Scylla & Charybdis | Plan: *pincer* or *undertow* (how hard the whirlpool pulls during strikes) | Briefing | Head timing, paddle size, telegraphs |
| Calypso | Plan: *pincer* (storm watch: more frequent strikes where you stand) or *undertow* (strikes where the current will carry you) | Briefing | A verified safe hop for every strike |

`tests/plans.test.mjs` proves each pair of plans changes play in every encounter.

## The pattern: the model picks, the game referees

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

## Cyclops' Cave in detail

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

## Sirens' Passage in detail

The reviewed composition controller (`src/lib/ai/sirens.ts`) is now wired in. `evaluateSirens` scores every melody shape: staircase, mirror, pedal, syncopated, the weakness weave, the fairness floor, and a repeat. `sirensMenu` offers the model the best fair ones (up to four), each with:

- its notes and tempo
- its share on the player's weakest lane
- the forecast misses
- its complexity
- how much it changes from the last melody

`commitSirens` sings the pick. The model's reason leads in the record; the game's promise always follows it ("Sung at 553 ms per note: 2.5 s of listening, then a 5.2 s reply window, which admits 12 taps against the 4 asked").

The four invariants hold for everything on the menu:

- tempo between 440 and 900 ms
- 3 to 6 notes
- a reply window that admits every note at the player's measured pace
- never more than half a melody on their weakest lane

The plan leans the scores: *swell* favours the weave, *echo* favours melodies with rests.

The Sirens' line appears on screen but is never spoken, because the ear belongs to the melody.

## Palace of Ithaca in detail

When the player looses, `bowMenu` (`src/lib/ai/antinous.ts`) measures Antinous' options with the hall's own `archeryShot` and `bestAim`, passed in so there is one copy of the physics. Each option is flown 40 times, using the tier's real execution error, from a private seed that never disturbs the contest's own random stream.

| Option | Offered | Trade-off |
|---|---|---|
| Read the full draught | Always (except under the *Unsteady suitor* plan) | Best aim, full error |
| Steady hand, half the draught | Always | Tighter hand (70% error), half the wind allowance: better in light draughts, worse in strong ones |
| Showy half-draw | Only when he leads by 3 or more | Lower expected score, wider spread: pride |
| Lodge an arrow in axe *k* | Medium (1 target) and Hard (2), never on the last arrow | His own count capped at 6. The opening *k* is narrowed for the player's next arrow, and only offered when replaying the player's last line shows it would cost them an axe |

The moment a block shot is chosen, the hall announces the axe ("Antinous eyes axe 6…"), before the arrow lodges. After the player's next arrow, the block is judged honestly: the same arrow is flown again through an open axe, and the runtime records whether the block actually cost them anything.

## Athena's counsel (Ithaca)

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

Before a campaign encounter starts, the Oracle asks one multiple-choice question about the trial's episode of the *Odyssey*; the right answer opens the encounter. The question is written fresh each time by retrieval-augmented generation, and the briefing prefetches it while the player reads. Practice, retries, the AI Lab and the Lotus race skip it, and Settings → *The Oracle's key* turns it off.

**Knowledge base.** Books V, IX, X, XII and XXI of Samuel Butler's public-domain translation (Project Gutenberg eBook 1727), the books behind the eight trials, are split into 220 passages of 80–160 words by `scripts/build-oracle-corpus.mjs` (output: `server/oracle/corpus-data.ts`). The Gutenberg header, footer and footnote markers are removed, and names are given in the Greek forms the game uses (Ulysses → Odysseus, Jove → Zeus, …), so a quoted passage matches the question. The game's own Homer summaries for each trial (`chapterLore`, each trial's `homer` line) are added: 236 passages in all.

**Retrieve** (`server/oracle/retrieval.ts`). Each trial has a handful of topic queries; one is drawn at random. Every passage of the trial's book and notes is scored two ways:

- **By meaning:** the cosine similarity of embeddings from an OpenAI-compatible `/v1/embeddings` service (`server/oracle/config.ts`). By default this is EmbeddingGemma (`embeddinggemma:300m`) at the chat model's own address, which Ollama and the Colab notebook both serve. Each model gets the retrieval prompts it was trained with: for EmbeddingGemma, `task: search result | query: …` for the question and `title: none | text: …` for passages.
- **By words:** BM25.

For EmbeddingGemma the combined score is 0.8 × meaning + 0.2 × words (0.7/0.3 for other models). The best six are kept and two are drawn from them by score, so the question changes each time.

The passage index is built once per embedding model and cached in `.cache/oracle`. That takes about 2 s on the Colab GPU and about a minute on this laptop's processor, and the game starts it in the background when it first checks the model. Without an embedding service, or if it stops answering mid-session, retrieval uses BM25 alone, says so in the inspector, and tries the service again a minute later.

**Generate** (`server/oracle/oracle.ts`). The connected model gets only the two passages (P1, P2) and a strict JSON schema: question, four options, the answer's index, the source passage, a verbatim evidence quote and a one-line explanation, plus the player's last few questions to avoid.

**Verify.** The server never shows a question it has not checked: four distinct options; a real question under 200 characters; a source among the retrieved passages; evidence found verbatim (after normalising case and punctuation) in that passage; the answer's words present in the evidence or passage; the answer not given away in the question; not a question asked recently; and no wrong option meaning the same as the answer (cosine below 0.85, measured with all-MiniLM-L6-v2 in the game server, on which that threshold was calibrated; skipped if it cannot load). A failure sends the model back to freshly sampled passages, up to three attempts; each rejected attempt and its reasons are kept.

**Shuffle.** The server shuffles the options; the model's order is never shown. The answer index travels with the question, since this is a learning gate, not an anti-cheat measure.

**Shown to the player.** After answering: the verdict, the explanation, the quoted evidence with its book and passage, and the whole passage with the quote marked. *How the Oracle chose this question* lays out the four steps: the query and the ranked passages with their meaning, word and combined scores; the model, its time and any rejected attempts; every check with its detail; and the shuffle.

**Choosing the embedder, measured.** `scripts/rag-eval.mjs` asks 25 paraphrased questions, such as "What false name did Odysseus give the giant?", each labelled by a phrase that only its answering passages contain. It ranks each trial's pool the way the game does. Results (2026-11-12, `docs/ai-eval/rag-retrieval.json`):

| Retrieval | Hit@1 | Hit@3 | MRR |
|---|---|---|---|
| BM25 alone | 60% | 80% | 0.718 |
| all-MiniLM-L6-v2 alone | 20% | 68% | 0.453 |
| all-MiniLM-L6-v2 + BM25 (0.7/0.3, the first version) | 44% | 76% | 0.629 |
| EmbeddingGemma alone | 60% | 92% | 0.743 |
| **EmbeddingGemma + BM25 (0.8/0.2, the game)** | **68%** | **88%** | **0.774** |

MiniLM made keyword search worse; EmbeddingGemma with its task prompts makes it better. Without the prompts EmbeddingGemma alone found the right passage first 40% of the time. `qwen3-embedding:0.6b` reached MRR 0.747 in the hybrid, but took six times as long to index on a processor. Twenty-five questions is a small set, so these are coarse numbers; the weights 0.8 and 0.9 tie on hit@1 and hit@3.

**Measured** on this laptop's processor with `qwen3:4b-instruct` through Ollama: retrieval takes a fraction of a second once the index is built; writing a question takes 15–50 s, and some questions need a second attempt, so a question can take about a minute. On a GPU (the Colab notebook) it takes a few seconds. Known limit: a wrong option that is true in other words can still pass, e.g. "A plant that makes men forget their home" beside "Lotus flowers that cause forgetfulness" scores only 0.46 similar.

**Test mode.** With the mock AI service, retrieval is real but no model is asked: the question blanks one word of a line from the top passage and passes the same checks. `tests/oracle.test.mjs` covers the corpus, BM25, hybrid ranking, the keyword fallback, every check, the shuffle, retries and typed errors, using a stub embedder and a stand-in model. They also cover the embedding service: the default address, each model's prompts and weights, batching with the key, and the fallback when the service stops mid-session.

## The Oracle of Delphi

The temple on the voyage map (also in the main menu and on every result screen) is where a player talks with **Pythia**. She is the connected language model, speaking only from what the game recorded. The code is in `src/lib/delphi/`, `server/delphi/` and `src/components/delphi/`.

### From a round to an answer

1. **Telemetry** (`telemetry.ts`). A `TrialRecorder` watches each round from outside, comparing the engine's state before and after every step. The engines are unchanged. It measures what each encounter really has: lane shares, hits by named cause and place, jumps, slides and reaction time in the cave; route efficiency against the shortest path, rescues, areas walked and catches in the lotus garden; lifts and height for Aeolus; margins, curses and chains for Circe; missed notes by lane and reply pace for the Sirens; shield bands and rowing at the strait; falls and lightning on the raft; axes, draw and margin at Ithaca. Rounds left unfinished, practice, AI Lab runs, the rescue race and the hunt are recorded apart, and never enter the averages. A number a round did not produce is absent, not zero.
2. **Analysis** (`analysis.ts`). Arithmetic over those records: averages, habits, the commonest cause and place of a setback, what has changed since the last visit, and **counsel** written by the game from its own rules for what really went wrong.
3. **Context** (`context.ts`). A question is matched to a trial (by name, or by meaning: "why did I lose" is the last trial lost), and the facts about it are gathered, with the voyage, the eight trials in a line each, changes, earlier prophecies and earlier counsel. This is everything the model is told. It never includes an email address or account id.
4. **Pythia** (`server/delphi/pythia.ts`). `POST /api/delphi` streams newline-delimited JSON: real stages, then one sentence at a time. The prompt puts the steadiest facts first, so a local server keeps them cached: with `qwen3:4b-instruct` on a laptop processor the first answer begins in 20 to 50 s, and a follow-up about the same trial in about 4 s. A service that only answers whole replies (the Colab gateway) is detected and used that way.

### What she may say

Every sentence is checked before the player sees it (`grounding.ts`), and set aside and counted if it fails:

- a number, in digits or words, that the record does not hold;
- a real figure said of the wrong thing ("62% in the left lane" when 62% is the way to daylight);
- a comparison the record never made ("twice as long");
- a trial claimed as won that the save does not show, or as never met that it does.

If nothing survives, the model is asked once more and told why; after that she falls silent and the player can ask again. **Vision source**, under an answer, lists the recorded facts it drew on, word for word as the game wrote them, and how many sentences were set aside. These checks are strict, not perfect: they cannot catch an invented image or a vague misreading that states no figure and claims no victory.

### Prophecies

A prophecy is one structured reply. The game offers up to six **signs** written from the player's own figures ("Hold the left lane for half your run or more, and you are struck at least twice"), and its own counsel; the model picks a sign, the facts it read, a piece of counsel, and writes the title and the prophecy itself. The game alone decides what becomes of it (`prophecy.ts`): the first later voyage round that tests the sign settles it as **Fulfilled** or **Unfulfilled**; no sign, or a condition that never arises in its window, is **Unproven**; otherwise it is **Awaiting trial**. A settled verdict never changes.

### Memory

`OracleMemory` keeps rounds, conversations, prophecies, verdicts, voyages, visits and preferences under the player's own key. For an account they are also saved through `/api/delphi/memory` into the `oracleMemory` collection: one small entry each, written once, always queried by the signed-in player's id, so devices merge by union and a repeated save is harmless. The journal's *What the Oracle remembers* forgets conversations, or everything.

### Without a model

Nothing is scripted in her place. With no model the temple, the journal and the player's own recorded facts (shown plainly, not as speech) stay available, with a check-again button and the AI settings. In test mode every answer and card says that no model wrote it.

**Voice.** Pythia speaks with Kokoro's `af_nicole` in the game's airy reverb (or the browser's voice), one sentence at a time with film subtitles; she can be muted, stopped and replayed. Questions can be dictated where the browser has speech recognition; the microphone is only asked for when its button is pressed.

**Tests.** `tests/delphi-telemetry.test.mjs` drives the real engines and checks each figure against them; `tests/delphi-oracle.test.mjs` covers the analysis, focus, signs, verdicts and memory; `tests/delphi-server.test.mjs` covers the checks, streaming, the whole-reply fallback, every failure and the API; `tests/delphi-database.test.mjs` proves isolation between players on a real MongoDB.

## The debrief

*Switched off in play: the results screen now shows the round report (above). Its "How it was scored" tab includes the same measurements.*

After Cyclops, Sirens or Ithaca, the results screen shows **What the rival learned**:

- The game's own measurements: time in each lane, hazard failures, reaction time, missed notes by lane, arrows, block shots that cost you, questions to Athena.
- Every menu decision, and who made it.
- When the model gives one that passes the number check, the rival's account in its own voice.

## Explainability in the interface

`src/components/ai/ai-inspector.tsx` has three modes, cycled with F3:

| Mode | What it shows |
|---|---|
| Immersive | The game only |
| AI Insights | A compact panel, for the 3D encounters floating, for Sirens inside the sidebar: the current action and its short reason. While a model is deciding, the menu it is choosing from. Under each decision, *Model's pick · model · latency* and whether it matched the game's own top option. |
| AI Lab | The full pipeline: perception, memory, the scored candidate table (the model's pick and the game's top option are tagged), the decision with its chooser, the result, live metrics including **model–game agreement**, and the timeline |

The five briefing-planned encounters describe their plan in the encounter sidebar and in the AI Lab.

The **AI Lab** screen on the main menu runs any encounter at any difficulty without touching the campaign. Model decisions there run at temperature 0, so seeded comparisons are as repeatable as a language model allows.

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

The Colab notebook (`colab/farshore_model_server.ipynb`) serves a model for each job:

| Job | Setting | Default preset |
|---|---|---|
| Decisions, Athena and debriefs | `FARSHORE_MODEL_NAME` | `qwen3.5:9b` |
| Live commentary | `FARSHORE_COMMENTARY_MODEL` | `qwen3.5:4b` |
| The Oracle's questions | `FARSHORE_ORACLE_MODEL` | the planner |
| Pythia | `FARSHORE_PYTHIA_MODEL` | the planner |
| The Oracle's passage search | `FARSHORE_EMBED_MODEL` | `embeddinggemma:300m` |

The notebook turns thinking off at its gateway (`reasoning_effort: "none"`), because the game's requests have short time limits. Its other presets are Gemma 4 12B, the measured `gemma3:12b` with `qwen3:4b-instruct`, Fast and Max. Before printing the `.env` lines, its self-test sends each job a request shaped like the game's: a decision, a line, an Oracle question checked for a verbatim quote, a passage ranking and a voice line.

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

- Lotus, Aeolus, Calypso, Circe and Scylla have no separate explainable controller. Those encounters run their engines' own logic, shaped by the model's briefing plan.
- The palace battle that would follow Ithaca's archery contest is not built.
