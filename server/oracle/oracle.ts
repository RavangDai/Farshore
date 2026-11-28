import { createHash, randomInt } from "node:crypto";
import { z } from "zod/v3";
import { trialFor, type TrialId } from "../../src/lib/arcade/arcade.ts";
import { chatJson, ModelError } from "../lib/chat.ts";
import type { ModelConnection } from "../turn.ts";
import { GET as arcadeGET } from "../arcade.ts";
import { oracleModel } from "./config.ts";
import { LIBRARY, bookTitle, cosine, documentShare, embedTexts, facetsFor, overlap, retrieve, tokens, warmIndex, type Facet, type Passage, type Retrieval } from "./retrieval.ts";

/**
 * The Oracle's Key: a multiple-choice question written by retrieval-augmented
 * generation before an encounter. Retrieval (retrieval.ts) picks a facet of
 * the trial the player has not met lately and finds three passages about it
 * in Homer, Bulfinch and the encyclopedia, leaving out what recent questions
 * came from; the connected model writes one question from them, citing the
 * passage and quoting its evidence; this file checks every claim against the
 * passage text, and checks that the question is not a recent one in other
 * words, before the player sees it, and shuffles the options itself. A
 * question that fails a check is never shown: the model tries again on other
 * passages, up to three times.
 */

const TRIALS = ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"] as const;
const recentItem = z.object({ question: z.string().max(240), answer: z.string().max(120).optional(), source: z.string().max(80).optional(), facet: z.string().max(200).optional() }).strict();
const input = z.object({ trialId: z.enum(TRIALS), avoid: z.array(z.string().max(240)).max(12).optional(), recent: z.array(recentItem).max(16).optional() }).strict();
export type OracleInput = z.infer<typeof input>;
/** A question asked recently on this device: what it asked, its answer, where it came from. */
export type RecentQuestion = z.infer<typeof recentItem>;

const SOURCES = ["P1", "P2", "P3"] as const;
export const ORACLE_SCHEMA = {
  type: "object",
  properties: {
    question: { type: "string", maxLength: 200 },
    options: { type: "array", items: { type: "string", maxLength: 90 }, minItems: 4, maxItems: 4 },
    answer: { type: "integer", enum: [0, 1, 2, 3] },
    source: { type: "string", enum: [...SOURCES] },
    evidence: { type: "string", maxLength: 300 },
    explanation: { type: "string", maxLength: 240 },
  },
  required: ["question", "options", "answer", "source", "evidence", "explanation"],
  additionalProperties: false,
};
const reply = z.object({
  question: z.string().max(400),
  options: z.array(z.string().max(200)).length(4),
  answer: z.number().int().min(0).max(3),
  source: z.enum(SOURCES),
  evidence: z.string().max(600),
  explanation: z.string().max(600),
}).strict();
export type OracleReply = z.infer<typeof reply>;

/** Kinds of question, one suggested each time, so the questions do not all take one shape. */
export const STYLES = [
  "Ask who did something, or to whom it was done.",
  "Ask what thing, object or creature the passage names.",
  "Ask where something happened, or where a place is said to be.",
  "Ask why something happened, as the passage explains it.",
  "Ask what came of an action: what happened next.",
  "Ask how something was done.",
  "Ask which one of four short statements the passage supports.",
];
const SOURCE_STYLE = "Ask what a named writer, work or tradition says, naming it in the question.";

const asRecent = (items: readonly (RecentQuestion | string)[]) => items.map(i => (typeof i === "string" ? { question: i } : i));
const passageLine = (p: Passage, i: number) => `P${i + 1} (${p.kind === "odyssey" ? `Homer, Odyssey, ${p.ref}` : p.kind === "lore" ? p.ref : `${p.work}${p.section && p.section !== "Introduction" ? `, ${p.section}` : ""}`}): ${p.text}`;

export function oraclePrompt(trialId: TrialId, passages: Passage[], recent: readonly (RecentQuestion | string)[] = [], options: { style?: string; setAside?: string } = {}) {
  const trial = trialFor(trialId), asked = asRecent(recent);
  const system = `You are the Oracle in FARSHORE, an arcade game based on Homer's Odyssey. Before Odysseus may enter "${trial.title}", you test him with one multiple-choice question.
Write the question from the passages given, and from nothing else. Ask about P1: it was chosen for this question. The other passages help you understand it and find wrong options that sound right; ask from one of them only if P1 holds nothing that can be asked.
The passages come from Homer's Odyssey, from later retellings, or from an encyclopedia. Ask what the passage itself says. When it reports what one writer or tradition says, name that writer or tradition in the question.
Ask about one specific fact: a name, a thing, a place, a number, a reason or a consequence. Not about feelings, themes or the passage's wording. It must be answerable from that one passage.
Give exactly four short options: one correct, and three plausible but clearly wrong according to that passage.
"answer" is the index (0 to 3) of the correct option. "source" names the passage it comes from (P1, P2 or P3).
"evidence" must be copied word for word from that passage: one phrase or sentence, at most 30 words, that shows the answer is right.
"explanation" is one sentence for the player, after they answer.
Use the names as the passages write them. Do not ask about passage numbers, books, translators or article titles. Do not put the answer in the question.
Never ask again about a fact listed under ALREADY ASKED, in any wording, and never make one of its answers the correct answer.`;
  const user = [
    `Encounter: ${trial.title} (${trial.character})`,
    ...passages.map(passageLine),
    options.style ? `Kind of question, if P1 allows it: ${options.style}` : "",
    asked.length ? `ALREADY ASKED:\n${asked.map(q => `- ${q.question}${q.answer ? ` (answer: ${q.answer})` : ""}`).join("\n")}` : "",
    options.setAside ? `Your last question was set aside: ${options.setAside}. Write a different one.` : "",
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

/** Lower case, straight quotes, no punctuation, single spaces: how quotes are compared with the passage. */
export const normalize = (s: string) => s.toLowerCase().replace(/[‘’`']/g, "").replace(/[“”"]/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const wordCount = (s: string) => normalize(s).split(" ").filter(Boolean).length;
/**
 * Two answers are the same answer when they share a word that is rare in the
 * library: "Noman" and "The name Noman", or "moly" and "the herb moly". A
 * common name such as Odysseus answers many different questions, so sharing
 * it proves nothing.
 */
export const RARE_WORD = 0.02;
export function sameAnswer(a: string, b: string) {
  const mine = new Set(tokens(a));
  return tokens(b).some(w => mine.has(w) && documentShare(w) < RARE_WORD);
}

export type OracleCheck = { id: string; label: string; ok: boolean; detail: string };

/** Every check the server makes on a question before it is shown, except those that need a model. */
export function verifyQuestion(r: OracleReply, passages: Passage[], recentItems: readonly (RecentQuestion | string)[] = []): { ok: boolean; checks: OracleCheck[]; source: Passage | null } {
  const checks: OracleCheck[] = [], recent = asRecent(recentItems);
  const add = (id: string, label: string, ok: boolean, detail: string) => checks.push({ id, label, ok, detail });
  const options = r.options.map(o => o.trim());
  const distinct = new Set(options.map(normalize)).size === 4;
  add("options", "Four distinct options", options.every(o => o.length > 0 && o.length <= 90) && distinct, distinct ? "4 options, none empty or repeated" : "Two options are the same");
  const question = r.question.trim();
  add("question", "A real question", question.length >= 10 && question.length <= 200 && question.endsWith("?"), `${question.length} characters${question.endsWith("?") ? "" : ", no question mark"}`);
  const sourceIndex = SOURCES.indexOf(r.source), source = passages[sourceIndex] ?? null;
  add("source", "Cites a retrieved passage", !!source, source ? `${r.source}: ${source.ref}` : `${r.source} was not retrieved`);
  const evidence = normalize(r.evidence), n = wordCount(r.evidence);
  const quoted = !!source && n >= 4 && n <= 40 && normalize(source.text).includes(evidence);
  add("evidence", "Evidence is quoted from that passage", quoted, quoted ? `${n} words found verbatim` : n < 4 ? "Evidence too short" : n > 40 ? "Evidence too long" : "Evidence not found in the passage");
  const correct = options[r.answer] ?? "", key = new Set(tokens(correct));
  const inEvidence = [...key].filter(w => tokens(r.evidence).includes(w)), inPassage = source ? [...key].filter(w => tokens(source.text).includes(w)) : [];
  add("support", "The answer is in the text", inEvidence.length > 0 || inPassage.length > 0, inEvidence.length ? `“${inEvidence.slice(0, 3).join(", ")}” in the evidence` : inPassage.length ? `“${inPassage.slice(0, 3).join(", ")}” in the passage` : "None of the answer's words are in the passage");
  const leaked = normalize(correct).length >= 4 && normalize(question).includes(normalize(correct));
  add("leak", "The question does not give the answer away", !leaked, leaked ? "The correct option appears in the question" : "Answer not in the question");
  const repeat = recent.find(a => normalize(a.question) === normalize(question));
  const reused = recent.find(a => a.answer && sameAnswer(a.answer, correct));
  add("fresh", "Not a question asked recently", !repeat && !reused,
    repeat ? "Asked recently, word for word" : reused ? `Its answer, “${correct}”, answered a recent question` : recent.length ? `Differs from the last ${recent.length}` : "First question");
  return { ok: checks.every(c => c.ok), checks, source };
}

/** Above this similarity, a wrong option says the same thing as the right one. */
export const SAME_MEANING = 0.85;
/**
 * When two questions ask the same fact, by MiniLM similarity of the questions
 * (q) and of their answers (a), measured separately. Calibrated on 7 pairs that
 * ask one fact in other words and 7 that do not (2026-11-28): every paraphrase
 * had a ≥ 0.63, every different fact a ≤ 0.28 (0.64 for two numbers). Question
 * and answer as one text separated them badly (0.51–0.95 against 0.33–0.78).
 * An answer the library uses everywhere ("Odysseus") needs closer questions.
 */
export const SAME_FACT = { question: 0.9, answer: 0.7, withRareAnswer: 0.3, withCommonAnswer: 0.6, nearAnswer: 0.6, nearQuestion: 0.85 };
export function sameFact(q: number, a: number, rareAnswer: boolean) {
  return q >= SAME_FACT.question
    || (a >= SAME_FACT.answer && q >= (rareAnswer ? SAME_FACT.withRareAnswer : SAME_FACT.withCommonAnswer))
    || (a >= SAME_FACT.nearAnswer && q >= SAME_FACT.nearQuestion);
}
const rare = (answer: string) => tokens(answer).some(w => documentShare(w) < RARE_WORD);

/**
 * A wrong option must not mean the same as the right one. Measured with
 * all-MiniLM-L6-v2 in this server (retrieval.ts, embedTexts): e.g. "Plug his
 * men's ears with wax and bind himself to the mast" against "Bind himself to
 * the mast and keep his ears covered with wax" scores 0.88 and is set aside.
 * Skipped (and said so) while that model is unavailable. It cannot catch every ambiguity: a wrong option that is
 * true in other words can still score low.
 */
export async function distinctMeaning(options: string[], answer: number): Promise<OracleCheck> {
  const label = "No wrong option means the same as the answer";
  const vectors = await embedTexts(options.map(o => o.trim()));
  if (!vectors) return { id: "meaning", label, ok: true, detail: "Skipped: the embedding model is not available" };
  const closest = Math.max(...vectors.map((v, i) => (i === answer ? -1 : cosine(v, vectors[answer]))));
  return { id: "meaning", label, ok: closest < SAME_MEANING, detail: `Closest wrong option ${closest.toFixed(2)} similar (limit ${SAME_MEANING})` };
}

/**
 * The same fact asked in other words is still the same question: "What name
 * did Odysseus give the Cyclops?" and "Which false name fooled Polyphemus?",
 * both answered "Noman". Each recent question and its answer are compared with
 * this one's, the questions and the answers apart (MiniLM; shared words when it
 * cannot load), and judged by sameFact.
 */
export async function differentQuestion(r: OracleReply, recentItems: readonly (RecentQuestion | string)[]): Promise<OracleCheck> {
  const label = "Not a recent question in other words", recent = asRecent(recentItems);
  if (!recent.length) return { id: "paraphrase", label, ok: true, detail: "No recent questions on this trial" };
  const answer = r.options[r.answer]?.trim() ?? "", isRare = rare(answer);
  const texts = [r.question.trim(), answer, ...recent.flatMap(q => [q.question.trim(), q.answer?.trim() || ""])];
  const vectors = await embedTexts(texts);
  const similarity = (i: number, j: number) => (vectors ? cosine(vectors[i], vectors[j]) : overlap(texts[i], texts[j]));
  const pairs = recent.map((q, k) => ({ q: similarity(0, 2 + 2 * k), a: q.answer?.trim() ? similarity(1, 3 + 2 * k) : 0, question: q.question }));
  const repeat = pairs.find(p => (vectors ? sameFact(p.q, p.a, isRare) : p.q >= 0.6 || (p.a >= 0.6 && p.q >= 0.3)));
  const closest = pairs.reduce((a, b) => (b.q + b.a > a.q + a.a ? b : a));
  return repeat
    ? { id: "paraphrase", label, ok: false, detail: `The same fact as “${repeat.question}” (question ${repeat.q.toFixed(2)}, answer ${repeat.a.toFixed(2)} similar)` }
    : { id: "paraphrase", label, ok: true, detail: `Closest recent: question ${closest.q.toFixed(2)}, answer ${closest.a.toFixed(2)} similar${vectors ? "" : " (shared words)"}` };
}

/** Shuffles the options on the server; the model's order is never shown. */
export function shuffleOptions(options: string[], answer: number, random: (max: number) => number = randomInt) {
  const order = options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = random(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  return { options: order.map(i => options[i].trim()), answer: order.indexOf(answer) };
}

export type OracleSource = { id: string; ref: string; kind: Passage["kind"]; url: string; text: string; bookTitle: string; label: string; work: string; licence: string; doc: string; section?: string };
export type OracleQuestion = {
  id: string;
  trialId: TrialId;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  evidence: string;
  source: OracleSource;
  retrieval: Omit<Retrieval, "chosen"> & { chosen: { label: string; id: string; ref: string; work: string }[] };
  generation: { model: string; ms: number; attempts: number; temperature: number; style: string; rejected?: { attempt: number; failed: string[] }[] };
  checks: OracleCheck[];
  corpus: typeof LIBRARY;
  ms: number;
  mock?: boolean;
};

const TEMPERATURE = 0.8, ATTEMPTS = 3, BUDGET_MS = 150_000;

/** The question as the client receives it, once it has passed every check. */
export function oracleResponse(trialId: TrialId, r: OracleReply, retrieval: Retrieval, checked: ReturnType<typeof verifyQuestion>, generation: OracleQuestion["generation"], started: number, random?: (max: number) => number): OracleQuestion {
  const source = checked.source!, shuffled = shuffleOptions(r.options, r.answer, random);
  const { chosen, ...trace } = retrieval;
  return {
    id: createHash("sha256").update(trialId + r.question).digest("hex").slice(0, 12),
    trialId,
    question: r.question.trim(),
    options: shuffled.options,
    answer: shuffled.answer,
    explanation: r.explanation.trim(),
    evidence: r.evidence.trim(),
    source: { id: source.id, ref: source.ref, kind: source.kind, url: source.url, text: source.text, bookTitle: source.kind === "odyssey" ? bookTitle(source.book) : "", label: r.source, work: source.work, licence: source.licence, doc: source.doc, ...(source.section ? { section: source.section } : {}) },
    retrieval: { ...trace, chosen: chosen.map((p, i) => ({ label: `P${i + 1}`, id: p.id, ref: p.ref, work: p.work })) },
    generation,
    checks: checked.checks,
    corpus: LIBRARY,
    ms: Math.round(performance.now() - started),
  };
}

/** Which recent questions the next one must differ from, and what they came from. */
function memoryOf(data: OracleInput) {
  const recent: RecentQuestion[] = [...(data.avoid ?? []).map(question => ({ question })), ...(data.recent ?? [])];
  // The last few facets are skipped, leaving at least three to choose from.
  const skip = Math.max(0, Math.min(10, facetsFor(data.trialId).length - 3)), facets = recent.map(r => r.facet).filter((f): f is string => !!f);
  return {
    recent,
    seen: [...new Set(recent.map(r => r.source).filter((s): s is string => !!s))],
    recentFacets: skip ? facets.slice(-skip) : [],
  };
}

/**
 * Test mode (the mock AI service): real retrieval, but the question is built
 * without a model, by blanking one word of a sentence from the top passage.
 * It passes the same checks and shuffle, so the inspector stays real.
 */
export async function mockQuestion(trialId: TrialId, random: (max: number) => number = randomInt, recentItems: RecentQuestion[] = []): Promise<OracleQuestion> {
  const started = performance.now();
  const memory = memoryOf({ trialId, recent: recentItems });
  const retrieval = await retrieve(trialId, { random, seen: memory.seen, recentFacets: memory.recentFacets });
  const source = retrieval.chosen[0];
  const room = 200 - 70 - source.ref.length;
  // A line short enough for the question to stay under 200 characters.
  const sentences = (source.text.match(/[^.!?]+[.!?]+[”’]*/g) ?? [source.text]).map(s => s.trim()).filter(s => wordCount(s) >= 8 && s.length <= room);
  const own = new Set(tokens(source.text));
  const elsewhere = [...new Set(retrieval.chosen.slice(1).flatMap(p => p.text.match(/(?<![A-Za-z])[a-z]{5,}(?![A-Za-z])/g) ?? []))].filter(w => !own.has(tokens(w)[0]) && tokens(w).length === 1);
  const build = (line: string, word: string): OracleReply => {
    const distractors = [...elsewhere, "harbour", "trident", "chariot", "laurel", "javelin"].filter(w => normalize(w) !== normalize(word)).slice(0, 3);
    return {
      question: `Test mode: which word completes this line from ${source.ref}: “${line.replace(word, "____")}”?`,
      options: [word, ...distractors],
      answer: 0,
      source: "P1",
      evidence: line,
      explanation: `${source.ref} reads: “${line}”`,
    };
  };
  // The first line and word that pass every check: a word that appears once in its line, so blanking it gives nothing away.
  // Whole sentences first, then shorter clauses from anywhere in the passage.
  const clauses = source.text.split(/[.;:!?]\s+|,\s+(?=[a-z])/).map(c => c.trim()).filter(c => wordCount(c) >= 6 && c.length <= room);
  const lines = [...sentences, ...clauses, source.text.split(/\s+/).slice(0, 20).join(" ")].map(s => s.replace(/^[“"‘']+|[”"’']+$/g, "").trim());
  let r = build(lines[0], "Odysseus"), checked = verifyQuestion(r, retrieval.chosen, memory.recent);
  search: for (const line of lines) {
    for (const word of line.match(/[A-Za-z][a-z]{4,}/g) ?? []) {
      if (tokens(word).length !== 1 || line.toLowerCase().split(word.toLowerCase()).length !== 2) continue;
      const candidate = build(line, word), result = verifyQuestion(candidate, retrieval.chosen, memory.recent);
      if (result.ok) { r = candidate; checked = result; break search; }
    }
  }
  return { ...oracleResponse(trialId, r, retrieval, checked, { model: "mock-ai (test mode)", ms: 0, attempts: 1, temperature: 0, style: "Test mode: complete the line" }, started, random), mock: true };
}

export { oracleModel };

/**
 * The model status, as /api/arcade reports it. Asking also starts building the
 * passage index, which takes about a minute on a processor (seconds on a GPU),
 * so it is ready before the first briefing.
 */
export async function GET(connection?: ModelConnection) {
  const response = await arcadeGET(connection);
  warmIndex();
  return response;
}

export async function POST(request: Request, connection?: ModelConnection) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "The Oracle answers only Farshore." }, { status: 403 });
  let data: OracleInput;
  try {
    const raw = await request.text();
    if (raw.length > 12_000) return Response.json({ error: "That request is too large." }, { status: 413 });
    data = input.parse(JSON.parse(raw));
  } catch { return Response.json({ error: "Choose one of the eight trials." }, { status: 400 }); }
  const url = connection ? connection.url : process.env.FARSHORE_MODEL_URL;
  const model = oracleModel(connection);
  const key = connection ? connection.key : process.env.FARSHORE_API_KEY;
  if (!url || !model) return Response.json({ error: "The Oracle needs a connected model to write its question." }, { status: 503 });
  const started = performance.now(), memory = memoryOf(data);
  let lastChecks: OracleCheck[] = [];
  const rejected: { attempt: number; failed: string[] }[] = [], tried: string[] = [], facetsTried: string[] = [];
  try {
    let retrieval = await retrieve(data.trialId, { seen: memory.seen, recentFacets: memory.recentFacets });
    let setAside = "";
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      if (attempt > 1) {
        const failed = rejected.at(-1)?.failed ?? [];
        // A repeat needs another facet; any other failure, other passages on the same one.
        const repeat = failed.some(f => /recent/i.test(f));
        retrieval = await retrieve(data.trialId, { seen: memory.seen, exclude: tried, ...(repeat ? { recentFacets: [...memory.recentFacets, ...facetsTried] } : { facet: retrieval.facet }) });
      }
      facetsTried.push(retrieval.facet.id);
      tried.push(retrieval.chosen[0].id);
      const styles = retrieval.chosen[0].kind === "reference" ? [...STYLES, SOURCE_STYLE] : STYLES;
      const style = styles[randomInt(styles.length)];
      const { system, user } = oraclePrompt(data.trialId, retrieval.chosen, memory.recent, { style, setAside });
      const asked = performance.now();
      const raw = await chatJson({
        connection: { url, model, key }, name: "farshore_oracle", schema: ORACLE_SCHEMA, system, user,
        maxTokens: 360, temperature: TEMPERATURE,
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(90_000)]),
      });
      const parsed = reply.safeParse(raw);
      if (!parsed.success) {
        lastChecks = [{ id: "shape", label: "The reply has the question's shape", ok: false, detail: "Missing or malformed fields" }];
        rejected.push({ attempt, failed: ["The reply has the question's shape"] });
        setAside = "it did not have the question's shape";
        continue;
      }
      const checked = verifyQuestion(parsed.data, retrieval.chosen, memory.recent);
      if (checked.source) tried.push(checked.source.id);
      for (const check of [differentQuestion, (r: OracleReply) => distinctMeaning(r.options, r.answer)]) {
        if (!checked.ok) break;
        const result = await check(parsed.data, memory.recent);
        checked.checks.push(result);
        checked.ok = result.ok;
      }
      lastChecks = checked.checks;
      if (checked.ok) {
        const generation = { model, ms: Math.round(performance.now() - asked), attempts: attempt, temperature: TEMPERATURE, style, rejected };
        return Response.json(oracleResponse(data.trialId, parsed.data, retrieval, checked, generation, started), { headers: { "Cache-Control": "no-store" } });
      }
      const failed = checked.checks.filter(c => !c.ok);
      rejected.push({ attempt, failed: failed.map(c => c.label) });
      setAside = failed.map(c => `${c.label.toLowerCase()} failed (${c.detail})`).join("; ");
      if (performance.now() - started > BUDGET_MS) break;
    }
    return Response.json({ error: "The Oracle's question could not be checked against the text, so it was set aside. Ask again.", code: "invalid_question", checks: lastChecks, rejected }, { status: 422 });
  } catch (error) {
    const cancelled = request.signal.aborted;
    const timeout = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
    const invalid = error instanceof SyntaxError || error instanceof z.ZodError;
    const busy = error instanceof ModelError && error.code === "busy";
    return Response.json(
      { error: cancelled ? "Question cancelled." : timeout ? "The Oracle took too long. Ask again in a moment." : invalid ? "The Oracle's reply could not be read, so it was set aside. Ask again." : busy ? "The model is busy. Ask again in a moment." : "The Oracle cannot be reached. Check the model service.", code: cancelled ? "cancelled" : timeout ? "timeout" : invalid ? "invalid_question" : busy ? "busy" : "unreachable" },
      { status: cancelled ? 499 : timeout ? 504 : invalid ? 422 : busy ? 429 : 503 },
    );
  }
}

export type { Facet };
