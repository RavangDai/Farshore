// The original-IP guard. FARSHORE: Beyond the Veil is its own world: no name
// from the Odyssey or Greek myth may reach a player. This reads every string
// literal, template part and JSX text in src/ and app/ (what a player can see
// or hear), plus every served text file in public/, and fails on a banned name.
//
// Internal ids stay as they are (TrialId "circe", storage keys, file names):
// they are lower-case and never shown, so the name check below does not see them.
//
// The known exceptions are counted, so the list can only shrink: build
// manifests in public/ that name the source files and old labels; they are
// rewritten when the asset scripts next run. The recorded voice lines say the
// new names (rendered again on 2026-12-17), so their subtitles are checked too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const NAMES = [
  "Odysseus", "Odyssey", "Polyphemus", "Cyclops", "Circe", "Sirens?", "Scylla", "Charybdis", "Calypso", "Ithaca", "Ithacan",
  "Aeolus", "Antinous", "Penelope", "Telemachus", "Laertes", "Athena", "Hermes", "Zeus", "Poseidon", "Olympus", "Helios", "Hades",
  "Homer", "Homeric", "Troy", "Trojan", "Lotus-Eaters", "Lotus Eaters", "Moly", "moly", "Delphi", "Pythia", "Elpenor", "Polites",
  "Eurylochus", "Aegean", "Greek", "Greece", "Ogygia", "Aeaea", "Scheria", "Alcinous", "Phaeacians?", "suitors?", "Suitors?",
];
const BANNED = new RegExp(`\\b(${NAMES.join("|")}|${NAMES.map(n => n.toUpperCase()).join("|")})\\b`);

/** Source files allowed an old name, and how many: none since the voices were recorded again. */
const SOURCE_EXCEPTIONS = {};
const PUBLIC_EXCEPTIONS = {
  "public/assets/asset-manifest.json": 13, // build labels for the character rigs and motion libraries
  "public/assets/farshore/sprites.json": 10, // source file names of the painted sprites
  "public/assets/world/world-manifest.json": 19, // build notes for the town's props
};

const walk = (dir, keep, out = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, keep, out);
    else if (keep(name)) out.push(path);
  }
  return out;
};
const rel = path => relative(ROOT, path).replace(/\\/g, "/");

/** Every player-visible string in a source file that holds a banned name. */
function visibleHits(file) {
  const text = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits = [];
  const visit = node => {
    let s = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent;
      const isModulePath = parent && (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)
        || (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword));
      if (!isModulePath) s = node.text;
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) s = node.text;
    if (s && BANNED.test(s)) hits.push(`${rel(file)}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${s.replace(/\s+/g, " ").trim().slice(0, 120)}`);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

test("no Odyssey or Greek-myth name reaches a player from the game's code", () => {
  const files = [join(ROOT, "src"), join(ROOT, "app")].flatMap(dir => walk(dir, name => /\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")));
  assert.ok(files.length > 200, "the scan found the source tree");
  const stray = [];
  for (const file of files) {
    const hits = visibleHits(file), allowed = SOURCE_EXCEPTIONS[rel(file)] ?? 0;
    if (hits.length > allowed) stray.push(...hits);
  }
  assert.deepEqual(stray, [], "rename these through src/lib/lore/names.ts");
});

test("no served text file in public/ names the old myth, beyond the counted build manifests", () => {
  const textual = new Set([".json", ".md", ".txt", ".html", ".css", ".js", ".mjs", ".svg", ".vtt", ".xml", ".webmanifest"]);
  const stray = [];
  for (const file of walk(join(ROOT, "public"), name => textual.has(extname(name).toLowerCase()))) {
    const count = readFileSync(file, "utf8").split("\n").filter(line => BANNED.test(line)).length;
    if (count > (PUBLIC_EXCEPTIONS[rel(file)] ?? 0)) stray.push(`${rel(file)}: ${count} line(s)`);
  }
  assert.deepEqual(stray, []);
});

test("the exceptions are still needed, so the list shrinks as voices and assets are redone", () => {
  for (const [file, allowed] of Object.entries(SOURCE_EXCEPTIONS)) {
    const found = visibleHits(join(ROOT, file)).length;
    assert.ok(found <= allowed, `${file}: ${found} > ${allowed}`);
    assert.ok(found > 0, `${file} is clean now: remove it from SOURCE_EXCEPTIONS`);
  }
  for (const [file, allowed] of Object.entries(PUBLIC_EXCEPTIONS)) {
    const found = readFileSync(join(ROOT, file), "utf8").split("\n").filter(line => BANNED.test(line)).length;
    assert.ok(found > 0 && found <= allowed, `${file}: ${found} (allowed ${allowed}); lower or remove the exception`);
  }
});

test("the guard's pattern catches each old name in title case and capitals, and leaves internal ids alone", () => {
  for (const s of ["Odysseus runs", "ANTINOUS DRAWS", "the Sirens' song", "a moly flower", "Temple of Athena"]) assert.match(s, BANNED, s);
  for (const s of ["circe", "lotus-hunt", "sirens-passage", "scylla-boss", "ithaca.passage", "polyphemus"]) assert.doesNotMatch(s, BANNED, s);
});

test("the voice respells invented names, whole words only, and leaves the rest of a line alone", async () => {
  const { spoken, SPOKEN, PRONUNCIATION } = await import("../src/lib/lore/names.ts");
  assert.equal(spoken("Kael meets Vhorrak and the Thornwardens."), "Kay-el meets Vorrak and the Thorn-wardens.");
  assert.equal(spoken("A Thornwarden, Kael's crew, Veyran of Veyr."), "A Thorn-warden, Kay-el's crew, Veyran of Vair.");
  assert.equal(spoken("Corvane and Gorrath at Saltspire."), "Corvane and Gorrath at Saltspire.", "names the engine already says well pass through");
  for (const name of Object.keys(SPOKEN)) assert.ok(name in PRONUNCIATION || /^Thornwardens?$/.test(name), `${name} has a pronunciation guide`);
});
