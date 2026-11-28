import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { CORPUS_SOURCE, ODYSSEY_PASSAGES } from "../server/oracle/corpus-data.ts";
import { LIBRARY_DOCS, LIBRARY_PASSAGES } from "../server/oracle/library-data.ts";
import { PASSAGES, TOPIC_QUERIES, bm25, candidatesFor, embedPrompt, embeddingConfig, facetsFor, headerOf, indexReady, pickFacet, remoteEmbedder, retrieve, searchLibrary, setOracleEmbedder, setSimilarityModel, tokens, weightsFor } from "../server/oracle/retrieval.ts";
import { rerankConfig } from "../server/oracle/config.ts";
import { setReranker } from "../server/oracle/rerank.ts";
import { ORACLE_SCHEMA, POST as oraclePOST, SAME_MEANING, differentQuestion, sameFact, distinctMeaning, mockQuestion, normalize, oracleModel, oraclePrompt, sameAnswer, shuffleOptions, verifyQuestion } from "../server/oracle/oracle.ts";
import { asksAboutMyth } from "../src/lib/delphi/context.ts";
import { mockOracle } from "../server/lib/mock-ai.ts";

// Retrieval runs offline in tests: a deterministic bag-of-words embedder
// stands in for the embedding service and for all-MiniLM-L6-v2, and the index
// is cached in a temporary folder.
process.env.FARSHORE_MODEL_CACHE = path.join(os.tmpdir(), "farshore-oracle-test");
const hashVectors = texts => texts.map(t => {
  const v = new Float32Array(96);
  for (const w of tokens(t)) { let h = 7; for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0; v[h % 96] += 1; }
  const n = Math.hypot(...v) || 1;
  return v.map(x => x / n);
});
const stubSimilarity = async () => ({ embed: async texts => hashVectors(texts) });
function stubEmbedder(label = "stub-hash", { failQueries = false } = {}) {
  return async () => ({
    id: label, label,
    async embed(texts, kind) {
      if (failQueries && kind === "query") throw new TypeError("fetch failed");
      return hashVectors(texts);
    },
  });
}
setOracleEmbedder(stubEmbedder());
setSimilarityModel(stubSimilarity);
const seeded = (seed = 1) => { let a = seed; return max => { a = (a * 1103515245 + 12345) >>> 0; return a % max; }; };
const trials = ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"];

test("the library holds all of Butler's Odyssey, cleaned and split into short passages, each tagged with its trials", () => {
  assert.equal(CORPUS_SOURCE.gutenberg, 1727);
  assert.match(CORPUS_SOURCE.translator, /Butler/);
  assert.deepEqual([...new Set(ODYSSEY_PASSAGES.map(p => p.book))], Array.from({ length: 24 }, (_, i) => i + 1));
  assert.ok(ODYSSEY_PASSAGES.length >= 900);
  for (const p of ODYSSEY_PASSAGES) {
    const words = p.text.split(/\s+/).length;
    assert.ok(words >= 10 && words <= 220, `${p.ref}: ${words} words`);
    assert.ok(p.trials.every(t => trials.includes(t)));
    assert.match(p.ref, /^Book [IVX]+, passage \d+$/);
    assert.match(p.url, /gutenberg\.org\/files\/1727\/1727-h\/1727-h\.htm#chap\d\d$/);
    assert.doesNotMatch(p.text, /\b(Ulysses|Jove|Minerva|Neptune)\b/, "names are in their Greek forms");
    assert.doesNotMatch(p.text, /[a-z][.,;]\d{1,3}\s/, "no footnote markers");
    assert.doesNotMatch(p.text, /Project Gutenberg/i);
  }
  // The episode, not the whole book: the Lotus-eaters are a few passages of Book IX, the Cyclops most of the rest.
  const lotusHomer = candidatesFor("lotus").filter(p => p.kind === "odyssey");
  assert.ok(lotusHomer.length >= 3 && lotusHomer.length <= 8 && lotusHomer.some(p => /Lotus-eaters, who live on a food/.test(p.text)));
  assert.ok(!candidatesFor("lotus").some(p => /Noman/.test(p.text)), "the Cyclops is not a Lotus-eaters question");
  for (const t of trials) {
    const pool = candidatesFor(t);
    assert.ok(pool.some(p => p.kind === "lore" && p.trial === t), `game notes for ${t}`);
    assert.ok(pool.filter(p => p.kind === "odyssey").length >= 3, `Homer for ${t}`);
    assert.ok(pool.filter(p => p.kind === "reference").length >= 10, `reference works for ${t}`);
    assert.ok(new Set(pool.filter(p => p.kind === "reference").map(p => p.doc)).size >= 2, `more than one reference work for ${t}`);
    assert.ok(TOPIC_QUERIES[t].length >= 5);
    assert.ok(facetsFor(t).length >= 12, `${t}: ${facetsFor(t).length} facets`);
  }
});

test("the reference works are real documents: Bulfinch from Gutenberg, Wikipedia at a fixed revision, each with its licence", () => {
  assert.ok(LIBRARY_DOCS.length >= 25);
  const bulfinch = LIBRARY_DOCS.find(d => d.id === "bulfinch");
  assert.match(bulfinch.licence, /Public domain/);
  for (const d of LIBRARY_DOCS.filter(d => d.kind === "encyclopedia")) {
    assert.equal(d.licence, "CC BY-SA 4.0");
    assert.ok(Number.isInteger(d.revision) && d.revision > 1e9, `${d.title} has a revision`);
  }
  for (const p of LIBRARY_PASSAGES) {
    const words = p.text.split(/\s+/).length;
    assert.ok(words >= 8 && words <= 230, `${p.id}: ${words} words`);
    assert.ok(LIBRARY_DOCS.some(d => d.id === p.doc));
    if (p.doc.startsWith("wiki-")) assert.match(p.url, /^https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=.+&oldid=\d+/);
    assert.doesNotMatch(p.section, /popular culture|references|external links|see also|film|video game/i, `${p.id} is from ${p.section}`);
    // Bulfinch writes the Latin names; the encyclopedia is quoted as written (Tennyson's poem is "Ulysses").
    if (p.doc === "bulfinch") assert.doesNotMatch(p.text, /\b(Ulysses|Minerva|Neptune|Jupiter)\b/, `${p.id}: names in their Greek forms`);
  }
  // Each passage is headed with its work for the search.
  assert.match(headerOf(PASSAGES.find(p => p.doc === "wiki-polyphemus")), /^Polyphemus/);
  assert.match(headerOf(PASSAGES.find(p => p.doc === "odyssey")), /^Homer, Odyssey, Book [IVX]+$/);
});

test("facets cover Homer and every section of the trial's reference works, and recent ones are skipped", () => {
  const facets = facetsFor("cyclops");
  assert.ok(facets.some(f => f.kind === "homer") && facets.some(f => f.kind === "reference"));
  assert.ok(facets.some(f => f.query.startsWith("Polyphemus:")));
  assert.equal(new Set(facets.map(f => f.id)).size, facets.length);
  const recent = facets.slice(0, facets.length - 2).map(f => f.id);
  for (let seed = 1; seed < 20; seed++) assert.ok(!recent.includes(pickFacet("cyclops", recent, seeded(seed)).id));
  const kinds = new Set(Array.from({ length: 30 }, (_, i) => pickFacet("sirens", [], seeded(i + 1)).kind));
  assert.deepEqual([...kinds].sort(), ["homer", "reference"], "Homer and the reference works take turns");
});

test("BM25 finds the Lotus-eaters passage for a question about the lotus", () => {
  const query = "what happened to the men who ate the lotus";
  const best = candidatesFor("lotus").map(p => [p, bm25(query, p)]).sort((a, b) => b[1] - a[1])[0][0];
  assert.match(best.text, /Lotus-eaters/);
  assert.equal(bm25("zzzz qqqq", best), 0);
});

test("hybrid retrieval ranks by meaning and words, keeps eight and chooses three of them", async () => {
  const r = await retrieve("lotus", { query: "what happened to the men who ate the lotus", random: seeded(3) });
  assert.equal(r.mode, "hybrid");
  assert.equal(r.embedder, "stub-hash");
  assert.equal(r.reranker, null, "no reranker is configured");
  assert.equal(r.candidates.length, 8);
  for (let i = 1; i < r.candidates.length; i++) assert.ok(r.candidates[i - 1].score >= r.candidates[i].score);
  assert.equal(r.chosen.length, 3);
  assert.equal(new Set(r.chosen.map(p => p.id)).size, 3);
  assert.ok(r.chosen.every(p => r.candidates.some(c => c.id === p.id && c.chosen)));
  assert.match(PASSAGES.find(p => p.id === r.candidates[0].id).text, /lotus/i);
  assert.ok(Math.abs(r.candidates[0].score - (0.7 * r.candidates[0].semantic + 0.3 * r.candidates[0].keyword)) < 0.002, "score = 0.7 x meaning + 0.3 x words");
  // A facet is drawn at random when none is given.
  const drawn = await retrieve("cyclops", { random: seeded(9) });
  assert.ok(facetsFor("cyclops").some(f => f.id === drawn.facet.id && f.query === drawn.query));
});

test("passages a recent question came from are left out, so the next question is about something else", async () => {
  const first = await retrieve("lotus", { query: "the land of the Lotus-eaters and the flower they eat", random: seeded(2) });
  const seen = first.chosen.map(p => p.id);
  const next = await retrieve("lotus", { query: "the land of the Lotus-eaters and the flower they eat", random: seeded(2), seen });
  assert.ok(next.skipped >= seen.length);
  assert.ok(next.chosen.every(p => !seen.includes(p.id)), "no passage asked about lately");
  // With almost every passage seen, it starts again rather than falling silent.
  const all = await retrieve("lotus", { random: seeded(2), seen: candidatesFor("lotus").map(p => p.id) });
  assert.equal(all.chosen.length, 3);
  assert.match(all.note, /asked about recently/);
});

test("a reranker, when served, orders the shortlist; when it fails, the search order stands and the trace says so", async () => {
  setReranker(() => ({ label: "stub-reranker", score: async (query, docs) => docs.map(d => (/wax/i.test(d) ? 0.9 : 0.1)) }));
  try {
    const r = await retrieve("sirens", { query: "Odysseus bound to the mast as they pass the Sirens", random: seeded(1) });
    assert.equal(r.reranker, "stub-reranker");
    assert.ok(r.candidates.every(c => typeof c.rerank === "number"));
    for (let i = 1; i < r.candidates.length; i++) assert.ok(r.candidates[i - 1].rerank >= r.candidates[i].rerank);
    assert.match(PASSAGES.find(p => p.id === r.candidates[0].id).text, /wax/i);
    setReranker(() => ({ label: "stub-reranker", score: async () => { throw new Error("offline"); } }));
    const warn = console.warn;
    console.warn = () => {};
    try {
      const down = await retrieve("sirens", { query: "Odysseus bound to the mast as they pass the Sirens", random: seeded(1) });
      assert.equal(down.reranker, null);
      assert.match(down.note, /reranker/);
      assert.equal(down.chosen.length, 3);
    } finally { console.warn = warn; }
  } finally { setReranker(null); }
});

test("the reranker is used only when FARSHORE_RERANK_MODEL names one, at the chat model's address unless named", () => {
  const chat = "https://abc.trycloudflare.com/v1/chat/completions";
  assert.equal(rerankConfig({ FARSHORE_MODEL_URL: chat }), null);
  assert.deepEqual(rerankConfig({ FARSHORE_MODEL_URL: chat, FARSHORE_RERANK_MODEL: "BAAI/bge-reranker-v2-m3", FARSHORE_API_KEY: "k" }), { url: "https://abc.trycloudflare.com/v1/rerank", model: "BAAI/bge-reranker-v2-m3", key: "k" });
  assert.equal(rerankConfig({ FARSHORE_MODEL_URL: chat, FARSHORE_RERANK_MODEL: "x", FARSHORE_RERANK_URL: "off" }), null);
  assert.equal(rerankConfig({ FARSHORE_RERANK_MODEL: "x", FARSHORE_RERANK_URL: "http://127.0.0.1:8000/v1/rerank" }).url, "http://127.0.0.1:8000/v1/rerank");
});

test("Pythia's search reads the whole library, and only questions about the myth are sent to it", async () => {
  const s = await searchLibrary("Who was the Pythia, the priestess of Apollo at Delphi?");
  assert.equal(s.passages.length, 3);
  assert.ok(s.passages.some(p => p.doc === "wiki-pythia"), s.passages.map(p => p.ref).join("; "));
  for (const q of ["Who was Scylla?", "Why did Poseidon hate Odysseus?", "Tell me about the Sirens", "Who are you?"]) assert.ok(asksAboutMyth(q), q);
  for (const q of ["Why did I lose to the Cyclops?", "What should I do at Scylla?", "How do I beat the Sirens?", "What is my best score?"]) assert.ok(!asksAboutMyth(q), q);
});

test("without the embedding service, retrieval falls back to keywords and says so", async () => {
  setOracleEmbedder(async () => { throw new Error("offline"); });
  setSimilarityModel(async () => { throw new Error("offline"); });
  const warn = console.warn;
  console.warn = () => {};
  try {
    const r = await retrieve("sirens", { query: "wax in the ears of the crew", random: seeded(2) });
    assert.equal(r.mode, "keyword");
    assert.equal(r.embedder, null);
    assert.ok(r.candidates.every(c => c.semantic === null));
    assert.equal(r.note, undefined, "no service configured, so nothing to report as down");
    assert.match(`${headerOf(PASSAGES.find(p => p.id === r.candidates[0].id))} ${PASSAGES.find(p => p.id === r.candidates[0].id).text}`, /wax/i);
    const meaning = await distinctMeaning(["a", "b", "c", "d"], 0);
    assert.equal(meaning.ok, true);
    assert.match(meaning.detail, /Skipped/);
  } finally {
    console.warn = warn;
    setOracleEmbedder(stubEmbedder());
    setSimilarityModel(stubSimilarity);
  }
});

test("while the library's index is still being built, a search uses keywords at once instead of waiting", async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const label = `slow-${process.pid}-${Date.now()}`;
  setOracleEmbedder(async () => ({ id: label, label, embed: async (texts, kind) => { if (kind === "document") await gate; return hashVectors(texts); } }));
  process.env.FARSHORE_INDEX_WAIT_MS = "40";
  try {
    const r = await retrieve("circe", { query: "Hermes gives Odysseus the herb moly", random: seeded(1) });
    assert.equal(r.mode, "keyword");
    assert.match(r.note, /still being built/);
    release();
    assert.equal(await indexReady(), true);
    assert.equal((await retrieve("circe", { query: "Hermes gives Odysseus the herb moly", random: seeded(1) })).mode, "hybrid", "meaning joins in once it is ready");
  } finally {
    delete process.env.FARSHORE_INDEX_WAIT_MS;
    setOracleEmbedder(stubEmbedder());
  }
});

test("if the embedding service stops answering mid-session, that question uses keywords and says why", async () => {
  setOracleEmbedder(stubEmbedder("stub-hash", { failQueries: true }));
  const warn = console.warn;
  console.warn = () => {};
  try {
    const r = await retrieve("cyclops", { query: "the false name Noman", random: seeded(5) });
    assert.equal(r.mode, "keyword");
    assert.match(r.note, /keywords only/);
    assert.equal(r.chosen.length, 3);
  } finally {
    console.warn = warn;
    setOracleEmbedder(stubEmbedder());
  }
});

test("the embedding service is the chat model's address with /embeddings, unless named or turned off", () => {
  const chat = "https://abc.trycloudflare.com/v1/chat/completions";
  assert.deepEqual(embeddingConfig({ FARSHORE_MODEL_URL: chat, FARSHORE_API_KEY: "k" }), { url: "https://abc.trycloudflare.com/v1/embeddings", model: "embeddinggemma:300m", key: "k" });
  assert.deepEqual(embeddingConfig({ FARSHORE_MODEL_URL: chat, FARSHORE_EMBED_URL: "http://127.0.0.1:11434/v1/embeddings", FARSHORE_EMBED_MODEL: "nomic-embed-text", FARSHORE_EMBED_KEY: "" }), { url: "http://127.0.0.1:11434/v1/embeddings", model: "nomic-embed-text", key: "" });
  assert.equal(embeddingConfig({ FARSHORE_MODEL_URL: chat, FARSHORE_EMBED_URL: "off" }), null);
  assert.equal(embeddingConfig({}), null);
  assert.equal(embeddingConfig({ FARSHORE_MODEL_URL: "https://api.example.com/generate" }), null, "no guess for an address that is not OpenAI-style");
});

test("each embedding model gets the retrieval prompts it was trained with, and its measured weight", () => {
  assert.equal(embedPrompt("embeddinggemma:300m", "query", "Who is Noman?"), "task: search result | query: Who is Noman?");
  assert.equal(embedPrompt("embeddinggemma:300m", "document", "Text."), "title: none | text: Text.");
  assert.equal(embedPrompt("embeddinggemma:300m", "document", "Text.", "Polyphemus — Ancient sources"), "title: Polyphemus — Ancient sources | text: Text.");
  assert.equal(embedPrompt("qwen3-embedding:4b", "document", "Text.", "Circe"), "Circe\nText.");
  assert.match(embedPrompt("qwen3-embedding:0.6b", "query", "Q?"), /^Instruct: [^\n]+\nQuery: Q\?$/);
  assert.equal(embedPrompt("qwen3-embedding:0.6b", "document", "Text."), "Text.");
  assert.equal(embedPrompt("nomic-embed-text", "query", "Q?"), "search_query: Q?");
  assert.equal(embedPrompt("all-minilm", "query", "Q?"), "Q?");
  assert.deepEqual(weightsFor("embeddinggemma:300m"), { semantic: 0.9, keyword: 0.1 });
  assert.deepEqual(weightsFor("qwen3-embedding:4b"), { semantic: 0.9, keyword: 0.1 });
  assert.deepEqual(weightsFor("nomic-embed-text"), { semantic: 0.7, keyword: 0.3 });
  assert.deepEqual(weightsFor(null), { semantic: 0, keyword: 1 });
});

test("the remote embedder sends the prompts in batches with the key, and returns unit vectors in order", async () => {
  const calls = [], oldFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.Authorization, body });
    // Out of order on purpose: the embedder sorts by index.
    return Response.json({ data: body.input.map((t, i) => ({ index: i, embedding: [t.length, 0, 3] })).reverse() });
  };
  try {
    const e = remoteEmbedder({ url: "https://abc.trycloudflare.com/v1/embeddings", model: "embeddinggemma:300m", key: "secret" });
    assert.equal(e.label, "embeddinggemma:300m");
    const texts = Array.from({ length: 70 }, (_, i) => "x".repeat(i + 1));
    const out = await e.embed(texts, "document");
    assert.equal(calls.length, 2, "70 texts go in batches of 64");
    assert.equal(calls[0].body.input.length, 64);
    assert.equal(calls[0].auth, "Bearer secret");
    assert.equal(calls[0].body.model, "embeddinggemma:300m");
    assert.equal(calls[0].body.input[0], "title: none | text: x");
    assert.equal(out.length, 70);
    assert.ok(out.every(v => Math.abs(Math.hypot(...v) - 1) < 1e-5));
    assert.ok(out[69][0] > out[0][0], "vectors stay in the order of the texts");
    globalThis.fetch = async () => new Response("no", { status: 401 });
    await assert.rejects(e.embed(["a"], "query"), /401/);
  } finally { globalThis.fetch = oldFetch; }
});

test("FARSHORE_ORACLE_MODEL writes the questions on the server's own service, not on a player's connection", () => {
  const keys = ["FARSHORE_MODEL_URL", "FARSHORE_MODEL_NAME", "FARSHORE_ORACLE_MODEL"], old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  Object.assign(process.env, { FARSHORE_MODEL_URL: "https://abc.trycloudflare.com/v1/chat/completions", FARSHORE_MODEL_NAME: "qwen3.5:9b", FARSHORE_ORACLE_MODEL: "gemma4:12b" });
  try {
    assert.equal(oracleModel(), "gemma4:12b");
    assert.equal(oracleModel({ url: process.env.FARSHORE_MODEL_URL, model: "qwen3.5:9b", key: "" }), "gemma4:12b");
    assert.equal(oracleModel({ url: "https://api.example.com/v1/chat/completions", model: "their-model", key: "k" }), "their-model");
    delete process.env.FARSHORE_ORACLE_MODEL;
    assert.equal(oracleModel(), "qwen3.5:9b");
  } finally {
    for (const k of keys) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

const lotus = PASSAGES.find(p => /Lotus-eaters, who live on a food/.test(p.text));
const other = PASSAGES.find(p => p.book === 9 && p.id !== lotus.id);
const good = () => ({
  question: "What did the people of that land live on?",
  options: ["A food that comes from a kind of flower", "Goat's milk and cheese", "Fish from the harbour", "Bread from Ithaca"],
  answer: 0,
  source: "P1",
  evidence: "the land of the Lotus-eaters, who live on a food that comes from a kind of flower",
  explanation: "They live on the lotus, a food that comes from a kind of flower.",
});

test("the server checks every claim before a question is shown", () => {
  assert.equal(verifyQuestion(good(), [lotus, other]).ok, true);
  const failed = (change, avoid = []) => verifyQuestion({ ...good(), ...change }, [lotus, other], avoid).checks.filter(c => !c.ok).map(c => c.id);
  assert.deepEqual(failed({ evidence: "the Lotus-eaters live on honey cakes and the milk of their goats" }), ["evidence"], "evidence not in the passage");
  assert.deepEqual(failed({ options: ["Bread", "Bread", "Fish", "Milk"] }).includes("options"), true, "duplicate options");
  assert.deepEqual(failed({ source: "P2" }), ["evidence"], "evidence cited from the wrong passage");
  assert.deepEqual(failed({ question: "Did they live on a food that comes from a kind of flower?" }), ["leak"], "answer given away");
  assert.deepEqual(failed({ question: "What was it" }), ["question"]);
  assert.deepEqual(failed({ options: ["Golden apples of the west", "Goat's milk and cheese", "Fish from the harbour", "Bread from Ithaca"] }), ["support"], "the answer's words are not in the text");
  assert.deepEqual(failed({}, ["What did the people of that land live on?"]), ["fresh"], "asked recently");
  assert.deepEqual(failed({}, [{ question: "Which plant did the scouts eat?", answer: "A food that comes from a kind of flower" }]), ["fresh"], "the same answer as a recent question");
  assert.deepEqual(failed({}, [{ question: "Who went to see what manner of men lived there?", answer: "Two of his company and a third man" }]), [], "a different answer, though some words are shared");
  assert.ok(sameAnswer("Noman", "The name Noman"), "a rare word shared: the same answer");
  assert.ok(!sameAnswer("Odysseus", "Odysseus himself"), "Odysseus answers many different questions");
  const noman = { ...good(), question: "What did Odysseus call himself?", options: ["Noman", "Aethon", "Outis the Bold", "Laertes"], evidence: "the Lotus-eaters, who live on a food that comes from a kind of flower" };
  assert.ok(verifyQuestion(noman, [lotus, other], [{ question: "Which false name fooled the giant?", answer: "The name Noman" }]).checks.some(c => c.id === "fresh" && !c.ok));
  assert.equal(verifyQuestion({ ...good(), source: "P3" }, [lotus, other]).source, null);
  assert.equal(normalize("“Noman,” he said—"), "noman he said");
});

test("the same fact asked in other words is set aside", async () => {
  const reply = { ...good(), question: "What false name did Odysseus give the Cyclops?", options: ["Noman", "Aethon", "Outis", "Laertes"] };
  const same = await differentQuestion(reply, [{ question: "What false name did Odysseus give the Cyclops in his cave?", answer: "Noman" }]);
  assert.equal(same.ok, false, same.detail);
  const fine = await differentQuestion(reply, [{ question: "Who gave Odysseus a veil to save him from drowning?", answer: "Ino" }]);
  assert.equal(fine.ok, true, fine.detail);
  assert.equal((await differentQuestion(reply, [])).ok, true);
  // The rule, on MiniLM similarities measured for real pairs (oracle.ts, SAME_FACT).
  assert.ok(sameFact(0.31, 0.80, true), "the bag of winds, asked two ways");
  assert.ok(sameFact(0.98, 0.63, false), "Scylla's six heads, reworded");
  assert.ok(!sameFact(0.35, 1.0, false), "Odysseus answers two different questions");
  assert.ok(!sameFact(0.87, 0.03, true), "Noman, then the olive stake: one cave, two facts");
  assert.ok(!sameFact(0.28, 0.64, false), "six heads, then three times a day");
});

test("a wrong option that means the same as the answer is set aside", async () => {
  const same = await distinctMeaning(["the wax in the ears of the crew", "wax in the crew's ears", "a song of Troy", "the mast"], 0);
  assert.equal(same.ok, false, same.detail);
  const fine = await distinctMeaning(["the wax in the ears of the crew", "a golden apple", "a song of Troy", "a broken oar"], 0);
  assert.equal(fine.ok, true, fine.detail);
  assert.ok(SAME_MEANING > 0.5 && SAME_MEANING < 1);
});

test("the server shuffles the options and keeps the right answer", () => {
  const options = ["right", "w1", "w2", "w3"];
  for (let seed = 1; seed < 30; seed++) {
    const s = shuffleOptions(options, 0, seeded(seed));
    assert.deepEqual([...s.options].sort(), [...options].sort());
    assert.equal(s.options[s.answer], "right");
  }
  const positions = new Set(Array.from({ length: 40 }, (_, i) => shuffleOptions(options, 0, seeded(i + 1)).answer));
  assert.ok(positions.size >= 3, "the answer does not always land in the same place");
});

test("the prompt carries only the retrieved passages, their sources and the recent questions with answers", () => {
  const reference = PASSAGES.find(p => p.doc === "wiki-lotus-eaters");
  const { system, user } = oraclePrompt("lotus", [lotus, other, reference], ["What did they eat?", { question: "Who led the scouts?", answer: "Odysseus" }], { style: "Ask why something happened, as the passage explains it." });
  assert.match(system, /from the passages given, and from nothing else/);
  assert.match(system, /ALREADY ASKED/);
  assert.match(user, /P1 \(Homer, Odyssey, Book IX, passage \d+\): /);
  assert.match(user, /P2 \(/);
  assert.match(user, /P3 \(Wikipedia, “Lotus-eaters”/);
  assert.match(user, /- What did they eat\?/);
  assert.match(user, /- Who led the scouts\? \(answer: Odysseus\)/);
  assert.match(user, /Kind of question, if P1 allows it: Ask why/);
  assert.deepEqual(ORACLE_SCHEMA.properties.source.enum, ["P1", "P2", "P3"]);
  assert.equal(ORACLE_SCHEMA.additionalProperties, false);
});

// A model stand-in that reads the real prompt and writes a question from P1.
function fakeModel({ bad = 0 } = {}) {
  let calls = 0;
  const fetcher = async (url, init) => {
    calls++;
    const body = JSON.parse(init.body);
    const user = body.messages[1].content;
    const p1 = user.match(/^P1 \(.*?\): (.+)$/m)[1];
    const sentence = (p1.match(/[^.!?]+[.!?]/g) ?? [p1]).map(s => s.trim()).find(s => s.split(/\s+/).length >= 6 && s.split(/\s+/).length <= 30) ?? p1.split(/\s+/).slice(0, 12).join(" ");
    // Always a word from its own evidence, not in the question, and unlike the wrong options to the stand-in
    // similarity model, so a well-behaved model's question passes every check.
    const question = "Which of these does the passage use?", wrong = ["trident", "chariot", "laurel"];
    const fits = w => tokens(w).length === 1 && tokens(sentence).includes(tokens(w)[0]) && !normalize(question).split(" ").includes(normalize(w)) && !wrong.includes(w.toLowerCase())
      && hashVectors([w, ...wrong]).slice(1).every(v => v.reduce((s, x, i) => s + x * hashVectors([w])[0][i], 0) < SAME_MEANING);
    const word = (sentence.match(/[A-Za-z]{6,}/g) ?? []).find(fits) ?? (sentence.match(/[A-Za-z]{4,}/g) ?? []).find(fits) ?? "Odysseus";
    const evidence = calls <= bad ? "words that appear nowhere in any passage at all" : sentence;
    const reply = { question, options: [word, ...wrong], answer: 0, source: "P1", evidence, explanation: `The passage says: ${sentence}` };
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  };
  return { fetcher, calls: () => calls };
}
const post = (body, origin) => new Request("http://localhost:3000/api/oracle", { method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) });
async function withModel(fetcher, callback) {
  const keys = ["FARSHORE_MODEL_URL", "FARSHORE_MODEL_NAME", "FARSHORE_API_KEY"], old = Object.fromEntries(keys.map(k => [k, process.env[k]])), oldFetch = globalThis.fetch;
  Object.assign(process.env, { FARSHORE_MODEL_URL: "http://127.0.0.1:11434/v1/chat/completions", FARSHORE_MODEL_NAME: "qwen3:4b-instruct", FARSHORE_API_KEY: "" });
  globalThis.fetch = fetcher;
  try { await callback(); } finally {
    globalThis.fetch = oldFetch;
    for (const k of keys) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
}

test("the Oracle answers with a checked question, its passage and the whole retrieval trace", async () => {
  const model = fakeModel();
  await withModel(model.fetcher, async () => {
    const res = await oraclePOST(post({ trialId: "cyclops", avoid: ["An old question?"] }));
    assert.equal(res.status, 200);
    const q = await res.json();
    assert.equal(q.options.length, 4);
    assert.ok(q.answer >= 0 && q.answer < 4);
    assert.ok(q.checks.every(c => c.ok), JSON.stringify(q.checks));
    assert.ok(q.checks.some(c => c.id === "meaning"));
    assert.ok(["odyssey", "reference", "lore"].includes(q.source.kind));
    assert.ok(q.source.work && q.source.licence);
    assert.ok(normalize(q.source.text).includes(normalize(q.evidence)));
    assert.equal(q.retrieval.mode, "hybrid");
    assert.equal(q.retrieval.chosen.length, 3);
    assert.ok(facetsFor("cyclops").some(f => f.id === q.retrieval.facet.id));
    assert.ok(q.generation.style.startsWith("Ask"));
    assert.equal(q.generation.model, "qwen3:4b-instruct");
    assert.equal(q.generation.rejected.length, q.generation.attempts - 1, "every earlier attempt is listed with its reasons");
    assert.equal(q.corpus.odyssey.gutenberg, 1727);
    assert.equal(q.corpus.odyssey.books, 24);
  });
  assert.ok(model.calls() >= 1 && model.calls() <= 3);
});

test("the client's recent questions steer the next one away from their passages and facets", async () => {
  const model = fakeModel();
  await withModel(model.fetcher, async () => {
    const facets = facetsFor("aeolus"), seen = candidatesFor("aeolus").slice(0, 8).map(p => p.id);
    const recent = seen.map((source, i) => ({ question: `Old question ${i}?`, answer: `answer ${i}`, source, facet: facets[i].id }));
    const q = await (await oraclePOST(post({ trialId: "aeolus", recent }))).json();
    assert.ok(q.checks.every(c => c.ok), JSON.stringify(q.checks));
    assert.ok(!seen.includes(q.source.id), "not from a passage asked about lately");
    assert.ok(!recent.slice(-Math.min(10, facets.length - 3)).some(r => r.facet === q.retrieval.facet.id), "not a recent facet");
    assert.ok(q.checks.some(c => c.id === "paraphrase"));
  });
});

test("a question that fails its checks is never shown: the Oracle tries again, then gives up with the reasons", async () => {
  const once = fakeModel({ bad: 1 });
  await withModel(once.fetcher, async () => {
    const q = await (await oraclePOST(post({ trialId: "sirens" }))).json();
    assert.equal(q.generation.attempts, 2);
    assert.deepEqual(q.generation.rejected, [{ attempt: 1, failed: ["Evidence is quoted from that passage"] }]);
  });
  const always = fakeModel({ bad: 99 });
  await withModel(always.fetcher, async () => {
    const res = await oraclePOST(post({ trialId: "bow" }));
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.equal(body.code, "invalid_question");
    assert.equal(body.rejected.length, 3);
    assert.ok(body.checks.some(c => c.id === "evidence" && !c.ok));
  });
  assert.equal(always.calls(), 3);
});

test("bad requests never reach the model, and failures are typed", async () => {
  await withModel(async () => assert.fail("contacted the model"), async () => {
    assert.equal((await oraclePOST(post({ trialId: "troy" }))).status, 400);
    assert.equal((await oraclePOST(post({ trialId: "lotus", extra: 1 }))).status, 400);
    assert.equal((await oraclePOST(post({ trialId: "lotus" }, "https://example.com"))).status, 403);
  });
  await withModel(async () => { throw new TypeError("offline"); }, async () => assert.equal((await oraclePOST(post({ trialId: "lotus" }))).status, 503));
  const keys = ["FARSHORE_MODEL_URL", "FARSHORE_MODEL_NAME"], old = keys.map(k => process.env[k]);
  for (const k of keys) delete process.env[k];
  try { assert.equal((await oraclePOST(post({ trialId: "lotus" }))).status, 503); }
  finally { keys.forEach((k, i) => { if (old[i] !== undefined) process.env[k] = old[i]; }); }
});

test("test mode builds a checked question from real retrieval, without a model", async () => {
  const q = await mockQuestion("circe", seeded(4));
  assert.equal(q.mock, true);
  assert.ok(q.checks.every(c => c.ok), JSON.stringify(q.checks.filter(c => !c.ok)));
  assert.match(q.question, /____/);
  const res = await mockOracle(new Request("http://localhost/api/oracle", { method: "POST", body: JSON.stringify({ trialId: "aeolus", recent: [{ question: "Old?", source: "odyssey-10-1" }] }) }), "success");
  assert.equal(res.status, 200);
  assert.notEqual((await res.json()).source.id, "odyssey-10-1");
  assert.equal((await mockOracle(new Request("http://localhost/api/oracle", { method: "POST", body: JSON.stringify({ trialId: "aeolus" }) }), "error")).status, 503);
  assert.equal((await mockOracle(new Request("http://localhost/api/oracle", { method: "POST", body: JSON.stringify({ trialId: "aeolus" }) }), "uncertain")).status, 422);
  assert.equal((await mockOracle(new Request("http://localhost/api/oracle", { method: "POST", body: JSON.stringify({ trialId: "nowhere" }) }), "success")).status, 400);
});
