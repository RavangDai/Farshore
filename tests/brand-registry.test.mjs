import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { GAME, HERO, WORLD, cap } from "../src/lib/lore/names.ts";

// Every name in FARSHORE is a working name until it is cleared (docs/BRANDING-AUDIT.md).
// Renaming one should be an edit to src/lib/lore/names.ts, not a search through the
// code. This test reads every string the code can show a player (string literals,
// template text and JSX text in src/, app/ and server/; comments do not count) and
//  - refuses any copy of the names a public search found already in use elsewhere,
//    and of the title: those come only from the registry;
//  - lets the other names' copies shrink but never grow (a ratchet): when a file is
//    moved onto the registry, lower its number here.

const root = path.resolve(import.meta.dirname, "..");
const walk = dir => readdirSync(dir).flatMap(name => {
  const full = path.join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
});
const files = ["src", "app", "server"].flatMap(d => walk(path.join(root, d))).filter(f => !f.replaceAll("\\", "/").endsWith("src/lib/lore/names.ts"));
const K = ts.SyntaxKind;
const TEXT = new Set([K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.TemplateHead, K.TemplateMiddle, K.TemplateTail, K.JsxText]);
const strings = files.map(file => {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const parts = [];
  const visit = node => { if (TEXT.has(node.kind)) parts.push(node.getText(source)); ts.forEachChild(node, visit); };
  visit(source);
  return { file: path.relative(root, file).replaceAll("\\", "/"), text: parts.join("\n") };
});
const pattern = name => new RegExp(`\\b${name.replace(/ /g, "\\s+")}\\b`, "g");
const uses = name => strings.flatMap(({ file, text }) => (text.match(pattern(name)) ?? []).map(() => file));

// Names a public search found in use (title, protagonist, the historical event), and
// the title itself: zero copies outside the registry.
const REGISTRY_ONLY = ["FARSHORE", "Farshore", "Beyond the Veil", "Kael", "Veyran", "Veyr", "Sundering", "Sundered Sea"];

// Copies that remain, by name, on 2026-12-18. Lower a number when you move a copy onto
// the registry; never raise one (add the name to src/lib/lore/names.ts instead).
const CEILING = {
  Isra: 0, Wayglass: 4, Veilstone: 2, Sleeper: 2, Veilkeeper: 15, Tidebound: 2, "Free Captains": 0, Saltspire: 27,
  Corvane: 18, Hask: 2, Tidestep: 0, Tobin: 13, Pell: 9, Harrow: 10, Hushbloom: 16, Somnar: 8, Thornwarden: 13,
  Deepshepherd: 9, Gorrath: 33, Grael: 3, "Gale Reaches": 6, Saevra: 14, "Glass Conservatory": 4, Vitrine: 7,
  Vessaline: 25, "Choir Narrows": 5, "Hollow Choir": 3, Wayharp: 3, Gullet: 27, Vhorrak: 21, Driftwreck: 5,
  "Still Isle": 3, Liraen: 0, Veilstorm: 4, "Twelve Rings": 6, wakeroot: 13, Wakeroot: 12, dreambloom: 6,
  mossgoat: 19,
  // Saltspire's townsfolk and coin are not in the registry yet: Nestor is a name from
  // the Odyssey, so their replacements wait for approval (docs/BRANDING-AUDIT.md).
  Nestor: 12, Thalia: 10, Doros: 6, Leon: 10, drachma: 5,
};

test("the title and the names already in use elsewhere come only from the registry", () => {
  for (const name of REGISTRY_ONLY) {
    const found = uses(name);
    assert.deepEqual(found, [], `"${name}" is written out in ${[...new Set(found)].join(", ")}: use src/lib/lore/names.ts`);
  }
});

test("copies of the other names only ever shrink", () => {
  for (const [name, ceiling] of Object.entries(CEILING)) {
    const found = uses(name);
    assert.ok(found.length <= ceiling, `"${name}" has ${found.length} copies outside the registry (ceiling ${ceiling}), in ${[...new Set(found)].join(", ")}: use src/lib/lore/names.ts`);
  }
});

test("the registry's names fit together, whatever they are", () => {
  // Shapes the code relies on, so a rename only has to keep them.
  assert.equal(GAME.full, `${GAME.title}: ${GAME.subtitle}`);
  assert.equal(GAME.name.toUpperCase(), GAME.title);
  assert.ok(HERO.name.startsWith(`${HERO.first} `), "the hero's full name starts with the first name");
  // Mid-sentence names carry their article in lower case ("lead them back to the Farshore"); cap() starts a sentence.
  for (const value of [HERO.ship, WORLD.sea, WORLD.veil, WORLD.catastrophe, WORLD.compass]) assert.match(value, /^the /);
  assert.equal(cap("the ship"), "The ship");
});
