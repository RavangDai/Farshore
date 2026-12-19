# Commercial branding audit

Status on 2026-12-18: **every name below is a working name.** Nothing has been renamed. Replacements wait for your approval.

This audit covers:
- the game title;
- the protagonist;
- the history;
- the ship;
- the islands, bosses, artifacts and other terms;
- the Greek and Odyssey residue still found in the open world and the Prologue.

For each name it records:
- where the name lives in the code;
- whether a recorded voice line or a painted image carries it (a rename then needs new audio or art, not just a text edit);
- what is known about conflicts;
- what clearance is still to do.

**No web or trademark searches were run for this audit.** The three conflicts in §3 are the ones your searches found. Anything else under "notes" comes from general knowledge and is marked to verify. This is an engineering inventory, not legal advice: final clearance of the title belongs with a trademark attorney.

---

## 1. How names are centralized

All player-facing names live in one file, [`src/lib/lore/names.ts`](../src/lib/lore/names.ts):

| Export | Holds |
|---|---|
| `GAME` | The wordmark `title`, the running-text `name`, `subtitle`, `full`, `tagline`, the main menu's `menuLine` |
| `WORLD` | Sea, catastrophe, Veil, Veilstones, Wayglass, the Sleeper, homeland, port, Veilkeepers, Tidebound, Free Captains |
| `HERO` | Name, first name, title, sister, ship (`the Farshore`), bare ship name |
| `RIVAL` | Corvane Hask and his two powers |
| `CREW` | The Prologue crew, keyed by internal ids |
| `TRIAL_LORE` | Each trial's title, short name, island, threat, foe and kind |
| `ITEMS`, `FIGURES` | Trial objects and named figures |
| `PRONUNCIATION`, `SPOKEN`, `spoken()` | How the voice says the invented names |
| `cap()` | Capitalizes a name at the start of a sentence (`cap(HERO.ship)` → "The Farshore") |

**What follows a change to `names.ts` automatically:**
- every screen that reads the registry (menus, briefings, HUD, results, the voyage map, the Prologue and Epilogue, the open world's loading screen and HUD);
- the page `<title>` and description (`app/layout.tsx`);
- account emails' subjects and bodies (`server/lib/auth.ts`);
- API error text;
- AI Lab traces;
- the default ship name for new saves.

**What does not follow:**

| | Why | What a rename needs |
|---|---|---|
| Recorded speech | The voice lines and tutorial narration are audio files | Re-render the affected lines (§6) |
| Painted art | No image contains text, but the art draws the characters and places | Nothing for a name change; a redesign is M3 |
| The 411 remaining copies in 63 files | Names inside longer sentences (dialogue, tutorial text, quest text) that are not yet built from the registry | Replace them, or first move the sentence onto the registry |
| Documentation | Docs describe the game in prose | Search and replace |

### The guard: `tests/brand-registry.test.mjs`

The test reads every string, template and JSX text in `src/`, `app/` and `server/` (`names.ts` excluded). Matching is case-sensitive and whole-word.

1. **Registry-only names** must appear nowhere else: `FARSHORE`, `Farshore`, `Beyond the Veil`, `Kael`, `Veyran`, `Veyr`, `Sundering`, `Sundered Sea`. These are the title and the three names your searches flagged. Renaming any of them is now a one-line change plus audio (§6). Internal identifiers such as `farshore-campaign` (lower case) or `FarshoreWorld` (one word) are not names and are not matched.
2. **A ratchet on every other name.** The number of copies outside the registry may go down, never up. When a name's copies are moved onto the registry, its ceiling is lowered in the test.
3. **The registry's names fit together, whatever they are.** For example, `GAME.full` must be title plus subtitle, the wordmark must be the name in capitals, and `HERO.name` must start with `HERO.first`. A rename cannot silently break a sentence.

---

## 2. Name inventory

Key:
- **Copies**: occurrences outside `names.ts` today (the ratchet ceiling).
- **Spoken**: recorded audio files that say the name (§6). A rename leaves those files saying the old name until they are re-rendered.
- **Risk**: H means a known conflict, M means likely common in games or fiction, L means ordinary word or no known issue.

### 2.1 Title and taglines

| Name | Where | Copies | Spoken | Risk and notes |
|---|---|---|---|---|
| **FARSHORE** / Farshore | Wordmark, page title, emails, loading screens, ship name | 0 | No recorded line says it | Not searched. The main mark, so it gets a full clearance search first (§4). "Far shore" is a common English phrase; the one-word coinage is more distinctive than the phrase. Also the package name (`farshore`), the MongoDB database name and the storage keys. Those are internal and stay. |
| **Beyond the Veil** (subtitle) | `GAME.subtitle`: the subtitle, the Epilogue's title, the last trial's Continue button | 0 | **Yes**: `voice/homecoming` | **H, reported by your search.** A common title phrase. Easy to drop: the game can ship as FARSHORE alone. |
| Eight stones hold the Veil. | `GAME.tagline` | 0 | No | L. Descriptive. |
| The long way home | `GAME.menuLine` | 0 | No | L as a line; common phrase, do not use as a title. |

### 2.2 Protagonist and family

| Name | Where | Copies | Spoken | Risk and notes |
|---|---|---|---|---|
| **Kael** / **Kael Veyran** / Captain Kael Veyran | `HERO` | 0 | **Yes**: `voice/homecoming` ("Kael") | **H, reported by your search** (existing uses of "Kael Veyran"). From general knowledge, to verify: "Kael" is a common fantasy name; Kael'thas Sunstrider (Warcraft) is the best known. Changing the surname also touches **Veyr** (homeland, derived from it) and **Isra Veyran** (sister). |
| Veyr | `WORLD.homeland` | 0 | No | Derived from Veyran; rename together. |
| Isra Veyran | `HERO.sister` | 0 | No | Epilogue only. |

### 2.3 History, world and factions

| Name | Where | Copies | Spoken | Risk and notes |
|---|---|---|---|---|
| **the Sundering** | `WORLD.catastrophe` | 0 | No | **H, reported by your search.** From general knowledge, to verify: "the Sundering" names a Forgotten Realms event series (Wizards of the Coast) and a cataclysm in Warcraft lore. |
| **the Sundered Sea** | `WORLD.sea`, the voyage map's place name | 0 | No | Derived from "Sundering"; rename together. |
| the Veil | `WORLD.veil` | (word) | **Yes**: `voice/intro` | M. A generic word; fine as an in-world term, weak as a mark. |
| Veilstone(s) | `WORLD.stone(s)` | 2 | No | **M–H, to verify:** "Veilstone City" is a location in the Pokémon Diamond, Pearl and Platinum games. Exact-word overlap with a major franchise. Recommend a replacement. |
| the Wayglass | `WORLD.compass` | 4 | No | L. Not searched. |
| the Sleeper | `WORLD.entity` | 2 | No | M. A common term in fiction; fine in-world, never as a title. |
| the Veilkeepers | `WORLD.keepers` | 15 | No | M. Not searched; the "Veil-" compounds are common in fantasy. |
| the Tidebound | `WORLD.cult` | 2 | No | M. Not searched. |
| the Free Captains | `WORLD.captains` | 0 | No | L–M. Not searched. |
| **Saltspire**, the Last Harbor | `WORLD.port`; trial VIII's island; the open-world town | 27 | **Yes**: `voice/ithaca` | Not searched. |

### 2.4 The ship

| Name | Where | Copies | Spoken | Risk and notes |
|---|---|---|---|---|
| **the Farshore** | `HERO.ship`; the default ship name for new open-world saves (`DEFAULT_SHIP_NAME = cap(HERO.ship)`) | 0 | No | The title doubles as the ship's name. A title change leaves the ship's name a free choice. Players can rename their ship, and stored names are never overwritten (§5). |

### 2.5 Rival and crew

| Name | Where | Copies | Spoken | Risk and notes |
|---|---|---|---|---|
| **Corvane Hask** | `RIVAL`: Rescue Race, Lotus Hunt, trial VIII | 18 (Corvane), 2 (Hask) | **Yes**: tutorials `race-1`, `race-3`, `race-5`, `hunt-1`, `bow-5` | Not searched. |
| Tidestep, Vault | `RIVAL.sprint`, `RIVAL.leap` | 0 | No | L. |
| Tobin, Pell, Harrow | `CREW` (Prologue) | 13, 9, 10 | No | L. Ordinary names. |

### 2.6 The eight islands, bosses and objects

| Trial | Names | Copies | Spoken | Risk and notes |
|---|---|---|---|---|
| I | The Hushbloom Garden, Isle of Somnar; **Thornwardens**; dreambloom; wakeroot; Warden seals | Hushbloom 16, Somnar 8, Thornwarden 13, dreambloom 6, wakeroot 13 / Wakeroot 12 | **Yes**: tutorials `lotus-1` (Hushbloom), `lotus-4`, `race-3`, `hunt-1` (Thornwarden); `voice/lotus-eaters` and whisper `lotus-2` (dreambloom) | Not searched. |
| II | The Deepshepherd's Hollow, Isle of Grael; **Gorrath the Deepshepherd**; mossgoats | Deepshepherd 9, Grael 3, Gorrath 33, mossgoat 19 | **Yes**: tutorial `cyclops-1` (Gorrath) | To verify: "Gorath" (one r) is a character in *Betrayal at Krondor* (Raymond E. Feist's Riftwar setting). Similar sound, different spelling. |
| III | The Gale Reaches; **Saevra the Sky-Ray**; Veilkeeper beacons | Gale Reaches 6, Saevra 14 | **Yes**: tutorial `aeolus-1` (Saevra) | Not searched. |
| IV | The Glass Conservatory, Isle of Vitrine; **Vessaline, the Glass Alchemist**; glass husks | Glass Conservatory 4, Vitrine 7, Vessaline 25 | **Yes**: tutorial `circe-1`, `voice/circes-palace` | **M: one letter from "Vaseline"** (a Unilever trademark), written and spoken. M2 already respelled it for the voice ("Vess-a-line") because the natural reading sounded like the brand. Unlikely to be a legal conflict (different goods), but a distracting association. Recommend a replacement. "Vitrine" is a common French and English word (a display case). |
| V | The Choir Narrows; **the Hollow Choir**; the Wayharp; Lure | Choir Narrows 5, Hollow Choir 3, Wayharp 3 | **Yes**: tutorial `sirens-1` (Hollow Choir) | M. "Hollow" names are common in games. Not searched. |
| VI | The Gullet Strait; **Vhorrak, the Reef Leviathan**; the Gullet | Gullet 27, Vhorrak 21 | **Yes**: tutorial `scylla-1` (Vhorrak, Gullet) | Not searched. "Gullet" is an ordinary word. |
| VII | The Driftwreck Crossing, the Still Isle; **the Veilstorm**; Liraen | Driftwreck 5, Still Isle 3, Veilstorm 4, Liraen 0 | **Yes**: `voice/calypsos-raft` (Still Isle) | Not searched. |
| VIII | The Hall of Twelve Rings, Saltspire; Corvane Hask | Twelve Rings 6 | See Corvane | L. |

---

## 3. The three conflicts your searches found

| Name | Today | Coupled names | Cost of a rename | Candidates (none searched yet) |
|---|---|---|---|---|
| Beyond the Veil | Subtitle, Epilogue title, last Continue button | None | `names.ts` plus re-render `voice/homecoming` | Drop the subtitle (ship as **FARSHORE**); or *The Eighth Stone*; or *Veilward* |
| Kael Veyran | Protagonist | Veyr (homeland), Isra Veyran (sister) | `names.ts` (`HERO`, `WORLD.homeland`), `PRONUNCIATION`/`SPOKEN` entries, and re-render `voice/homecoming`. Painted art carries no names. | *Bram Ostery* (homeland Oster); *Teodor Marrow* (homeland Marrowe); *Rhun Callant* (homeland Callan) |
| The Sundering | The cataclysm | the Sundered Sea | `names.ts` (`WORLD.catastrophe`, `WORLD.sea`). No audio says either. | *the Unmooring* / *the Unmoored Sea*; *the Shattertide* / *the Shattered Sea*; *the Drowning Night* / *the Drowned Sea* |

Also recommended, on the evidence in §2: **Veilstone** (exact match with a Pokémon location): candidates *Anchorstone*, *Veilshard*, *Holdstone*. And **Vessaline** (reads as Vaseline): candidates *Mireth*, *Ilvane*, *Selka*.

---

## 4. Clearance checklist (for whichever names you shortlist)

Do the title first, then the protagonist, then the rest.

1. **Knock-out search** on the exact and near spellings, and on sound-alikes:
   - USPTO Trademark Search;
   - EUIPO eSearch plus, or TMview (covers the EU national offices);
   - WIPO Global Brand Database;
   - UK IPO.

   Relevant Nice classes:
   - **9**: downloadable game software;
   - **41**: online game services, entertainment;
   - **28**: physical games and toys, if merchandise is planned;
   - **16** and **25**: printed matter and clothing, if merchandise is planned.
2. **Store and title databases:** Steam, itch.io, Epic Games Store, Google Play, the Apple App Store, GOG, IGDB and MobyGames. Live and delisted games count.
3. **Fiction:** books, film and TV (ISBN databases, IMDb), and the big tabletop and online settings (Forgotten Realms, Warcraft, Pokémon, Magic: The Gathering).
4. **Web presence:** the domain (.com, plus .gg or .game), and the handles on Steam, YouTube, X, Bluesky, Discord, TikTok and Reddit.
5. **Language check:** the name means nothing unfortunate in the main market languages, and the spoken form is clean (see the Vessaline note).
6. **Attorney review** of the title before the Steam page goes public and before any filing.

I can run the web parts of steps 1–4 (public searches only, nothing filed or registered) if you approve sending the names to search engines.

---

## 5. Greek and Odyssey residue still in the game (missed by M1)

M1's guard test bans the old proper names (Odysseus, Athena, Poseidon and so on). It does not catch **indirect** references. A full scan of player-facing strings on 2026-12-18 found the ones below, mostly in the open world (Saltspire) and the Prologue's Forgotten Shore (`/journey`), which run in the online build. Of these, the arcade build shows only the code-drawn emblems (last row of the table) and the laurel text, which is now fixed.

**Fixed now** (M1 had already approved the replacement name):
- The Hushbloom HUD's "Laurel relics" counter now reads `cap(ITEMS.relics)` ("Warden seals"), and its pickup message reads `cap(ITEMS.relic)`.
- The Hollow runner's "Laurel coin collected" now reads "Coin collected".
- The voyage map's "Cleared · gold laurel" now reads "Cleared · gold medal".

**Waiting for your approval** (each needs a new name or new lore text):

| Residue | Why it is Greek or Odyssey | Where | Proposed replacement |
|---|---|---|---|
| **Nestor**, the shipwright ("Nestor's Shipyard") | A character in the *Odyssey* (King of Pylos) | Saltspire: shipyard panel, dialogue, quests (12 copies) | Brannoc ("Brannoc's Shipyard") |
| Thalia (merchant) | One of the Muses and the Graces | Saltspire (10) | Maren |
| Doros (fisherman) | Dorus, the mythic ancestor of the Dorians | Saltspire (6) | Fenn |
| Kastor (chandler) | Castor of the Dioscuri | Saltspire dialogue | Jory |
| Phaedra (herbalist) | Phaedra of Greek tragedy | Saltspire | Wren |
| Andros (innkeeper) | A Greek island | Saltspire | Hob |
| Kallista (shrine keeper) | Greek ("most beautiful"); recalls Callisto | Saltspire | Senna |
| Leon (training master) | A common name, only lightly Greek | Saltspire (10) | Keep |
| **drachmae** ("250 dr") | The Greek currency | Wallet, shop messages, Thalia's purse (5) | **marks** ("250 mk") |
| The Central Agora; "Agora guard"; "the Agora" on stalls | The Greek market square | Saltspire map, shop labels, dialogue | The Market Stair; Market guard |
| "The grey-eyed goddess keeps watch"; "For the grey-eyed one, who planted the first olive"; "Grey-eyed and watchful over the bay" | Athena's Homeric epithet and her gift of the olive | Forgotten Shore shrine (Prologue); Saltspire shrine epithet | Rewrite around the Veilkeepers' closed eye, for example "The closed eye keeps watch" and "For the Keepers, who shut their eyes so the sea would sleep" |
| **The Bronze Owl** (Prologue relic: "Take up the bronze owl"); the owl on the Mariner's Token | The owl is Athena's bird and the Athenian coin's emblem | Forgotten Shore quest, inscription, objective; a code-built bronze owl model | **The Bronze Petrel** (the storm petrel, a sailors' bird that "knows the way home"); the token gets a ship and a closed eye. Model redrawn in code (M3). |
| Shipyard sails "Watchful Gold" (owl with olive border) and "Deepwater Indigo" (trident) | Athena's owl, Poseidon's trident | Saltspire shipyard | Same names, new emblems: a petrel and an anchor. The sail ids `athena` and `poseidon` stay internal, so saves keep their sails. |
| "Crimson Watch … black-figure eye" | Greek pottery style | Shipyard sail text | Drop "black-figure" ("a painted eye") |
| "Painted amphora … black dolphins" | Black-figure pottery | Trade good | "Painted jar … blue fish" (optional) |
| The Olive Grove; olive oil, figs, thyme honey | Mediterranean, not mythological | Forgotten Shore, items | Keep, apart from the Athena lines above |
| The Wandering Sailor (tavern) | Only a faint echo of Odysseus | Saltspire | Keep |
| Code-drawn emblems: Trident (menu crest, favicon), LaurelWreath, LaurelBranch, Helmet, Meander | Greek iconography | Menus, results, HUD | **Done 2026-12-18**: Wayglass mark and crown, wave crests, ship's wheel, rope bands ([M3-ART-REQUEST.md](M3-ART-REQUEST.md) delivery log) |

These are all text and code changes: no recorded audio says any of them. On approval they move onto the registry like the other names, and the original-IP guard gains the indirect references (grey-eyed, bronze owl, drachma, agora, laurel) so they cannot return.

---

## 6. Rename procedure

1. **Edit `src/lib/lore/names.ts`.** For an invented name, add `PRONUNCIATION` and, if the speech engine misreads it, `SPOKEN` entries.
2. **Replace the remaining copies.** `grep -rnw "<old name>" src app server` lists them. Either replace them or build the sentence from the registry; then lower the name's `CEILING` in `tests/brand-registry.test.mjs`. For the registry-only names, step 1 is the whole change.
3. **Re-render the audio that says it.** The speech model runs offline only, never in the game (see `scripts/audio/voice-tools.mjs`).

   | Says | Files | Command |
   |---|---|---|
   | Subtitle, Kael | `voice/homecoming` | `node --experimental-strip-types scripts/audio/render-voices.mjs homecoming`, then `python scripts/audio/master_audio.py --voices homecoming` |
   | the Veil | `voice/intro` | as above, `intro` |
   | Saltspire, Still Isle, Vessaline, dreambloom | `voice/ithaca`, `voice/calypsos-raft`, `voice/circes-palace`, `voice/lotus-eaters` | as above, by line id |
   | Corvane, Thornwarden, Hushbloom, Gorrath, Saevra, Vessaline, Hollow Choir, Vhorrak, Gullet | tutorials `race-1`, `race-3`, `race-5`, `hunt-1`, `lotus-1`, `lotus-4`, `cyclops-1`, `aeolus-1`, `circe-1`, `sirens-1`, `scylla-1`, `bow-5` | `render-tutorial.mjs <ids>`, then `master_tutorial.py <ids>` |
   | dreambloom | whisper `lotus-2` | `render-whispers.mjs lotus-2`, then `master_score.py --whispers` (its text is in the script) |

   Check each re-rendered line by ear, or with the Whisper check M2 used, and update `public/audio/farshore/generation-status.json`.
4. **Docs:** README, ART-CREDITS, AUDIO-DESIGN and this audit.
5. **Verify:**
   - `npx tsc --noEmit`;
   - `node --experimental-strip-types --test tests/brand-registry.test.mjs tests/original-ip.test.mjs`;
   - the full `npm test`;
   - both production builds.

## 7. Save and backward compatibility

A rename never touches stored data, because nothing stored is derived from a display name:

- **Internal ids stay as they are:**
  - trial ids (`lotus`, `cyclops` …);
  - crew ids (`polites`, `elpenor`, `eurylochus`);
  - region ids (`ithaca`, `forgotten-shore`);
  - people ids, item ids and sail ids (`athena`, `poseidon`);
  - model file names (`odysseus.glb`, `nestor.glb` …);
  - the MongoDB database and collection names;
  - every storage key (`farshore-campaign`, `farshore-open-world`, `farshore-arcade-preferences-v1` …).

  Arcade records, MongoDB `recentAttempts`, the campaign save and the open-world profile are all keyed by these ids.
- **The one stored display string is the ship's name** in the open-world profile. New saves take `DEFAULT_SHIP_NAME`, which follows `HERO.ship`. Existing saves keep the name they hold: the player may have chosen it ("Her name, painted on the stern"). If the default changes, an optional one-line migration can rewrite only a stored name that still equals the old default ("The Farshore").
- The original-IP guard (`tests/original-ip.test.mjs`) already allow-lists the internal ids, so a later hygiene pass can rename them behind a save migration if you ever want to. Nothing requires it.
