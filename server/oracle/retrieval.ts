import { createHash, randomInt } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { trialFor, type TrialId } from "../../src/lib/arcade/arcade.ts";
import { chapterLore, homerLink } from "../../src/lib/story/odyssey.ts";
import { BOOK_TITLES, CORPUS_SOURCE, ODYSSEY_PASSAGES } from "./corpus-data.ts";
import { LIBRARY_DOCS, LIBRARY_PASSAGES, LIBRARY_SOURCE } from "./library-data.ts";
import { embeddingConfig } from "./config.ts";
import { isOffline } from "../lib/offline.ts";
import { rerank } from "./rerank.ts";

/**
 * The Oracle's retrieval: the "R" in its retrieval-augmented generation, used
 * by the Oracle's Key questions and by Pythia's answers about the myth.
 *
 * The library (scripts/build-oracle-corpus.mjs) holds all twenty-four books of
 * Homer's Odyssey in Butler's translation, Bulfinch's chapters on the
 * wanderings, and Wikipedia's articles on each episode, its people and places,
 * saved at fixed revisions, plus the game's own notes. Every passage is tagged
 * with the trials it may be asked about.
 *
 * A question runs in five stages, each shown in the inspector:
 *
 *   1. Facet. Each trial has many facets: topics in Homer, and every section
 *      of its reference articles. The player's recent facets are skipped, so
 *      questions move across the whole subject instead of circling one scene.
 *   2. Hybrid search. Every passage in the trial's scope is scored by meaning
 *      (embeddings from an `/v1/embeddings` service, EmbeddingGemma or
 *      Qwen3-Embedding) and by words (BM25), each passage headed with its work
 *      and section so a section's name finds it.
 *   3. Novelty. Passages a recent question came from are left out, and so are
 *      passages that say the same thing in other words (a Wikipedia article
 *      quoting Homer, say).
 *   4. Rerank. A cross-encoder (rerank.ts) orders the shortlist, when served.
 *   5. Diversify. Three passages are chosen by maximal marginal relevance: the
 *      first drawn by score, the others relevant but unlike it, preferring
 *      other works.
 *
 * Without an embedding service the search uses BM25 alone and says so; without
 * a reranker the shortlist keeps its search order. scripts/rag-eval.mjs
 * measures the search.
 */

export type Passage = {
  id: string;
  kind: "odyssey" | "reference" | "lore";
  /** The book of the Odyssey (0 for a reference work that is not about one book). */
  book: number;
  ref: string;
  url: string;
  text: string;
  /** The trials a question may be asked about from this passage. */
  trials: TrialId[];
  /** Which document it is from: "odyssey", "bulfinch", "wiki-polyphemus", "lore". */
  doc: string;
  /** The work as a reader would cite it. */
  work: string;
  licence: string;
  section?: string;
  /** Game notes only: their trial. */
  trial?: TrialId;
};

export const TRIAL_BOOK: Record<TrialId, number> = { lotus: 9, cyclops: 9, aeolus: 10, circe: 10, sirens: 12, scylla: 12, calypso: 5, bow: 21 };
const LORE_KEY: Record<TrialId, string> = { lotus: "lotus", cyclops: "cyclops", aeolus: "winds", circe: "circe", sirens: "sirens", scylla: "scylla", calypso: "calypso", bow: "ithaca" };
const TRIAL_IDS = Object.keys(TRIAL_BOOK) as TrialId[];
const asTrials = (list: readonly string[]) => list.filter((t): t is TrialId => (TRIAL_IDS as string[]).includes(t));

/** Topics in Homer for each trial. With the sections of its reference works, they are the trial's facets. */
export const TOPIC_QUERIES: Record<TrialId, string[]> = {
  lotus: ["the land of the Lotus-eaters and the flower they eat", "what happened to the men who ate the lotus", "how Odysseus brought the scouts back to the ships", "the winds and currents off Cape Malea before the Lotus-eaters", "the three men Odysseus sent to meet the Lotus-eaters"],
  cyclops: ["the Cyclops in his cave with his sheep and goats", "Odysseus tells the Cyclops that his name is Noman", "blinding the Cyclops with a burning stake of olive wood", "escaping from the cave beneath the rams", "the Cyclops throws rocks at the departing ship", "the strong wine Odysseus gave the Cyclops", "the lawless Cyclopes and the island of wild goats", "Polyphemus prays to his father Poseidon for revenge", "Odysseus shouts his real name from the ship", "the prophecy of Telemus about Odysseus"],
  aeolus: ["Aeolus keeper of the winds on his floating island", "the bag of winds tied with a silver thread", "the crew opens the bag while Odysseus sleeps", "Aeolus refuses to help them a second time", "the six sons and six daughters of Aeolus", "the bronze wall around the island of Aeolus", "Ithaca in sight on the tenth day"],
  circe: ["Circe turns the men into pigs", "Hermes gives Odysseus the herb moly", "Eurylochus warns the others about Circe's house", "Circe tells Odysseus he must visit the house of Hades", "the wolves and lions around Circe's house", "Elpenor falls from Circe's roof", "Odysseus and his men stay a year with Circe"],
  sirens: ["the Sirens singing in a meadow among the bones of men", "wax in the ears of the crew", "Odysseus bound to the mast as they pass the Sirens", "Circe's warning about the Sirens", "the dead calm as the ship nears the Sirens", "what the Sirens promise to tell those who stop"],
  scylla: ["Scylla with six heads in her cave high on the cliff", "Charybdis sucks down the water three times a day", "Odysseus clings to the fig tree above Charybdis", "six men snatched from the ship by Scylla", "the Wandering Rocks that Circe describes", "Circe's advice to keep close to Scylla's rock"],
  calypso: ["Hermes brings the order of Zeus to Calypso", "Odysseus builds a raft on Calypso's island", "Poseidon wrecks the raft with a storm", "Ino gives Odysseus her veil to save him", "Athena pleads for Odysseus at the council of the gods", "Calypso offers to make Odysseus immortal", "Odysseus swims ashore at the river mouth in Scheria"],
  bow: ["Penelope brings out the bow of Odysseus", "the suitors fail to string the bow", "Odysseus strings the bow and shoots through the axes", "the twelve axes set up in a line for the contest", "Telemachus tries to string the bow", "Eumaeus and Philoetius are told to lock the doors", "Iphitus gave Odysseus the bow", "Odysseus shoots Antinous with the first arrow"],
};

/**
 * The game's own summaries of what happens in the poem, retrievable beside it.
 * Only the Homer summaries are used, not the game's premise for each trial,
 * so every question is about the Odyssey itself.
 */
function lorePassages(): Passage[] {
  return TRIAL_IDS.flatMap(trial => {
    const t = trialFor(trial), lore = chapterLore[LORE_KEY[trial]], book = TRIAL_BOOK[trial];
    const base = { kind: "lore" as const, book, trial, trials: [trial], doc: "lore", work: "Farshore's episode notes", licence: "Part of the game" };
    const out: Passage[] = [];
    if (lore) out.push({ ...base, id: `lore-${trial}-summary`, ref: `Farshore notes on ${lore.reference}`, url: homerLink(lore.book), text: lore.summary });
    const homer = (t as { homer?: string }).homer;
    if (homer) out.push({ ...base, id: `lore-${trial}-homer`, ref: `Farshore notes on Book ${t.book}`, url: homerLink(book), text: homer });
    return out;
  });
}

const DOCS = new Map(LIBRARY_DOCS.map(d => [d.id, d]));
export const PASSAGES: Passage[] = [
  ...ODYSSEY_PASSAGES.map(p => ({ id: p.id, kind: "odyssey" as const, book: p.book, ref: p.ref, url: p.url, text: p.text, trials: asTrials(p.trials), doc: "odyssey", work: "Homer, Odyssey (Butler's translation)", licence: "Public domain" })),
  ...LIBRARY_PASSAGES.map(p => {
    const d = DOCS.get(p.doc)!;
    return { id: p.id, kind: "reference" as const, book: 0, ref: p.ref, url: p.url, text: p.text, trials: asTrials(p.trials), doc: p.doc, work: d.work, licence: d.licence, section: p.section };
  }),
  ...lorePassages(),
];
const BY_ID = new Map(PASSAGES.map(p => [p.id, p]));
export const passageById = (id: string) => BY_ID.get(id);
export const bookTitle = (book: number) => BOOK_TITLES[book] ?? "";
export const docById = (id: string) => DOCS.get(id);

/** What the passage is, in a line: it heads the passage for both kinds of search. */
export function headerOf(p: Passage) {
  if (p.kind === "odyssey") return `Homer, Odyssey, Book ${p.ref.match(/^Book ([IVXL]+)/)?.[1] ?? p.book}`;
  if (p.kind === "reference") return p.doc === "bulfinch" ? `Bulfinch's Mythology, ${p.ref}` : p.ref;
  return p.ref;
}

/** Identifies this exact library, for the cached embedding index. */
export const CORPUS_HASH = createHash("sha256").update(PASSAGES.map(p => p.id + headerOf(p) + p.text).join("\n")).digest("hex").slice(0, 16);

/** The passages a trial's questions may draw on: its episode in Homer, its reference works, the game's notes. */
export const candidatesFor = (trial: TrialId) => PASSAGES.filter(p => p.trials.includes(trial));

export const LIBRARY = {
  passages: PASSAGES.length,
  odyssey: { work: CORPUS_SOURCE.work, translator: CORPUS_SOURCE.translator, gutenberg: CORPUS_SOURCE.gutenberg, books: CORPUS_SOURCE.books.length, passages: ODYSSEY_PASSAGES.length },
  references: { works: LIBRARY_SOURCE.docs, passages: LIBRARY_SOURCE.passages, built: LIBRARY_SOURCE.built },
};

// ------------------------------------------------------------------ facets --

export type Facet = { id: string; kind: "homer" | "reference" | "custom"; query: string; label: string };

/** Every facet of a trial: Homer's topics, then one per section of its reference works. */
export function facetsFor(trial: TrialId): Facet[] {
  const homer = TOPIC_QUERIES[trial].map((query, i) => ({ id: `homer-${trial}-${i + 1}`, kind: "homer" as const, query, label: `Homer: ${query}` }));
  const seen = new Set<string>(), reference: Facet[] = [];
  for (const p of candidatesFor(trial)) {
    if (p.kind !== "reference" || p.doc === "bulfinch" || !p.section) continue;
    const id = `${p.doc}#${p.section}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const title = DOCS.get(p.doc)?.title ?? p.doc, leaf = p.section.split(" › ").at(-1)!;
    reference.push({ id, kind: "reference", query: p.section === "Introduction" ? title : `${title}: ${leaf}`, label: `${DOCS.get(p.doc)?.work ?? title}${p.section === "Introduction" ? "" : `, ${p.section}`}` });
  }
  return [...homer, ...reference];
}

/** A facet the player has not met lately: Homer and the reference works by turns, each about half the time. */
export function pickFacet(trial: TrialId, recent: readonly string[], random: (max: number) => number): Facet {
  const all = facetsFor(trial), fresh = all.filter(f => !recent.includes(f.id));
  const pool = fresh.length ? fresh : all;
  const homer = pool.filter(f => f.kind === "homer"), reference = pool.filter(f => f.kind === "reference");
  const side = !reference.length ? homer : !homer.length ? reference : random(2) === 0 ? homer : reference;
  return side[random(side.length)];
}

// ------------------------------------------------------------------ BM25 --

const STOP = new Set("a an and are as at be been but by for from had has have he her him his i if in into is it its me my no not of on or our she so that the their them then there they this to up was we were what when which who will with would you your all any can could did do does each how more most other our out over said shall should some such than these those through under upon very while why".split(" "));
export function tokens(text: string): string[] {
  return (text.toLowerCase().replace(/[’']/g, "").match(/[a-z]+/g) ?? [])
    .filter(w => w.length > 1 && !STOP.has(w))
    .map(w => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}
const TERMS = new Map(PASSAGES.map(p => {
  const t = tokens(`${headerOf(p)}\n${p.text}`), counts = new Map<string, number>();
  for (const w of t) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [p.id, { length: t.length, counts }];
}));
const AVG_LEN = [...TERMS.values()].reduce((n, t) => n + t.length, 0) / TERMS.size;
const DOC_FREQ = new Map<string, number>();
for (const t of TERMS.values()) for (const w of t.counts.keys()) DOC_FREQ.set(w, (DOC_FREQ.get(w) ?? 0) + 1);

/** The share of the library's passages that use a word (after tokens()). */
export const documentShare = (word: string) => (DOC_FREQ.get(word) ?? 0) / PASSAGES.length;

/** BM25 (k1 1.2, b 0.75) over each passage and its header, with document frequencies over the whole library. */
export function bm25(query: string, passage: Passage) {
  const doc = TERMS.get(passage.id) ?? { length: tokens(passage.text).length, counts: new Map(tokens(passage.text).map(w => [w, 1])) }, n = PASSAGES.length;
  let score = 0;
  for (const w of new Set(tokens(query))) {
    const f = doc.counts.get(w) ?? 0;
    if (!f) continue;
    const df = DOC_FREQ.get(w) ?? 0, idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
    score += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * doc.length / AVG_LEN));
  }
  return score;
}

// ------------------------------------------------------------ embeddings --

export type EmbedKind = "query" | "document";
export type Embedder = { id: string; label: string; embed(texts: string[], kind: EmbedKind, titles?: string[]): Promise<Float32Array[]> };

/**
 * Embedding models retrieve best with the prompts they were trained on.
 * EmbeddingGemma's are its documented retrieval prompts, which also carry a
 * document's title; without them it found the right passage first 40% of the
 * time on scripts/rag-eval.mjs, with them 60%.
 */
export function embedPrompt(model: string, kind: EmbedKind, text: string, title?: string) {
  const m = model.toLowerCase();
  if (m.includes("embeddinggemma")) return kind === "query" ? `task: search result | query: ${text}` : `title: ${title || "none"} | text: ${text}`;
  if (m.includes("qwen3-embedding")) return kind === "query" ? `Instruct: Given a question about Homer's Odyssey and its myths, retrieve the passage that answers it\nQuery: ${text}` : title ? `${title}\n${text}` : text;
  if (m.includes("nomic-embed")) return kind === "query" ? `search_query: ${text}` : `search_document: ${title ? `${title}. ` : ""}${text}`;
  return title && kind === "document" ? `${title}\n${text}` : text;
}

/**
 * How much meaning counts against keywords, per embedder. Measured with
 * scripts/rag-eval.mjs (36 paraphrased questions with labelled answers over the
 * trials' 538 passages, each headed with its work and section, 2026-11-28):
 * EmbeddingGemma ranks best with meaning alone (MRR 0.821; 0.791 at 0.9, 0.779
 * at 0.8, 0.649 for BM25 alone), Qwen3-Embedding 0.6B at 0.9 (0.807). Both use
 * 0.9, which keeps a little say for exact names such as "Noman", and the
 * reranker, when served, reorders the shortlist anyway. Other models use 0.7.
 */
export function weightsFor(embedder: string | null) {
  const m = embedder?.toLowerCase() ?? "";
  const semantic = !embedder ? 0 : m.includes("embeddinggemma") || m.includes("qwen3-embedding") ? 0.9 : 0.7;
  return { semantic, keyword: +(1 - semantic).toFixed(2) };
}

const unit = (v: number[]) => { const n = Math.hypot(...v) || 1; return Float32Array.from(v, x => x / n); };
const BATCH = 64;

export function remoteEmbedder(config: NonNullable<ReturnType<typeof embeddingConfig>>): Embedder {
  return {
    id: `${config.model}@${new URL(config.url).host}`,
    label: config.model,
    async embed(texts, kind, titles) {
      const out: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const response = await fetch(config.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}) },
          body: JSON.stringify({ model: config.model, input: texts.slice(i, i + BATCH).map((t, k) => embedPrompt(config.model, kind, t, titles?.[i + k])) }),
          // One short query is quick even on a processor; a batch of passages on a cold model is not.
          signal: AbortSignal.timeout(kind === "query" ? 20_000 : 120_000),
        });
        if (!response.ok) throw new Error(`The embedding service answered ${response.status}.`);
        const body = await response.json() as { data?: { embedding: number[]; index?: number }[] };
        const rows = [...(body.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        if (rows.length !== Math.min(BATCH, texts.length - i)) throw new Error("The embedding service returned the wrong number of vectors.");
        out.push(...rows.map(r => unit(r.embedding)));
      }
      return out;
    },
  };
}

async function loadConfigured(): Promise<Embedder> {
  const config = embeddingConfig();
  if (!config) throw new Error("No embedding service is configured.");
  const embedder = remoteEmbedder(config);
  await embedder.embed(["Odysseus"], "query");
  return embedder;
}

type IndexState = {
  loader: () => Promise<Embedder>;
  embedder: Promise<Embedder> | null;
  index: Promise<Map<string, Float32Array>> | null;
  status: "idle" | "loading" | "ready" | "failed";
  failedAt: number;
  built: { ms: number; cached: boolean } | null;
  error: string;
  queries: Map<string, Float32Array>;
  /** The embedding service the index was built for; switching to no-internet mode changes it. */
  configKey?: string;
};
// On globalThis, so a development server's recompiles share one index (as with the voice).
const STATE = Symbol.for("farshore.oracle.retrieval.v3");
const store = globalThis as unknown as Record<symbol, IndexState | undefined>;
const state: IndexState = (store[STATE] ??= { loader: loadConfigured, embedder: null, index: null, status: "idle", failedAt: 0, built: null, error: "", queries: new Map() });
const RETRY_MS = 60_000;

const encode = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");
const decode = (s: string) => { const b = Buffer.from(s, "base64"); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

async function buildIndex(embedder: Embedder): Promise<Map<string, Float32Array>> {
  const dir = path.join(process.env.FARSHORE_MODEL_CACHE || path.join(process.cwd(), ".cache"), "oracle");
  const file = path.join(dir, `index-${CORPUS_HASH}-${embedder.label.replace(/[^a-z0-9.-]+/gi, "_")}.json`);
  const started = performance.now();
  try {
    const saved = JSON.parse(await readFile(file, "utf8")) as Record<string, string>;
    if (PASSAGES.every(p => saved[p.id])) {
      state.built = { ms: Math.round(performance.now() - started), cached: true };
      return new Map(PASSAGES.map(p => [p.id, decode(saved[p.id])]));
    }
  } catch { /* No saved index yet. */ }
  const vectors = await embedder.embed(PASSAGES.map(p => p.text), "document", PASSAGES.map(headerOf));
  const index = new Map(PASSAGES.map((p, i) => [p.id, vectors[i]]));
  state.built = { ms: Math.round(performance.now() - started), cached: false };
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(Object.fromEntries([...index].map(([id, v]) => [id, encode(v)]))));
  } catch { /* The index works from memory if it cannot be saved. */ }
  return index;
}

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  // Said once per kind of failure, not on every retry.
  if (message !== state.error) console.warn(`The Oracle's embedding service is unavailable, so retrieval uses keywords only: ${message}`);
  state.status = "failed";
  state.failedAt = Date.now();
  state.error = message;
  state.embedder = null;
  state.index = null;
}

function startLoading() {
  state.status = "loading";
  const embedder = state.loader();
  const index = embedder.then(buildIndex);
  state.embedder = embedder;
  state.index = index;
  // The outcome is recorded here, once, whoever is waiting.
  Promise.all([embedder, index]).then(() => { if (state.index === index) { state.status = "ready"; state.error = ""; } }, error => { if (state.index === index) fail(error); });
}

/**
 * How long a search waits for an index still being built before it uses
 * keywords alone. On a GPU the whole library is embedded in well under a
 * minute, on a processor in several, and the game starts building it when it
 * first checks the model, so it is usually ready before the first question.
 */
export const INDEX_WAIT_MS = 8_000;
const indexWait = () => Number(process.env.FARSHORE_INDEX_WAIT_MS) || INDEX_WAIT_MS;

/** The embedder and the passage index, loading them on first use. Null while unavailable or still being built. */
async function semantic(waitMs = indexWait()): Promise<{ embedder: Embedder; index: Map<string, Float32Array> } | null> {
  // A different embedding service (no-internet mode switched on or off) needs its own index.
  const config = embeddingConfig(), key = config ? `${config.url}|${config.model}` : "";
  if (state.loader === loadConfigured && state.configKey !== key) {
    Object.assign(state, { configKey: key, embedder: null, index: null, status: "idle", failedAt: 0, error: "" });
  }
  if (state.status === "failed" && Date.now() - state.failedAt < RETRY_MS) return null;
  if (!state.embedder || state.status === "failed") startLoading();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      Promise.all([state.embedder!, state.index!]),
      new Promise<null>(resolve => { timer = setTimeout(resolve, waitMs, null); }),
    ]);
    return result ? { embedder: result[0], index: result[1] } : null;
  } catch {
    return null;
  } finally { clearTimeout(timer); }
}

/** Resolves once the index is built or has failed: for scripts that measure, not for players. */
export async function indexReady() {
  return (await semantic(30 * 60_000)) !== null;
}

/** A query's vector; facets come round again, so each is embedded once. */
async function queryVector(embedder: Embedder, query: string) {
  const key = `${embedder.id}\n${query}`, hit = state.queries.get(key);
  if (hit) return hit;
  const [v] = await embedder.embed([query], "query");
  if (state.queries.size > 400) state.queries.delete(state.queries.keys().next().value!);
  state.queries.set(key, v);
  return v;
}

/** Starts loading the embedder and the index in the background, so the first question need not wait. */
export function warmIndex() {
  void semantic();
}

export const retrievalStatus = () => ({ status: state.status, built: state.built, error: state.error, service: embeddingConfig()?.model ?? null });

/** Tests swap in a stub embedder (null restores the configured service). Resets the index. */
export function setOracleEmbedder(loader: (() => Promise<Embedder>) | null) {
  state.loader = loader ?? loadConfigured;
  state.embedder = null;
  state.index = null;
  state.status = "idle";
  state.failedAt = 0;
  state.built = null;
  state.error = "";
  state.queries = new Map();
}

// ------------------------------------------- similarity for the checks --

/**
 * The near-duplicate checks (a wrong option that means the same as the answer;
 * a new question that repeats a recent one) use all-MiniLM-L6-v2 in this
 * server, whatever the retrieval embedder: their thresholds were calibrated on
 * MiniLM's similarities (oracle.ts).
 */
export type SimilarityModel = { embed(texts: string[]): Promise<Float32Array[]> };
async function loadMiniLM(): Promise<SimilarityModel> {
  const { env, pipeline } = await import("@huggingface/transformers");
  env.cacheDir = process.env.FARSHORE_MODEL_CACHE || path.join(process.cwd(), ".cache", "models");
  // Offline: from the cache folder only (see kokoro.ts for why it is read as the local model folder).
  const offline = isOffline();
  env.allowRemoteModels = !offline;
  env.allowLocalModels = offline;
  env.localModelPath = env.cacheDir;
  const extract = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8", device: "cpu" });
  return {
    async embed(texts) {
      const tensor = await extract(texts, { pooling: "mean", normalize: true });
      return (tensor.tolist() as number[][]).map(row => Float32Array.from(row));
    },
  };
}
type CheckerState = { loader: () => Promise<SimilarityModel>; model: Promise<SimilarityModel> | null; failedAt: number };
const CHECKER = Symbol.for("farshore.oracle.similarity");
const checkerStore = globalThis as unknown as Record<symbol, CheckerState | undefined>;
const checker: CheckerState = (checkerStore[CHECKER] ??= { loader: loadMiniLM, model: null, failedAt: 0 });

/** Unit-length MiniLM embeddings of short texts for the checks, or null while unavailable. */
export async function embedTexts(texts: string[]): Promise<Float32Array[] | null> {
  if (!checker.model && Date.now() - checker.failedAt < RETRY_MS) return null;
  checker.model ??= checker.loader();
  try { return await (await checker.model).embed(texts); }
  catch (error) {
    checker.model = null;
    checker.failedAt = Date.now();
    console.warn(`The Oracle's similarity check is unavailable: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}
export function setSimilarityModel(loader: (() => Promise<SimilarityModel>) | null) {
  checker.loader = loader ?? loadMiniLM;
  checker.model = null;
  checker.failedAt = 0;
}
export const cosine = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
/** Shared words over all words: the fallback similarity when there are no vectors. */
export function overlap(a: string, b: string) {
  const x = new Set(tokens(a)), y = new Set(tokens(b));
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

// ------------------------------------------------------------- retrieval --

export type Candidate = { id: string; ref: string; kind: Passage["kind"]; work: string; semantic: number | null; keyword: number; score: number; rerank: number | null; chosen: boolean };
export type Retrieval = {
  query: string;
  facet: Facet;
  mode: "hybrid" | "keyword";
  embedder: string | null;
  reranker: string | null;
  weights: { semantic: number; keyword: number };
  candidates: Candidate[];
  chosen: Passage[];
  pool: number;
  /** Passages left out because a recent question came from them, or from one saying the same. */
  skipped: number;
  facets: number;
  ms: number;
  index: { passages: number; builtMs: number | null; cached: boolean | null };
  note?: string;
};

const SHORTLIST = 16, KEEP = 8, CHOOSE = 3, MMR = 0.7;
/** Above this, a passage says the same as one asked about recently (EmbeddingGemma cosine; word overlap without vectors). */
export const SAME_PASSAGE = { vectors: 0.92, words: 0.55 };

/** Weighted sampling of one item. */
function draw<T>(items: T[], weight: (t: T) => number, random: (max: number) => number): T {
  const weights = items.map(t => Math.max(1e-6, weight(t))), total = weights.reduce((a, b) => a + b, 0);
  let r = (random(1_000_000) / 1_000_000) * total, k = 0;
  while (k < items.length - 1 && r >= weights[k]) { r -= weights[k]; k++; }
  return items[k];
}

type Ranked = { p: Passage; semantic: number | null; keyword: number; score: number; rerank: number | null };

/** Hybrid scores for every passage of `pool` against `query`. */
async function rank(query: string, pool: Passage[]) {
  let loaded = await semantic(), sims: Map<string, number> | null = null, note: string | undefined;
  if (loaded) {
    try {
      const q = await queryVector(loaded.embedder, query);
      sims = new Map(pool.map(p => [p.id, cosine(q, loaded!.index.get(p.id)!)]));
    } catch (error) {
      // The service went away mid-session (a closed notebook): fall back for now, retry later.
      fail(error);
      loaded = null;
      note = "The embedding service stopped answering; this search used keywords only.";
    }
  }
  if (!loaded && !note && state.status === "loading") note = "The library's index is still being built for this embedding model, so this search used keywords only. Meaning joins in once it is ready.";
  if (!loaded && !note && state.status === "failed" && embeddingConfig()) note = "The embedding service did not answer, so this search used keywords only. The game tries it again in a minute.";
  const weights = weightsFor(loaded ? loaded.embedder.label : null);
  const keywords = new Map(pool.map(p => [p.id, bm25(query, p)]));
  const top = Math.max(1e-9, ...keywords.values());
  const ranked: Ranked[] = pool
    .map(p => {
      const keyword = keywords.get(p.id)! / top, s = sims?.get(p.id) ?? null;
      return { p, semantic: s, keyword, score: s === null ? keyword : weights.semantic * s + weights.keyword * keyword, rerank: null };
    })
    .sort((a, b) => b.score - a.score);
  return { ranked, loaded, weights, note };
}

/** Orders a shortlist by the cross-encoder, when one is served. */
async function reorder(query: string, shortlist: Ranked[]) {
  const result = await rerank(query, shortlist.map(r => `${headerOf(r.p)}\n${r.p.text}`));
  if (!result.model) return { list: shortlist, model: null, note: "note" in result ? result.note : undefined };
  shortlist.forEach((r, i) => { r.rerank = +result.scores[i].toFixed(3); });
  return { list: [...shortlist].sort((a, b) => b.rerank! - a.rerank!), model: result.model, note: undefined };
}

/**
 * Maximal marginal relevance: each further passage is the most relevant one
 * that is least like those already chosen, with a nudge towards another work.
 */
function diversify(kept: Ranked[], n: number, first: Ranked, similar: (a: Passage, b: Passage) => number) {
  const relevance = (r: Ranked) => r.rerank ?? r.score, chosen = [first];
  const rest = kept.filter(r => r !== first);
  while (chosen.length < n && rest.length) {
    let best = 0, bestValue = -Infinity;
    rest.forEach((r, i) => {
      const value = MMR * relevance(r) - (1 - MMR) * Math.max(...chosen.map(c => similar(r.p, c.p))) + (chosen.some(c => c.p.doc === r.p.doc) ? 0 : 0.05);
      if (value > bestValue) { bestValue = value; best = i; }
    });
    chosen.push(rest.splice(best, 1)[0]);
  }
  return chosen;
}

/**
 * Retrieves passages for a question about `trial`: picks a facet (or uses
 * `query`), ranks the trial's passages by meaning and by words, leaves out what
 * was asked about lately, reranks the shortlist and chooses three by MMR.
 */
export async function retrieve(trial: TrialId, options: { query?: string; random?: (max: number) => number; exclude?: string[]; seen?: string[]; recentFacets?: string[]; facet?: Facet } = {}): Promise<Retrieval> {
  const started = performance.now(), random = options.random ?? randomInt;
  const facets = facetsFor(trial);
  const facet = options.facet ?? (options.query ? facets.find(f => f.query === options.query) ?? { id: "custom", kind: "custom" as const, query: options.query, label: options.query } : pickFacet(trial, options.recentFacets ?? [], random));
  const pool = candidatesFor(trial);
  const { ranked, loaded, weights, note: searchNote } = await rank(facet.query, pool);
  const vectors = (a: Passage, b: Passage) => { const va = loaded?.index.get(a.id), vb = loaded?.index.get(b.id); return va && vb ? cosine(va, vb) : null; };
  const similar = (a: Passage, b: Passage) => vectors(a, b) ?? overlap(a.text, b.text);
  // Novelty: nothing a recent question came from, nor anything that says the same.
  const seen = (options.seen ?? []).map(passageById).filter((p): p is Passage => !!p);
  const exclude = new Set(options.exclude ?? []);
  const sameAs = (p: Passage, s: Passage) => { const v = vectors(p, s); return v === null ? overlap(p.text, s.text) >= SAME_PASSAGE.words : v >= SAME_PASSAGE.vectors; };
  const isSeen = (p: Passage) => seen.some(s => s.id === p.id || sameAs(p, s));
  let eligible = ranked.filter(r => !exclude.has(r.p.id) && !isSeen(r.p)), note = searchNote;
  // Every passage on the subject asked about lately: start again, rather than fall silent.
  if (eligible.length < CHOOSE) { eligible = ranked.filter(r => !exclude.has(r.p.id)); note ??= "Every passage on this subject was asked about recently, so some may come round again."; }
  const skipped = ranked.length - eligible.length;
  const reranked = await reorder(facet.query, eligible.slice(0, SHORTLIST));
  const kept = reranked.list.slice(0, KEEP);
  const first = draw(kept.slice(0, 4), r => (r.rerank ?? r.score) ** 2, random);
  const chosen = diversify(kept, CHOOSE, first, similar);
  const chosenIds = new Set(chosen.map(c => c.p.id));
  return {
    query: facet.query,
    facet,
    mode: loaded ? "hybrid" : "keyword",
    embedder: loaded ? loaded.embedder.label : null,
    reranker: reranked.model,
    weights,
    candidates: kept.map(r => ({ id: r.p.id, ref: r.p.ref, kind: r.p.kind, work: r.p.work, semantic: r.semantic === null ? null : +r.semantic.toFixed(3), keyword: +r.keyword.toFixed(3), score: +r.score.toFixed(3), rerank: r.rerank, chosen: chosenIds.has(r.p.id) })),
    chosen: chosen.map(c => c.p),
    pool: pool.length,
    skipped,
    facets: facets.length,
    ms: Math.round(performance.now() - started),
    index: { passages: PASSAGES.length, builtMs: state.built?.ms ?? null, cached: state.built?.cached ?? null },
    ...(note || reranked.note ? { note: [note, reranked.note].filter(Boolean).join(" ") } : {}),
  };
}

export type LibrarySearch = { query: string; passages: Passage[]; mode: "hybrid" | "keyword"; reranker: string | null; ms: number; scores: number[] };

/**
 * A search of the whole library for Pythia: the best `k` passages for a
 * player's question about the myth, by hybrid search, reranking and MMR, with
 * a little weight for the trial the question concerns.
 */
export async function searchLibrary(query: string, options: { trial?: TrialId | null; k?: number } = {}): Promise<LibrarySearch> {
  const started = performance.now(), k = options.k ?? 3;
  const { ranked, loaded } = await rank(query, PASSAGES);
  if (options.trial) for (const r of ranked) if (r.p.trials.includes(options.trial)) r.score += 0.05;
  ranked.sort((a, b) => b.score - a.score);
  const useful = ranked.filter(r => r.keyword > 0 || (r.semantic ?? 0) > 0.3);
  const reranked = await reorder(query, useful.slice(0, 12));
  const list = reranked.list;
  const similar = (a: Passage, b: Passage) => { const va = loaded?.index.get(a.id), vb = loaded?.index.get(b.id); return va && vb ? cosine(va, vb) : overlap(a.text, b.text); };
  const chosen = list.length ? diversify(list.slice(0, 8), k, list[0], similar) : [];
  return { query, passages: chosen.map(c => c.p), mode: loaded ? "hybrid" : "keyword", reranker: reranked.model, ms: Math.round(performance.now() - started), scores: chosen.map(c => c.rerank ?? c.score) };
}

export { CORPUS_SOURCE, LIBRARY_SOURCE, embeddingConfig };
