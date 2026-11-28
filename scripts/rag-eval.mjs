// Measures the Oracle's retrieval: does the passage search find the passage
// that answers a question? 25 paraphrased questions about Homer and 11 about
// the reference works, each labelled by a phrase only its answering passages
// contain, ranked within the trial's own pool the way the game ranks them
// (server/oracle/retrieval.ts), each passage headed with its work and section.
//
//   node --experimental-strip-types scripts/rag-eval.mjs [--embed <embeddings URL>] [--model <name>[,<name>...]] [--rerank <rerank URL> --rerank-model <name>] [--key <key>] [--minilm] [--out docs/ai-eval]
//
//   --embed   an OpenAI-compatible /v1/embeddings URL: the Kaggle or Colab gateway
//             (https://<tunnel>/v1/embeddings) or Ollama (http://127.0.0.1:11434/v1/embeddings)
//   --model   embedding models on that service (default embeddinggemma:300m)
//   --rerank  a /v1/rerank URL (the Kaggle gateway); the shortlist of 16 from the
//             game's hybrid setting is reordered by it, as in the game
//   --minilm  also measure all-MiniLM-L6-v2 in this process (the Oracle's first embedder)
//
// BM25 alone is always measured. For each embedder it reports meaning alone,
// the hybrid at the weight the game uses for it, and the best weight found.
//   hit@1, hit@3  share of questions whose answering passage ranks first, or in the top three
//   MRR           mean reciprocal rank of the first answering passage
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PASSAGES, bm25, candidatesFor, cosine, embedPrompt, headerOf, remoteEmbedder, weightsFor } from "../server/oracle/retrieval.ts";
import { remoteReranker } from "../server/oracle/rerank.ts";

const arg = name => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const embedUrl = arg("embed"), models = (arg("model") || "embeddinggemma:300m").split(","), key = arg("key") ?? "", out = arg("out") || "docs/ai-eval";
const rerankUrl = arg("rerank"), rerankModel = arg("rerank-model") || "BAAI/bge-reranker-v2-m3";

export const QUERIES = [
  ["lotus", "What food made the scouts lose all wish to go home?", /who live on a food that comes from a kind of flower|left off caring about home/],
  ["lotus", "How did Odysseus get the men who ate the fruit back on board?", /under the benches|forced them back|tied them/i],
  ["cyclops", "What false name did Odysseus give the giant?", /Noman/],
  ["cyclops", "How did the Greeks get out of the cave past the blind giant?", /under the|belly|fleece/],
  ["cyclops", "What did Odysseus use to put out the giant's eye?", /stake|olive wood|sharpened/i],
  ["cyclops", "What drink did Odysseus give the giant to make him drunk?", /wine/],
  ["aeolus", "What gift did the keeper of the winds give Odysseus for his voyage?", /silver thread|ox hide|sack|bag/i],
  ["aeolus", "Why were the ships blown back to the windy island?", /untied|opened the|bag/i],
  ["aeolus", "How did the king of the winds receive them when they came back?", /begone|abhorred|hated|go away/i],
  ["circe", "What did the goddess turn the crew into?", /pigs|swine|hogs/i],
  ["circe", "Which plant protected Odysseus from the goddess's drugs?", /moly/i],
  ["circe", "Who escaped and ran back to tell Odysseus what happened at the house?", /Eurylochus/],
  ["sirens", "How did the crew avoid hearing the deadly singing?", /wax/i],
  ["sirens", "Why was Odysseus tied up as they sailed past?", /mast/i],
  ["sirens", "What lies around the singers in their meadow?", /bones|skin/i],
  ["scylla", "How many heads does the monster in the cliff have?", /six heads/i],
  ["scylla", "What does the whirlpool do three times a day?", /three times|sucks|vomits/i],
  ["scylla", "What did Odysseus cling to above the whirlpool?", /fig tree/i],
  ["calypso", "Who brought the gods' order to release Odysseus from the goddess's island?", /Hermes|Argicide|messenger/],
  ["calypso", "What did Odysseus build to leave the island?", /raft/i],
  ["calypso", "Who gave Odysseus a veil to save him from drowning?", /veil|Ino/],
  ["bow", "What test did Penelope set for the suitors?", /axes/i],
  ["bow", "Who failed first to bend the weapon?", /Leiodes|Leodes/],
  ["bow", "Who put the string on the bow in the end?", /strung|string the bow|stringing/i],
  ["bow", "Who did Odysseus reveal himself to before the contest?", /scar|Eumaeus|Philoetius/],
  // Answered by the reference works (Wikipedia, Bulfinch), not by Homer.
  ["lotus", "Which island off Tunisia has been named as the land of the lotus-eaters?", /Djerba/, "reference"],
  ["lotus", "Which Victorian poet wrote about mariners who ate the lotus and would not go home?", /Tennyson/, "reference"],
  ["cyclops", "Which of the giant one-eyed smiths made the thunderbolt for Zeus?", /Brontes|Steropes|Arges/, "reference"],
  ["cyclops", "Which sea-nymph did the Cyclops love in the later poets?", /Galatea/, "reference"],
  ["aeolus", "Who was the father of the keeper of the winds?", /Hippotes/, "reference"],
  ["circe", "Which real plant have scholars proposed as the magic herb?", /snowdrop|Galanthus/i, "reference"],
  ["sirens", "Which singer on the Argo drowned out the deadly song with his lyre?", /Orpheus/, "reference"],
  ["scylla", "Which sea-god loved the nymph before she was turned into a monster?", /Glaucus/, "reference"],
  ["calypso", "Which Titan was the nymph of Ogygia's father in Homer?", /Atlas/, "reference"],
  ["calypso", "Which goddess was Ino after she leapt into the sea?", /Leucothea/, "reference"],
  ["bow", "Who was the father of Odysseus' wife?", /Icarius/, "reference"],
];

const missing = QUERIES.filter(([trial, , re]) => !candidatesFor(trial).some(p => re.test(p.text)));
if (missing.length) { console.error("These questions have no answering passage in their pool:", missing.map(q => q[1])); process.exit(1); }

const rankOf = (scored, re) => scored.sort((a, b) => b.s - a.s).findIndex(x => re.test(x.p.text)) + 1;
const score = ranks => {
  const n = ranks.length, hit = k => ranks.filter(r => r <= k).length / n;
  return { hit1: +hit(1).toFixed(3), hit3: +hit(3).toFixed(3), mrr: +(ranks.reduce((s, r) => s + 1 / r, 0) / n).toFixed(3) };
};
const keywordRanks = QUERIES.map(([trial, q, re]) => rankOf(candidatesFor(trial).map(p => ({ p, s: bm25(q, p) })), re));
const hybridScores = (index, queries, w) => QUERIES.map(([trial, q], i) => {
  const pool = candidatesFor(trial), kw = new Map(pool.map(p => [p.id, bm25(q, p)])), top = Math.max(1e-9, ...kw.values());
  return pool.map(p => ({ p, s: w * cosine(queries[i], index.get(p.id)) + (1 - w) * kw.get(p.id) / top }));
});
const hybridRanks = (index, queries, w) => hybridScores(index, queries, w).map((scored, i) => rankOf(scored, QUERIES[i][2]));
/** Homer's questions and the reference works' questions apart, then together. */
const split = ranks => ({ ...score(ranks), homer: score(ranks.filter((_, i) => !QUERIES[i][3])).mrr, reference: score(ranks.filter((_, i) => QUERIES[i][3])).mrr });

const rows = [{ name: "BM25 (keywords only)", ...split(keywordRanks) }];
const sweeps = {};
/** Only the passages some question can rank: the eight trials' pools. */
const POOL = [...new Map(QUERIES.flatMap(([trial]) => candidatesFor(trial)).map(p => [p.id, p])).values()];
async function measure(name, embed) {
  const started = performance.now();
  let docs, queries;
  try {
    docs = await embed(POOL.map(p => p.text), "document", POOL.map(headerOf));
    queries = await embed(QUERIES.map(q => q[1]), "query");
  } catch (error) { console.log(`${name}: unavailable (${error.message.slice(0, 120)})`); return; }
  const seconds = +((performance.now() - started) / 1000).toFixed(1);
  const index = new Map(POOL.map((p, i) => [p.id, docs[i]]));
  const shipped = weightsFor(name).semantic;
  const sweep = Array.from({ length: 11 }, (_, i) => i / 10).map(w => ({ w, ...score(hybridRanks(index, queries, w)) }));
  const best = sweep.reduce((a, b) => (b.mrr > a.mrr ? b : a));
  console.log(`${name}, MRR by meaning's weight: ${sweep.map(x => `${x.w}: ${x.mrr.toFixed(3)}`).join(", ")}`);
  sweeps[name] = sweep;
  rows.push(
    { name, ...split(hybridRanks(index, queries, 1)), seconds },
    { name: `${name} + BM25 at ${shipped} (game setting)`, ...split(hybridRanks(index, queries, shipped)) },
    { name: `${name} + BM25 at ${best.w} (best)`, ...split(hybridRanks(index, queries, best.w)) },
  );
  if (rerankUrl) {
    // As in the game: the hybrid's best 16 are reordered by the cross-encoder; the rest keep their places.
    const reranker = remoteReranker({ url: rerankUrl, model: rerankModel, key });
    try {
      const ranks = [];
      for (const [i, scored] of hybridScores(index, queries, shipped).entries()) {
        const sorted = scored.sort((a, b) => b.s - a.s), head = sorted.slice(0, 16);
        const r = await reranker.score(QUERIES[i][1], head.map(x => `${headerOf(x.p)}\n${x.p.text}`));
        const reordered = head.map((x, k) => ({ p: x.p, s: 10 + r[k] })).concat(sorted.slice(16));
        ranks.push(rankOf(reordered, QUERIES[i][2]));
      }
      rows.push({ name: `${name} + BM25 at ${shipped}, reranked by ${rerankModel}`, ...split(ranks) });
    } catch (error) { console.log(`Reranker: unavailable (${error.message.slice(0, 120)})`); }
  }
}

if (embedUrl) for (const model of models) await measure(model, remoteEmbedder({ url: embedUrl, model, key }).embed);
if (process.argv.includes("--minilm")) {
  const { env, pipeline } = await import("@huggingface/transformers");
  env.cacheDir = path.join(process.cwd(), ".cache", "models");
  const extract = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8", device: "cpu" });
  await measure("all-MiniLM-L6-v2", async texts => (await extract(texts, { pooling: "mean", normalize: true })).tolist().map(r => Float32Array.from(r)));
}

const pct = v => `${Math.round(v * 100)}%`;
console.log(`\n${QUERIES.length} questions (${QUERIES.filter(q => !q[3]).length} on Homer, ${QUERIES.filter(q => q[3]).length} on the reference works) over the trials' ${POOL.length} passages\n`);
console.log("| Retrieval | Hit@1 | Hit@3 | MRR | MRR, Homer | MRR, references | Index time |");
console.log("|---|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.name} | ${pct(r.hit1)} | ${pct(r.hit3)} | ${r.mrr.toFixed(3)} | ${r.homer.toFixed(3)} | ${r.reference.toFixed(3)} | ${r.seconds ? `${r.seconds} s` : ""} |`);
mkdirSync(out, { recursive: true });
const file = `${out}/rag-retrieval.json`;
writeFileSync(file, JSON.stringify({ measured: new Date().toISOString(), embedUrl: embedUrl ? new URL(embedUrl).host : null, reranker: rerankUrl ? rerankModel : null, questions: QUERIES.length, passages: POOL.length, library: PASSAGES.length, sweeps, prompts: Object.fromEntries(models.map(m => [m, { query: embedPrompt(m, "query", "…"), document: embedPrompt(m, "document", "…") }])), rows }, null, 2));
console.log(`Saved ${file}`);
