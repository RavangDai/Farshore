// What the Oracle may say. A model's words reach the player one sentence at a
// time, and only once the game has checked each against the record: a number
// the facts do not contain, or a claim of progress the save contradicts, is set
// aside. Pure functions, shared by the server and the tests.

import type { TrialId } from "../arcade/arcade.ts";
import { ALIASES } from "./context.ts";

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const WORD: Record<string, number> = { ...Object.fromEntries(ONES.map((w, i) => [w, i])), ...TENS, once: 1, twice: 2, thrice: 3, hundred: 100, dozen: 12 };
const WORDS = new RegExp(`\\b(${Object.keys(TENS).join("|")})[- ](${ONES.slice(1, 10).join("|")})\\b|\\b(${Object.keys(WORD).join("|")})\\b`, "gi");
const DIGITS = /\d+(?:[.,]\d+)?/g;

/** Every number a text states, in digits. */
export const digitsIn = (text: string) => (text.match(DIGITS) ?? []).map(n => Number(n.replace(",", ".")));
/** Every number a text states in words: "forty-two", "twice". */
export const wordNumbers = (text: string) => [...text.matchAll(WORDS)].map(m => (m[1] ? TENS[m[1].toLowerCase()] + WORD[m[2].toLowerCase()] : WORD[m[3].toLowerCase()]));

/** The numbers the facts make available, with whole-number roundings. */
export function numbersOf(texts: string[]): Set<number> {
  const out = new Set<number>();
  for (const t of texts) for (const n of [...digitsIn(t), ...wordNumbers(t)]) { out.add(n); out.add(Math.round(n)); }
  return out;
}

/** Number words are also ordinary poetry ("two paths"); they are only checked where a sentence speaks of the player's record. */
const RECORD = /\b(attempts?|times?|tries|rounds?|seconds?|minutes?|defeats?|deaths?|died|fell|fallen|fail\w*|los[st]\w*|victor\w*|won|wins?|trials?|hits?|struck|strikes?|per ?cent|sailors?|arrows?|axes|notes?|melod\w+|lanes?|shores?|heads?|boulders?|days?|visits?|voyages?)\b/i;
const YOU = /\b(you|your|yours|thy|thou|thee|odysseus)\b/i;

/** The first number in a sentence that the record does not hold, or null. */
export function strayNumber(sentence: string, allowed: Set<number>): number | null {
  for (const n of digitsIn(sentence)) if (!allowed.has(n)) return n;
  if (YOU.test(sentence) && RECORD.test(sentence)) for (const n of wordNumbers(sentence)) if (n !== 1 && !allowed.has(n)) return n;
  return null;
}

const STOP = new Set(["your", "with", "that", "this", "have", "from", "average", "time", "times", "recorded", "record", "when", "were", "they", "them", "their", "than", "into", "only", "each", "round", "rounds", "more", "less", "most", "until", "after", "before", "still", "there", "where", "percent", "cent", "seconds", "second"]);
/** The words that carry a line's meaning, cut to their stems so "defeated" meets "defeat". */
const gist = (text: string) => new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(w => !STOP.has(w)).map(w => w.slice(0, 5)));
/** The figures in a text that carry a unit: "68%", "forty-two seconds". */
function figures(text: string): { unit: "%" | "s"; n: number }[] {
  const spelled = text.replace(WORDS, (w, ten, one, single) => String(ten ? TENS[ten.toLowerCase()] + WORD[one.toLowerCase()] : WORD[single.toLowerCase()] ?? w));
  return [...spelled.matchAll(/(\d+(?:\.\d+)?)\s*(%|per ?cent|seconds?\b)/gi)].map(m => ({ unit: /^s/i.test(m[2]) ? "s" as const : "%" as const, n: Number(m[1]) }));
}

/**
 * A real figure spoken of the wrong thing: 62% of the way to daylight is not
 * 62% of the run in the left lane. Among the record's lines in the same unit,
 * the one closest to what the clause is about must be one that holds the figure.
 */
export function misplacedFigure(sentence: string, record: readonly string[]): number | null {
  const whole = gist(sentence), lines = record.map(l => ({ figures: figures(l), gist: gist(l) }));
  for (const clause of sentence.split(/[,;:]\s+|\s+(?:and|but|while|yet)\s+/)) for (const f of figures(clause)) {
    const pool = lines.filter(l => l.figures.some(x => x.unit === f.unit)), holds = (l: (typeof lines)[number]) => l.figures.some(x => x.unit === f.unit && x.n === f.n);
    // A figure the record does not hold at all is strayNumber's to refuse.
    if (!pool.some(holds)) continue;
    const nearest = (about: Set<string>) => { const score = (l: (typeof lines)[number]) => [...l.gist].filter(w => about.has(w)).length; return { mine: Math.max(0, ...pool.filter(holds).map(score)), best: Math.max(0, ...pool.map(score)) }; };
    let { mine, best } = nearest(gist(clause));
    if (best === 0) ({ mine, best } = nearest(whole));
    if (mine === 0 || mine < best) return f.n;
  }
  return null;
}

/** Arithmetic the record never did: "less than half of what it was". */
export const COMPUTED = /\b(?:(?:less|more) than|only|barely|nearly|almost) (?:a )?(?:half|third|quarter|twice|double)\b|\bhalf (?:of what|as)\b|\b(?:twice|double|triple|thrice) (?:as|what|the)\b|\b(?:doubled|halved|tripled)\b/i;

const TRIUMPH = /\byou(?:'ve| have| had)?\s+(?:already\s+|once\s+|now\s+|at last\s+|finally\s+)?(conquer\w*|defeated|bested|beaten|beat|clear(?:ed)?|overc[ao]me|surviv\w+|escaped|mastered|passed|won|outran|outwitted|silenced|crossed)\b/i;
const NEVER = /\byou (?:have |'ve )?(?:never|not yet|yet to) (?:faced?|met|entered|tried|attempted|set foot)/i;

/** The trial a sentence wrongly says the player has overcome (or never met), if it says so. */
export function falseProgress(sentence: string, cleared: readonly TrialId[], attempted: readonly TrialId[]): TrialId | null {
  const named = (Object.keys(ALIASES) as TrialId[]).filter(id => PROPER[id].test(sentence));
  if (named.length !== 1) return null;
  const id = named[0];
  // "until", "if" or "may" before the claim, and questions, are not claims; a hedge after it changes nothing.
  const claim = TRIUMPH.exec(sentence);
  if (claim && !/\b(not|never|until|unless|if|when|before|yet|could|would|might|may|shall|will|as though)\b/i.test(sentence.slice(0, claim.index + 3)) && !sentence.trim().endsWith("?") && !cleared.includes(id)) return id;
  if (NEVER.test(sentence) && attempted.includes(id)) return id;
  return null;
}
/** Proper names only: "wind" or "bow" alone is too ordinary a word to accuse a sentence over. */
const PROPER: Record<TrialId, RegExp> = {
  lotus: /\blotus\b/i, cyclops: /\b(cyclops|polyphemus)\b/i, aeolus: /\baeolus\b/i, circe: /\bcirce\b/i, sirens: /\bsirens?\b/i,
  scylla: /\b(scylla|charybdis)\b/i, calypso: /\bcalypso\b/i, bow: /\b(antinous|palace of ithaca|twelve axes)\b/i,
};

/** Tidies one spoken sentence: no markup, stage directions, emoji, speaker labels or wrapping quotes. */
export function cleanSentence(text: string): string {
  return text
    .replace(/\*[^*]{0,80}\*/g, " ").replace(/\([^)]{0,60}(?:smiles?|pauses?|whispers?|sighs?|softly|breath)[^)]{0,60}\)/gi, " ")
    .replace(/https?:\/\/\S+/g, "").replace(/[*_#`~<>[\]{}|]/g, "").replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/^\s*(pythia|oracle|the oracle|assistant)\s*:\s*/i, "").replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ")
    .replace(/^["“”'\s]+|["“”\s]+$/g, "").trim();
}

/** Splits off every finished sentence from the front of a growing text. */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let rest = buffer;
  for (;;) {
    // A full stop inside a number or an initial is not an ending; a newline is.
    const m = /^[\s\S]*?(?:[.!?…]+["'”’)]*(?=\s)|\n+)/.exec(rest);
    if (!m) break;
    const piece = m[0].trim();
    rest = rest.slice(m[0].length);
    if (piece && /\p{L}/u.test(piece)) {
      // A fragment ("Ah.") travels with the sentence after it.
      if (sentences.length && sentences[sentences.length - 1].length < 14) sentences[sentences.length - 1] += ` ${piece}`;
      else sentences.push(piece);
    }
  }
  return { sentences, rest };
}

/** Strips a reasoning model's private thinking from a stream, whatever way the tags are split between chunks. */
export class ThinkFilter {
  private hidden = false;
  private held = "";
  push(chunk: string): string {
    let text = this.held + chunk, out = "";
    this.held = "";
    while (text) {
      const tag = this.hidden ? "</think>" : "<think>", at = text.toLowerCase().indexOf(tag);
      if (at >= 0) {
        if (!this.hidden) out += text.slice(0, at);
        this.hidden = !this.hidden;
        text = text.slice(at + tag.length);
        continue;
      }
      // The end may be the start of a tag: keep it until the next chunk says.
      let keep = 0;
      for (let n = Math.min(tag.length - 1, text.length); n > 0; n--) if (tag.startsWith(text.slice(-n).toLowerCase())) { keep = n; break; }
      if (!this.hidden) out += text.slice(0, text.length - keep);
      this.held = text.slice(text.length - keep);
      break;
    }
    return out;
  }
  end(): string { const rest = this.hidden ? "" : this.held; this.held = ""; return rest; }
}

/** The evidence a finished answer actually drew on: facts whose number or words it used, strongest first. */
export function evidenceUsed(answer: string, evidence: { id: string; text: string; cues: string[] }[], limit = 4) {
  const said = answer.toLowerCase(), numbers = new Set([...digitsIn(answer), ...wordNumbers(answer)]);
  const scored = evidence.map((e, i) => {
    const hits = e.cues.filter(c => c && new RegExp(`\\b${c.replace(/[^a-z0-9 ]/gi, "")}`, "i").test(said)).length;
    const quoted = digitsIn(e.text).some(n => n !== 1 && numbers.has(n));
    return { e, score: hits + (quoted ? 3 : 0), i };
    // One shared word is a coincidence; two, or one of the fact's own figures, is not.
  }).filter(s => s.score > 1).sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.slice(0, limit).map(s => s.e.text);
}
