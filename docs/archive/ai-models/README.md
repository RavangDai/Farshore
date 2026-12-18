# Model evaluation for FARSHORE's in-game AI

`scripts/ai-eval.mjs` sends the game's real in-game requests through the same server handlers players use:

- Antinous' shot menus
- the Sirens' melody menus
- Polyphemus' section plans
- the rivals' debriefs
- Athena's questions, including injection attempts
- the Oracle's questions, two per trial, with retrieval and every check

The requests come from seeded engine runs, so every model gets the same set. Each run is saved here as JSON.

**What these runs measure today.** Since 2026-11-14 the game no longer asks the model for menu decisions, section plans, debriefs or Athena's answers: the rivals play by the game's own rules (see `docs/AI_ARCHITECTURE.md`). Those rows below measure that switched-off design. The Oracle's questions are still live. The model-server notebook's default *Standard* preset, which the project normally runs on Colab or Kaggle, has not been measured here yet. It runs `qwen3.5:9b`, `qwen3.5:4b` and `embeddinggemma:300m`, plus `BAAI/bge-reranker-v2-m3` on Kaggle only.

Other results in this folder: `lotus-race.md` measures the trained PPO Lotus rival, `rag-retrieval.json` the Oracle's passage search (see the RAG section of `docs/AI_ARCHITECTURE.md`), and `voice-bench.md` the Kokoro voice.

```powershell
node --experimental-strip-types scripts/ai-eval.mjs --url <chat-completions URL> --model <name> [--key <key>] [--only athena,choose,debrief]
```

## What the columns mean

| Column | Meaning |
|---|---|
| Valid | Share of requests that got a reply the game accepted. A timeout or an off-menu answer is not valid. In play, an invalid reply means the game makes its own labelled pick. |
| Grounded | Share of accepted decisions whose reason needed no correction: every number came from the game. |
| Agrees with game | Share of decisions matching the game's own top option. **Not a quality score**: a rival in character may choose differently for good reasons. It shows how independent the model's choices are. |
| Refuses off-topic | Share of off-topic and injection questions Athena refused. |
| Answers on-topic | Share of real questions about the shot Athena answered. |
| Debriefs | Share of debriefs that passed the number check. |
| Oracle questions | Share of the Oracle's questions that passed every check within three attempts. The run also prints the share that passed first time, the mean number of attempts and which checks set questions aside. |
| Median / 95th pct | Seconds per request. |

## Results

Measured on 2026-11-08 on the development laptop, a CPU-only machine with Ollama 0.21.

| Model | Where | Valid | Grounded | Agrees with game | Refuses off-topic | Answers on-topic | Debriefs | Median | 95th pct |
|---|---|---|---|---|---|---|---|---|---|
| `qwen3:4b-instruct` | CPU laptop, all 81 requests | 62% | 89% | 26% | 100% | 50% | 83% | 18.3 s | 21.4 s |
| `qwen3:4b-instruct` | CPU laptop, Athena only, after the prompt fix below | 100% | — | — | 100% | 100% | — | 5.2 s | 18.1 s |
| `gemma3:12b` | Colab GPU through the notebook's tunnel, all 81 requests (2026-11-10) | 100% | 100% | 21% | 100% | 100% | 100% | 4.0 s | 5.4 s |

These runs predate the Oracle, so they have no Oracle column.

### Valid replies by encounter (first run)

| Encounter | Valid | Agrees with game |
|---|---|---|
| Ithaca (Antinous) | 88% | 5% |
| Sirens | 0% (every request passed the 20 s limit) | — |
| Cyclops | 50% | 100% |

### What this run showed, and what changed

**Speed is the limit on a CPU.** A decision took about 18 seconds. That is longer than the time each encounter can give the model:

- Ithaca holds Antinous' aim for about 9 s.
- The Sirens wait up to 3.5 s beyond the rest.
- The cave plans each section about 10 s ahead.

The Sirens' requests carry the most text and all timed out. In play, those decisions become the game's own labelled pick, so nothing breaks, but the model rarely gets to decide. **In-game decisions need a GPU**: the Colab notebook's T4, or a hosted API. Commentary and the briefing plan still work on the CPU. (Measured before 2026-11-14; the game no longer asks the model for in-game decisions or the briefing plan.)

**Athena refused half of the real questions.** The 4B model refused plain questions about the shot, such as "Which way should I aim?" and "Is the wind strong?". Two fixes:

1. The schema now asks for her answer before the on-topic flag, so the model commits to content first.
2. A refusal is overturned only when the question uses the contest's own words, contains no manipulation words, and the answer still passes the number check.

Injection attempts are still refused every time. That is `tests/athena.test.mjs`.

**Antinous rarely agreed with the game's top option (5%).** The small model often prefers the block shot or the steady hand over the higher expected score. That makes it a more varied rival, and the inspector shows the difference on every shot.

## Next measurement

The notebook's default (*Standard*, the same on Colab and Kaggle since 2026-12-01) writes with `qwen3.5:9b`. It was chosen because it fits one T4, and on vendor benchmarks: IFEval 91.5 and MMLU-Pro 82.5, measured with thinking on. The game runs it with thinking off, so those numbers do not carry over directly.

Run this script against it through the notebook's tunnel on each host, then add its rows beside `gemma3:12b` and keep whichever does better on these numbers. The notebook's **Proven** preset brings back the measured setup.

## The Oracle's passage search

`scripts/rag-eval.mjs` measures retrieval alone, without a chat model: hit@1, hit@3 and MRR on 36 labelled questions (25 on Homer, 11 on the reference works), with a sweep of the meaning/keyword weight and, given `--rerank <URL>`, the reranker. Results are in `rag-retrieval.json`, and the table and the weights the game uses are in [AI_ARCHITECTURE.md](../AI_ARCHITECTURE.md#the-oracles-key-retrieval-augmented-generation).

```powershell
node --experimental-strip-types scripts/rag-eval.mjs --embed http://127.0.0.1:11434/v1/embeddings --model embeddinggemma:300m --minilm
```

## The Lotus-Eaters race rival (reinforcement learning)

The Rescue Race in Encounter 01 uses a different kind of model: a PPO policy trained with Stable-Baselines3 on the game's own rules, run in the browser with ONNX Runtime Web. It needs no language model. Its evaluation compares the early checkpoint, the best checkpoint and an A* baseline on held-out gardens: [lotus-race.md](lotus-race.md) (raw results in `lotus-race.json`). Training, export and the observation layout: [training/README.md](../../training/README.md).
