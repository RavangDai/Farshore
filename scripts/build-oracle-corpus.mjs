// Builds the Oracle's library, the knowledge base behind the Oracle's Key and
// Pythia's answers about the myth:
//
//   1. Homer's Odyssey, all twenty-four books, in Samuel Butler's public-domain
//      translation (Project Gutenberg eBook 1727), split into short passages.
//   2. Thomas Bulfinch, "Bulfinch's Mythology" (1855–1863, public domain,
//      Gutenberg eBook 4928): the chapters on Odysseus' wanderings and return,
//      and the section on Penelope.
//   3. Wikipedia articles on each episode, its people and places (CC BY-SA 4.0),
//      saved at a fixed revision, so the library only changes when this script
//      is run again. Modern reception (film, games, music, popular culture) and
//      the apparatus (notes, references, links) are left out.
//
//   node scripts/build-oracle-corpus.mjs            # downloads, caching each source in .cache/oracle-sources
//   node scripts/build-oracle-corpus.mjs --refresh  # downloads again (new Wikipedia revisions)
//
// Writes server/oracle/corpus-data.ts (the Odyssey) and
// server/oracle/library-data.ts (the reference works). Names are given in the
// Greek forms the game uses (Butler and Bulfinch write Ulysses, Jove,
// Minerva...), so a quoted passage reads the same as the question. Every
// passage is tagged with the trials it can be asked about.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const REFRESH = process.argv.includes("--refresh");
const CACHE = path.join(process.cwd(), ".cache", "oracle-sources");
const AGENT = "FarshoreCorpusBuilder/2.0 (educational game; offline corpus build)";
const HTML_URL = "https://www.gutenberg.org/files/1727/1727-h/1727-h.htm";
const MIN_WORDS = 80, MAX_WORDS = 160;
const TRIALS = ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"];

const NAMES = [
  ["Ulysses", "Odysseus"], ["Jove", "Zeus"], ["Jupiter", "Zeus"], ["Minerva", "Athena"], ["Pallas Athena", "Pallas Athena"], ["Neptune", "Poseidon"], ["Mercury", "Hermes"],
  ["Juno", "Hera"], ["Vulcan", "Hephaestus"], ["Venus", "Aphrodite"], ["Diana", "Artemis"], ["Saturn", "Cronus"], ["Ceres", "Demeter"], ["Bacchus", "Dionysus"],
  ["Aurora", "Dawn"], ["Lotophagi", "Lotus-eaters"], ["Cicons", "Cicones"], ["Ciconians", "Cicones"],
];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI", "XXII", "XXIII", "XXIV"];

const words = s => s.split(/\s+/).filter(Boolean).length;
const greek = s => NAMES.reduce((out, [latin, greekName]) => out.replace(new RegExp(`\\b${latin}(?=\\b|’|')`, "g"), greekName), s);
const sentences = paragraph => paragraph.match(/[^.!?]+[.!?]+[”’"]*\s*|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) ?? [paragraph];
const hash = items => createHash("sha256").update(items.join("\n")).digest("hex").slice(0, 16);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------- downloads --

async function cached(name, fetcher) {
  const file = path.join(CACHE, name);
  if (!REFRESH) try { return await readFile(file, "utf8"); } catch { /* Not saved yet. */ }
  const text = await fetcher();
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, text);
  return text;
}

/** The first mirror that answers with the whole book: gutenberg.org often refuses scripts with 503. */
async function gutenberg(id, check) {
  const p = String(id).split("").slice(0, -1).join("/");
  const urls = [
    `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
    `http://mirrors.xmission.com/gutenberg/${p}/${id}/${id}-0.txt`,
    `http://mirrors.xmission.com/gutenberg/${p}/${id}/${id}.txt`,
    `http://www.mirrorservice.org/sites/ftp.ibiblio.org/pub/docs/books/gutenberg/${p}/${id}/${id}-0.txt`,
    `http://www.mirrorservice.org/sites/ftp.ibiblio.org/pub/docs/books/gutenberg/${p}/${id}/${id}.txt`,
  ];
  for (const url of urls) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(120_000) });
      const text = response.ok ? await response.text() : "";
      if (check(text)) { console.log(`Gutenberg ${id}: ${url}`); return text; }
    } catch { /* Try the next mirror. */ }
  }
  throw new Error(`Could not download Gutenberg eBook ${id} whole from any mirror.`);
}

async function wikipedia(title) {
  const query = new URLSearchParams({ action: "query", prop: "extracts|revisions|info", explaintext: "1", exsectionformat: "wiki", rvprop: "ids|timestamp", inprop: "url", redirects: "1", titles: title, format: "json", formatversion: "2" });
  for (let attempt = 1; attempt <= 6; attempt++) {
    const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(60_000) });
    if (response.status === 429 || response.status >= 500) {
      const wait = Number(response.headers.get("retry-after")) * 1000 || 4000 * attempt;
      console.log(`  Wikipedia asked us to wait (${response.status}); ${Math.round(wait / 1000)} s`);
      await sleep(wait);
      continue;
    }
    if (!response.ok) throw new Error(`Wikipedia answered ${response.status} for ${title}.`);
    const page = (await response.json()).query.pages[0];
    if (page.missing) throw new Error(`Wikipedia has no article "${title}".`);
    await sleep(1500);
    return JSON.stringify({ title: page.title, revision: page.revisions[0].revid, timestamp: page.revisions[0].timestamp, url: page.fullurl, text: page.extract });
  }
  throw new Error(`Wikipedia kept refusing ${title}.`);
}

// ---------------------------------------------------------------- chunks --

/** Long paragraphs split at sentence ends; short ones join their neighbours, 80–160 words a passage. */
function chunk(paragraphs, min = MIN_WORDS, max = MAX_WORDS) {
  const units = paragraphs.flatMap(p => {
    if (words(p) <= max) return [p];
    const out = [];
    let current = "";
    for (const s of sentences(p)) {
      if (current && words(current) + words(s) > max) { out.push(current); current = ""; }
      current = current ? `${current} ${s}` : s;
    }
    if (current) out.push(current);
    return out;
  });
  const out = [];
  let current = "";
  for (const u of units) {
    if (current && words(current) + words(u) > max) { out.push(current); current = ""; }
    current = current ? `${current} ${u}` : u;
    if (words(current) >= min) { out.push(current); current = ""; }
  }
  // A short tail joins the previous passage rather than standing alone.
  if (current) {
    if (out.length && words(out.at(-1)) + words(current) <= max + 60) out[out.length - 1] = `${out.at(-1)} ${current}`;
    else out.push(current);
  }
  return out;
}

// ---------------------------------------------------------------- Homer --

/**
 * Which passages of the Odyssey each trial may be asked about. `all` takes the
 * whole book; `run` takes everything from the first passage that matches to
 * the last (an episode, even where its passages do not name it); `near` takes
 * each matching passage. `pad` adds that many neighbours either side.
 */
const HOMER_SCOPE = {
  lotus: [{ book: 9, run: /Lotus/, pad: 1 }],
  cyclops: [{ book: 9, run: /Cyclop|Polyphemus|Noman/, pad: 0 }, { book: 1, near: /Polyphemus|Cyclop/ }, { book: 2, near: /Cyclop/ }],
  aeolus: [{ book: 10, run: /Aeol/, pad: 1 }, { book: 23, near: /Aeolus/ }],
  circe: [{ book: 10, run: /Circe/, toEnd: true }, { book: 11, near: /Circe/ }, { book: 12, near: /Circe/ }],
  sirens: [{ book: 12, near: /Siren/, pad: 1 }, { book: 23, near: /Siren/ }],
  scylla: [{ book: 12, near: /Scylla|Charybdis/, pad: 1 }, { book: 23, near: /Scylla|Charybdis/ }],
  calypso: [{ book: 5, all: true }, { book: 1, near: /Calypso/ }, { book: 4, near: /Calypso/ }, { book: 7, near: /Calypso|Ogygia/, pad: 1 }, { book: 23, near: /Calypso/ }],
  bow: [{ book: 21, all: true }, { book: 19, near: /\baxes\b|\bbow\b|contest/, pad: 1 }, { book: 22, near: /\bbow\b|\baxes\b|Antinous/ }],
};

function homer(text) {
  const body = text.slice(text.indexOf("*** START OF THE PROJECT GUTENBERG EBOOK"), text.indexOf("*** END OF THE PROJECT GUTENBERG EBOOK")).replace(/\r\n/g, "\n");
  // The footnotes follow the last book. (The contents near the top also mention them, indented.)
  const end = body.search(/^FOOTNOTES:/m);
  const poem = end > 0 ? body.slice(0, end) : body;
  // Footnote markers are numbers stuck to the end of a word or punctuation: "towards dawn.75 It".
  const clean = s => greek(s.replace(/([A-Za-z.,;:!?”’)])\d{1,3}(?=[\s”’,.;:]|$)/g, "$1").replace(/\s+/g, " ").trim());
  const headings = [...poem.matchAll(/^BOOK ([IVXL]+)[ \t]*$/gm)];
  const passages = [], titles = {};
  for (let h = 0; h < headings.length; h++) {
    const roman = headings[h][1], book = ROMAN.indexOf(roman) + 1;
    if (!book) continue;
    const blocks = poem.slice(headings[h].index + headings[h][0].length, h + 1 < headings.length ? headings[h + 1].index : poem.length).split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
    // The first block is Butler's capitalised summary of the book.
    const heading = NAMES.reduce((out, [latin, greekName]) => out.replace(new RegExp(`\\b${latin.toUpperCase()}\\b`, "g"), greekName.toUpperCase()), blocks.shift());
    titles[book] = clean(heading).replace(/—-/g, "—").replace(/\s*—\s*/g, " — ");
    chunk(blocks.map(clean).filter(Boolean)).forEach((t, i) => passages.push({
      id: `odyssey-${book}-${i + 1}`, book, roman, index: i + 1, ref: `Book ${roman}, passage ${i + 1}`,
      url: `${HTML_URL}#chap${String(book).padStart(2, "0")}`, text: t, trials: [],
    }));
  }
  for (const [trial, rules] of Object.entries(HOMER_SCOPE)) for (const rule of rules) {
    const book = passages.filter(p => p.book === rule.book), pad = rule.pad ?? 0;
    const hits = book.map((p, i) => ((rule.run ?? rule.near)?.test(p.text) ? i : -1)).filter(i => i >= 0);
    let take = [];
    if (rule.all) take = book.map((_, i) => i);
    else if (rule.run && hits.length) for (let i = hits[0] - pad; i <= (rule.toEnd ? book.length - 1 : hits.at(-1) + pad); i++) take.push(i);
    else if (rule.near) take = hits.flatMap(i => Array.from({ length: 2 * pad + 1 }, (_, k) => i - pad + k));
    for (const i of new Set(take)) if (book[i] && !book[i].trials.includes(trial)) book[i].trials.push(trial);
  }
  return { passages, titles };
}

// --------------------------------------------------------------- Bulfinch --

/** Trials a reference passage speaks of, by the names in it. */
const MENTIONS = {
  lotus: /\blotus|lotos/i,
  cyclops: /cyclop|polyphemus|\bnoman\b|\bnobody\b/i,
  aeolus: /\baeol/i,
  circe: /\bcirce|\bmoly\b|\baeaea/i,
  sirens: /\bsiren/i,
  scylla: /\bscylla|charybdis/i,
  calypso: /\bcalypso|ogygia|\braft\b|leucothea|\bino\b/i,
  bow: /\bbow\b|\baxes\b|suitors|penelope|eumaeus|euryclea|eurycleia|philoetius|antinous/i,
};
const mentions = text => TRIALS.filter(t => MENTIONS[t].test(text));

function bulfinch(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const start = (re, from = 0) => lines.findIndex((l, i) => i >= from && re.test(l));
  const sections = [];
  const take = (chapter, label, from, to) => {
    let section = label, buffer = [];
    const paragraphs = [];
    const flush = () => { const p = greek(buffer.join(" ").replace(/\s+/g, " ").trim()); if (p) paragraphs.push({ section, text: p }); buffer = []; };
    for (let i = from; i < to; i++) {
      const line = lines[i];
      if (/^\s*$/.test(line)) { flush(); continue; }
      // Quoted verse is indented: it is other poets' words (Pope, Tennyson), not Bulfinch's.
      if (/^\s{3,}/.test(line)) { flush(); continue; }
      if (/^\[Footnote|^\[Illustration/.test(line)) { flush(); while (i < to && !/\]\s*$/.test(lines[i])) i++; continue; }
      // A heading of capitals names the section that follows.
      if (/^[A-Z][A-Z' ,.\-—]+$/.test(line.trim()) && line.trim().length < 60 && !/^CHAPTER/.test(line)) { flush(); section = greek(line.trim().toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/(?!^)\b(Of|And|The|To|In|On)\b/g, w => w.toLowerCase())); continue; }
      buffer.push(line.trim());
    }
    flush();
    sections.push({ chapter, paragraphs });
  };
  // The prose begins after the chapter's title lines.
  const xxix = start(/^CHAPTER XXIX\s*$/, 9000), xxx = start(/^CHAPTER XXX\s*$/, xxix + 1), xxxi = start(/^CHAPTER XXXI\s*$/, xxx + 1);
  const penelope = start(/^PENELOPE\s*$/, 7000), afterPenelope = start(/^CHAPTER XXIV\s*$/, penelope + 1);
  if ([xxix, xxx, xxxi, penelope, afterPenelope].some(i => i < 0)) throw new Error("Bulfinch's chapters were not where expected.");
  take("XXIX", "Adventures of Odysseus", start(/^RETURN OF ULYSSES/, xxix), xxx);
  take("XXX", "The Phaeacians", start(/^THE PHAEACIANS\s*$/, xxx + 3), xxxi);
  take("XXIII", "Penelope", penelope + 1, afterPenelope);
  const passages = [];
  for (const { chapter, paragraphs } of sections) {
    const bySection = new Map();
    for (const p of paragraphs) bySection.set(p.section, [...(bySection.get(p.section) ?? []), p.text]);
    for (const [section, texts] of bySection) chunk(texts, 60, 150).forEach(t => {
      const index = passages.filter(p => p.chapter === chapter).length + 1;
      passages.push({ id: `bulfinch-${chapter.toLowerCase()}-${index}`, doc: "bulfinch", chapter, section, index, ref: `Chapter ${chapter}, ${section}`, url: "https://www.gutenberg.org/ebooks/4928", text: t, trials: mentions(t) });
    });
  }
  return passages.map(({ chapter, ...p }) => p);
}

// -------------------------------------------------------------- Wikipedia --

/** The articles, and the trials each may be asked about. Those with none are for Pythia's answers only. */
const ARTICLES = [
  ["Lotus-eaters", ["lotus"]], ["The Lotos-Eaters", ["lotus"]],
  ["Polyphemus", ["cyclops"]], ["Cyclopes", ["cyclops"]],
  ["Aeolus (son of Hippotes)", ["aeolus"]], ["Aeolus", ["aeolus"]],
  ["Circe", ["circe"]], ["Moly (herb)", ["circe"]], ["Aeaea", ["circe"]], ["Eurylochus", ["circe"]],
  ["Siren (mythology)", ["sirens"]],
  ["Scylla", ["scylla"]], ["Charybdis", ["scylla"]], ["Between Scylla and Charybdis", ["scylla"]],
  ["Calypso (mythology)", ["calypso"]], ["Ogygia", ["calypso"]], ["Leucothea", ["calypso"]], ["Ino (mythology)", ["calypso"]],
  ["Penelope", ["bow"]], ["Suitors of Penelope", ["bow"]], ["Eumaeus", ["bow"]], ["Eurycleia (nurse of Odysseus)", ["bow"]], ["Philoetius", ["bow"]],
  ["Odysseus", []], ["Odyssey", []], ["Telemachus", []], ["Nausicaa", []], ["Laestrygonians", []], ["Cattle of Helios", []], ["Argos (dog)", []], ["Pythia", [], 4000],
];
/** Sections left out with everything under them: modern reception and the article's apparatus. */
const APPARATUS = /^(see also|notes|footnotes|references|sources|primary sources|secondary sources|citations|works cited|bibliography|further reading|external links|gallery|explanatory notes|other uses|notes and references|references and notes)$/i;
const RECEPTION = /popular culture|in culture|modern|film|television|cinema|music|opera|ballet|cantata|songs?|video game|games?|media|legacy|reception|critical response|influence|later literature|later european|literature and music|painting|portraits|visual representations|depictions|parallels and sequels|sexual politics|reasoning beasts|scientific|other works|derivative|astronomy|science|namesake|in fiction|in literature|adaptations|translations|manuscripts|other appearances/i;
const DROP = { test: heading => APPARATUS.test(heading.trim()) || RECEPTION.test(heading) || /\breferences\b|\bcitations\b|bibliograph|\bfurther reading\b|external links/i.test(heading) };
const CAP_WORDS = 3200, CAP_GENERAL = 1800;

function article(raw, trials, capWords) {
  const page = JSON.parse(raw), slug = page.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const out = [], path = [];
  let dropAt = 0, kept = 0;
  const cap = capWords ?? (trials.length ? CAP_WORDS : CAP_GENERAL);
  const blocks = [];
  for (const line of page.text.split("\n")) {
    const h = /^(=+)\s*(.+?)\s*=+\s*$/.exec(line);
    if (h) {
      const level = h[1].length - 1;
      path.length = level - 1;
      path[level - 1] = h[2];
      if (dropAt && level <= dropAt) dropAt = 0;
      if (!dropAt && DROP.test(h[2])) dropAt = level;
      continue;
    }
    if (dropAt || !line.trim()) continue;
    const text = line.replace(/\(\s*[;,]\s*/g, "(").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").trim();
    // Lists of bare names and one-line stubs carry no facts worth a question.
    if (words(text) < 8) continue;
    const section = path.filter(Boolean).join(" › ") || "Introduction";
    const last = blocks.at(-1);
    if (last && last.section === section) last.texts.push(text); else blocks.push({ section, texts: [text] });
  }
  for (const { section, texts } of blocks) {
    if (kept >= cap) break;
    for (const t of chunk(texts, 60, 150)) {
      if (kept >= cap) break;
      kept += words(t);
      const anchor = section === "Introduction" ? "" : `#${encodeURIComponent(section.split(" › ").at(-1).replace(/ /g, "_"))}`;
      out.push({
        id: `wiki-${slug}-${out.length + 1}`, doc: `wiki-${slug}`, section, index: out.length + 1,
        ref: section === "Introduction" ? page.title : `${page.title} — ${section}`,
        url: `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(page.title.replace(/ /g, "_"))}&oldid=${page.revision}${anchor}`,
        text: t, trials: [...trials],
      });
    }
  }
  return {
    doc: { id: `wiki-${slug}`, kind: "encyclopedia", work: `Wikipedia, “${page.title}”`, title: page.title, author: "Wikipedia contributors", licence: "CC BY-SA 4.0", url: page.url, revision: page.revision, revised: page.timestamp, trials },
    passages: out,
  };
}

// ------------------------------------------------------------------ build --

const butler = await cached("gutenberg-1727.txt", () => gutenberg(1727, t => /EBOOK 1727/.test(t) && /Butler/.test(t) && /^BOOK XXIV\s*$/m.test(t) && /END OF THE PROJECT GUTENBERG EBOOK/.test(t)));
const odyssey = homer(butler);
const bulfinchText = await cached("gutenberg-4928.txt", () => gutenberg(4928, t => /Bulfinch/.test(t) && /CHAPTER XXX/.test(t) && /End of (the )?Project Gutenberg/i.test(t)));
const bulfinchPassages = bulfinch(bulfinchText);
const wiki = [];
for (const [title, trials, cap] of ARTICLES) {
  const raw = await cached(`wikipedia-${title.replace(/[^a-z0-9]+/gi, "_")}.json`, () => { console.log(`Wikipedia: ${title}`); return wikipedia(title); });
  wiki.push(article(raw, trials, cap));
}

const odysseySource = {
  work: "Homer, The Odyssey",
  translator: "Samuel Butler (1900)",
  gutenberg: 1727,
  url: HTML_URL,
  licence: "Public domain. Text from Project Gutenberg; the Project Gutenberg header, footer and footnotes are not included.",
  edits: `Footnote markers removed; names given in their Greek forms (${NAMES.filter(([a, b]) => a !== b).slice(0, 12).map(([a, b]) => `${a} → ${b}`).join(", ")}).`,
  books: Object.keys(odyssey.titles).map(Number),
  passages: odyssey.passages.length,
  words: odyssey.passages.reduce((n, p) => n + words(p.text), 0),
  hash: hash(odyssey.passages.map(p => p.id + p.text)),
};
await writeFile(new URL("../server/oracle/corpus-data.ts", import.meta.url), `// Generated by scripts/build-oracle-corpus.mjs. Do not edit by hand; run the script again.
// ${odysseySource.work}, translated by ${odysseySource.translator}. ${odysseySource.licence}
// ${odysseySource.edits}

export type OdysseyPassage = { id: string; book: number; roman: string; index: number; ref: string; url: string; text: string; trials: string[] };

export const CORPUS_SOURCE = ${JSON.stringify(odysseySource, null, 2)} as const;

export const BOOK_TITLES: Record<number, string> = ${JSON.stringify(odyssey.titles, null, 2)};

export const ODYSSEY_PASSAGES: OdysseyPassage[] = [
${odyssey.passages.map(p => "  " + JSON.stringify(p)).join(",\n")},
];
`);

const docs = [
  { id: "bulfinch", kind: "mythography", work: "Thomas Bulfinch, Bulfinch's Mythology: The Age of Fable", title: "Bulfinch's Mythology", author: "Thomas Bulfinch", licence: "Public domain (Project Gutenberg eBook 4928)", url: "https://www.gutenberg.org/ebooks/4928", revision: null, revised: "1855", trials: [...TRIALS] },
  ...wiki.map(w => w.doc),
];
const library = [...bulfinchPassages, ...wiki.flatMap(w => w.passages)];
const librarySource = {
  built: new Date().toISOString().slice(0, 10),
  docs: docs.length,
  passages: library.length,
  words: library.reduce((n, p) => n + words(p.text), 0),
  hash: hash(library.map(p => p.id + p.text)),
  licences: "Bulfinch: public domain. Wikipedia text: CC BY-SA 4.0, by Wikipedia contributors, at the revision named on each article; shown with its link and licence wherever it is quoted.",
};
await writeFile(new URL("../server/oracle/library-data.ts", import.meta.url), `// Generated by scripts/build-oracle-corpus.mjs. Do not edit by hand; run the script again.
// The Oracle's reference works beside Homer. ${librarySource.licences}

export type LibraryDoc = { id: string; kind: "encyclopedia" | "mythography"; work: string; title: string; author: string; licence: string; url: string; revision: number | null; revised: string; trials: string[] };
export type LibraryPassage = { id: string; doc: string; section: string; index: number; ref: string; url: string; text: string; trials: string[] };

export const LIBRARY_SOURCE = ${JSON.stringify(librarySource, null, 2)} as const;

export const LIBRARY_DOCS: LibraryDoc[] = [
${docs.map(d => "  " + JSON.stringify(d)).join(",\n")},
];

export const LIBRARY_PASSAGES: LibraryPassage[] = [
${library.map(p => "  " + JSON.stringify(p)).join(",\n")},
];
`);

const sizes = odyssey.passages.map(p => words(p.text));
console.log(`Odyssey: ${odyssey.passages.length} passages (${odysseySource.words} words, ${Math.min(...sizes)}–${Math.max(...sizes)} words each), books 1–${odysseySource.books.length}. Hash ${odysseySource.hash}.`);
console.log(`Library: ${library.length} passages (${librarySource.words} words) from ${docs.length} works. Hash ${librarySource.hash}.`);
for (const t of TRIALS) {
  const h = odyssey.passages.filter(p => p.trials.includes(t)).length, r = library.filter(p => p.trials.includes(t));
  console.log(`  ${t.padEnd(8)} Homer ${String(h).padStart(3)}  references ${String(r.length).padStart(3)} (${[...new Set(r.map(p => p.doc))].length} works)`);
}
