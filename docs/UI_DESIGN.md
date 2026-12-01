# FARSHORE — UI design system

## Liquid glass (2026-11-30)

Built from four supplied references in `docs/screenshots/farshore-redesign/`: Pythia's consultation, the AI Lab's metrics, the Sound & voice settings, and the moonlit sign-in. The paintings, the palette and the three typefaces stay; what changed is the material of every floating surface and the screens that live on it. Gameplay screens do not use it.

**One material** (`src/styles/glass.css`, loaded globally from `app/layout.tsx`, every rule under `[data-skin="cinema"]`):

- *Tokens* `--gl-*`: text inks, the antique golds, status colours (ok, warn, err, and cyan for AI), the glass bodies, the rim, the shadow and inner thickness, four radii, one easing family (`--gl-ease`, `--gl-spring`) and three durations (140, 260, 460 ms).
- *Surfaces.* `.gl` is the heavy glass for a dialog or the main panel of a screen: a translucent midnight-navy body with a 26 px backdrop blur and saturation, a gradient rim (bright where the moon catches the top-left edge, gold at the far corner), inset light and shade for thickness, a faint cool/warm split at the sides for refraction, and a specular pool that drifts toward the pointer (`--gx`/`--gy`, registered with `@property` so the CSS eases them; set by `useGlassLight`, fine pointers only). `.gl-bar` is the same in a lighter blur for top bars. `.gl-thin` is for anything placed on glass (bubbles, cards, tiles, chips): paint and rim, no backdrop filter, so filters never nest.
- *Controls:* `.gl-btn` (glass pill), `.gl-btn-gold` (the brushed-gold primary, with a sheen on hover), `.gl-icon`, `.gl-link`, `.gl-input` (focus illuminates the rim in gold), `.gl-switch` (spring knob that stretches while pressed), `.gl-range` (gold fill from `--v`), `.gl-seg` (a sliding pill), `.gl-nav` (vertical tabs with a pill that glides between them), `.gl-chip`, `.gl-banner`, `.gl-disclosure`, `.gl-tip`, `.gl-dot`. Buttons compress to 0.965 when pressed. Focus is a gold halo, never the browser's square.
- *React* (`src/components/glass/glass.tsx`): `GlassDialog` (spring in, quick fade out, focus trap, Escape, scrim click, focus return), `useFocusTrap`, `useGlassLight`, `Switch`, `Range`, `Segmented`, `GlassNav`, `Banner`, `StatusDot`, `InfoTip`.
- *Fallbacks.* Without `backdrop-filter` the bodies turn nearly opaque. High contrast thickens them and lifts the secondary inks. Reduced motion (the OS or the in-game switch, `data-motion="reduced"`) stops the drifting sheen, the breathing dots and the springs.

**The screens.**

- *Settings* (`settings-panel.tsx`, `glass-settings.css`): a centred glass window with icon navigation (Sound & voice, Display, AI & Oracle, About), rows of icon, name, hint (`InfoTip`) and control, a seven-channel mixer, Reset (sound or display, to the shipped defaults) and Done. AI & Oracle shows the connection with a status dot, *Test connection*, the models in use, No-internet mode, the Oracle's key and the setup steps in a disclosure. On phones the navigation becomes a row of icons above the panel.
- *Account* (`components/account/account-dialog.tsx`, `glass-auth.css`): a centred glass dialog with the compass emblem and the wordmark replaces the split poster. Sign in, create an account and reset a password share it, with inline validation (email format, 12-character passwords, display name), a show-password eye, the gold primary, *Create account · Forgot password?* and *Continue as guest*. Signed in, a segmented control switches between the account and the AI connection. The reset-password page (`app/account/reset-password`) is the same glass alone on the moonlit painting.
- *The Oracle's Key* (`oracle-key.tsx`, `glass-key.css`): an animated golden key (a sweeping glint, a slow float; it turns in the lock on a right answer with a gold flare and burst, and shakes on a wrong one), compact chapter lines, the question as the focus, four large answers (A–D or 1–4), the verdict with the quoted evidence, and two disclosures: *Sources* (every passage and, once answered, the citation, licence, link and the whole passage) and *Why this question?* (retrieval, generation, every check, the shuffle). Long questions scroll inside their own box.
- *The Oracle of Delphi* (`oracle-conversation.tsx`, `glass-oracle.css`): the temple, its rings, fog and fire are unchanged. Over them, a glass bar (wordmark, title, the corner controls, *Return to voyage*) and one translucent conversation panel: Pythia's name, a living status (*Listening* with a green dot, thinking dots with the stage the server reports, sound bars while she speaks, a ring while the microphone hears you), her words in glass bubbles beside a laurel medallion, yours on the right, *Vision source* under each answer, at most two suggestion chips plus *Prophecy*, the floating input with microphone and gold send, and *Consult journal*. A lost connection is a small banner with *Check again* and *AI settings*; the record of figures she may cite moved into the journal, under *Your record*.
- *The AI Lab* (`components/ai/lab/*`, `glass-lab.css`): see `AI_ARCHITECTURE.md` ("Explainability in the interface"). Live demo: eight encounter thumbnails, a stage on the encounter's painting with the algorithm each difficulty runs (read from a freshly built engine), and after a run its recorded facts, a decision timeline coloured by outcome, and a heatmap of where you were (lane time in the cave, shield lanes at the strait, cells walked in the lotus garden, missed notes by lane for the Sirens). Beside it, the decision inspector replays any decision: the action, the reason, the outcome, the forecast when the rival made one, every option's score (withheld ones marked), and the readings it saw. Models & metrics: rounds, survival, decisions and forecasts as tiles; survival by round and a difficulty comparison (lab runs or voyage rounds, from the Oracle's memory); recent decisions; the tactic and action distribution; the language model's connection and the measured latency of real calls (*Measure now* times three commentary lines); the trained policy's metadata, an on-device inference benchmark and its held-out results; and, in a disclosure, the rule-based rivals and every lab run. The chart colours (Easy teal `#27a58f`, Medium gold `#c29130`, Hard rose `#dc5866`) were checked with the data-viz palette validator on the glass surface; each series also has its own marker shape and a direct label. Empty states say what to do to fill each chart.

- *Stages in play* (`arcade-round.tsx`, `stage-banner.css`): a new stage of a trial's climb is announced across the play area for 3.6 s (bright for a second, then half strength so it never hides a hazard; beside the lyre for the Sirens), with no backdrop filter over live gameplay. The HUD shows the stage's name beside the difficulty. The AI Lab's *Difficulty* tab charts every trial's stages.

**Checked** at 1366x633, 1920x945 and 390x844 in headless Edge (no page scroll on desktop), and by keyboard: every dialog traps focus and closes on Escape, Settings' tabs and the Lab's encounters move with the arrow keys, the key answers to 1–4.

## The cinematic interface (2026-11-18)

Supersedes the pixel skin below. The arcade root and the account shell carry `data-skin="cinema"`; the pixel sheets and fonts are no longer loaded. Gameplay engines, saves, routes and AI are unchanged.

**Palette and type.** Obsidian `#080C13`, deep ocean `#102533`, ancient bronze `#B98847`, imperial gold `#E4BF79`, warm ivory `#F5E8D0`, defined once as `--cn-*` in `src/styles/tokens.css` (the older `--fs-*` names alias them). Each trial adds an environmental accent (`--cn-accent`) from `src/lib/cinema/scenes.ts`. Cinzel for titles and chapter headings, Cormorant Garamond for editorial lines, Inter for controls and readable interface text, all self-hosted through Fontsource (the CSP allows fonts from `self` only). Wide uppercase tracking is reserved for chapter numbers, navigation and small ceremonial labels.

**Environments (2026-11-19).** The production artwork from the FARSHORE cinematic asset pack (`docs/Farshore-Cinematic-Assets`) is the backdrop of every menu screen; the procedural React Three Fiber worlds and the low-poly 3D chart were removed. `scripts/build-cinematic-assets.mjs` copies the pack into `public/art/cinematic/` with the original PNGs kept, a full-size WebP and a 720 px card WebP per painting. `src/lib/cinema/art.ts` maps each screen to its painting (home for the menu, prologue and pages; each trial for its chapter view, briefing and result, with the golden-sunrise painting for the Lotus briefing), its focal crop, and its atmosphere. `backdrop.tsx` puts the painting in a stage box with its exact 1672:941 ratio, sized to cover the window and anchored on the focal subject; a new painting is decoded first and then cross-fades in, and views of the same painting glide between framings (wide, a closer briefing zoom, the result). The camera drifts slowly and leans a little towards the pointer; the art itself is never blurred or redrawn.

**Atmosphere.** `ambient-fx.tsx` is one 2D canvas inside the same stage box, so every effect is a percentage of the painting and stays on its torch or its sea at any crop: petals, embers, wind streaks, rain, spray, bubbles and mist, flickering firelight and lanterns, glints on water, and a rare distant flash in the strait. Graphics quality (Automatic, Cinematic, Balanced, Lite) is a per-device setting (`lib/cinema/quality.ts`): Balanced halves the particles, Lite is the still painting with nothing over it. Reduced motion shows the still paintings and skips GSAP reveals. The canvas pauses while the tab is hidden or a film has the screen.

**Voyage map.** `voyage-map.tsx` places `voyage-map.webp` in a stage with the exact 1672:941 ratio; the pack's `route.svg`, the effects and one real button per checkpoint (anchors from `map-layout.json`, mirrored in `lib/cinema/map-layout.ts` and checked by `tests/map-layout.test.mjs`) live in that stage, so a crop or a pan moves them together. Wide windows cover (a little sky and foreground is cropped); 4:3 windows contain, with a blurred copy in the bars; portrait screens fit the height and pan sideways to the chosen island. Markers use the pack's available, current, completed and locked badges from the save: cleared or assisted trials are completed, the first unfinished trial is current, the rest are available. The voyage lets trials be played in any order, so nothing is locked. Available and current markers carry the trial number as HTML; completed and locked ones show a small number tag; every marker's accessible name gives number, name and state. The glass trial panel, progress pill and title plate follow `references/glass-voyage-map.png`.

**Films.** The two mythic cinematics are filmed on the same paintings (`lib/render/painted-film.ts`, timeline in `lib/story/cinema.ts`); the three.js cave-kit films and the old sprite were removed. The journey shows the cleared trial's painting, then the voyage map, where the camera follows a ship's light along the pack's `route.svg` from the cleared checkpoint to the next (completed and current badges on the two islands), then the next trial's painting before its briefing. The gate unlock pushes into the trial's painting as the key's light comes down, a seal of fire flares, light pours out and the film ends in a white-gold flash. Fades are stacked so the frame never dims mid-fade. The chapter art elsewhere (the countdown title card, the AI Lab's encounter cards, the result details) is the same painting, cropped to its focal subject.

**Glass.** The pack's `ui/glass.css` is adapted as tokens (`--cn-glass-*`, `--cn-bronze-*` in `tokens.css`): smoked navy-charcoal panels with a localized blur, a thin bronze edge and a restrained top shine; bronze-glass buttons for actions (the flat gold hexagonal buttons are gone); a segmented glass toggle for the briefing's modes. Glass is used for compact panels, the corner icon cluster, selects and subtitles, never as a full-screen blur over the art. The briefing follows `references/glass-trial.png`.

**Motion.** GSAP runs the coordinated sequences (title reveal, chapter titles, the victory laurel); Motion runs mount and unmount transitions (drawers, tabs, the carousel highlight, the map's trial panel). Reveals of elements that also have CSS transitions use `fromTo` with `clearProps`: in development React runs effects twice, and a `.from()` can read a half-finished transition as its end state and leave a button invisible. Lag smoothing is off so a long frame lets a reveal finish rather than crawl.

**Progressive disclosure.** Each screen shows one title, one short objective and one primary action. Lore, controls, the rival's plan, detailed results and technical AI facts live in drawers (`chrome.tsx` `Drawer`: focus trap, Escape, focus return). Commentary and taunts appear as film subtitles, never as panels.

**AI made visible.** The Oracle sigil (`OracleSigil`) reflects real state only: connected, unavailable, writing (the Oracle's question, the rival's taunt or the bard's recap is in flight), trained (the PPO policy, which needs no language model) and, in play, the rival's live line in the HUD. That line is the AI feed's headline for the rivals that decide in play (Cyclops, Sirens, Antinous) and the engine's own current line elsewhere. The AI Lab's "Models & measurements" tab shows the trained policy's metadata, its documented held-out evaluation, and an inference benchmark measured on the player's device.

## The Oracle of Delphi (2026-11-24)

Built from three supplied references: the interface (`public/Oracle of Delphi_ midnight counsel-1.png`), the experience board (`public/FARSHORE Oracle of Delphi UI board-2.png`) and the clean temple painting (`public/Pythia beneath the celestial astrolabe-3.png`). Styles are in `src/styles/delphi.css`, all under `.cn-app .dl-*`.

- **Layers, not a moving picture.** `scripts/oracle/build_assets.py` cuts Pythia from the painting and fills the temple behind her, so `oracle-temple.tsx` can hold four depths: the night and columns, the celestial rings, Pythia, and the fog before her. One frame loop moves them against the pointer, drifts the camera, turns the rings and flickers the firelight, writing styles straight to the layers. The brazier's flame and the particles are two small canvases.
- **The signature: ΓΝΩΘΙ ΣΕΑΥΤΟΝ.** "Know thyself", which stood at Delphi, is carved down the lit column. The first word lights while the record is read, the second while the model thinks. The outer ring carries the twelve months of the Delphic year; the eight stars of the inner ring are the trials, lit when cleared; the seal on every prophecy card and on the map is the E that hung at the temple door.
- **The ritual is real.** Light, rings, drifting gold and the inscription follow the stages the server reports, not a timer. In still mode the light still answers; nothing drifts, types itself out or turns over.
- **Type.** Cinzel for names and buttons, Cormorant Garamond for her speech, Inter for questions and controls. Cormorant's old-style figures read badly in statistics, so lining figures are set last in the sheet (the `font` shorthand resets them).
- **Prophecy cards** are HTML text over an engraved plate. The Cyclops plate is the board's own; the other seven are cut from the trial paintings by the same script (tone-mapped to bronze, with burin lines that follow the light).
- **Fit.** No page scroll at 1280x585, 1366x633, 1536x729, 1920x945 and 1024x768. On phones the temple is a header over a conversation that expands with its grip; on its side, the two share the width.

## Design language

**Cinematic Greek Mythology + Illustrated 2.5D Arcade + modern indie polish.** Navy and cobalt seas, amber/bronze torchlight, engraved gold typography, parchment-and-bronze framing. The style is established by the original menus (`src/styles/farshore.css`, `src/styles/farshore-brand.css`, `src/styles/farshore-detail.css`) and extended, not replaced, by the new gameplay stage and AI inspector (`src/styles/farshore-stage.css`).

### Design tokens (`src/styles/tokens.css`)

Colour, type and spacing are defined once, in `tokens.css`, and every stylesheet reads the variables. The older names in `farshore-stage.css` (`--fs-gold`, `--fs-cyan` and so on) are aliases of these tokens.

| Colour | Token | Value | Use |
| --- | --- | --- | --- |
| Background | `--fs-color-bg` | `#071523` | Page and stage background |
| Surface | `--fs-color-surface` | `#0b2033` | Panels and cards |
| Text | `--fs-color-text` | `#f6f0e3` | Primary text |
| Muted text | `--fs-color-text-muted` | `#93afc0` | Secondary lines and status text |
| Accent | `--fs-color-accent` | `#e9b85c` | The one accent: buttons, focus, interactive chrome |
| AI | `--fs-color-ai` | `#32d4f5` | Only for AI state and AI data |
| Error | `--fs-color-error` | `#f4604f` | Errors and real threats |
| Success | `--fs-color-success` | `#9fe6b4` | Confirmation and successful escapes |

Cyan is kept for AI data and never used for gameplay hazards, so a player never confuses "the opponent is thinking" with "you are in danger". Red is reserved for real threat, and green for confirmation and successful escapes. A few extra navy, gold and bronze tints are used for depth and highlights only.

| Text size | Token | Value | Use |
| --- | --- | --- | --- |
| XS | `--fs-text-xs` | 12 px | Captions, status lines, labels |
| S | `--fs-text-sm` | 14 px | Body text and buttons |
| M | `--fs-text-md` | 16 px | Panel titles, quotes, lead text |
| L | `--fs-text-lg` | 24 px | Section headings |
| XL | `--fs-text-xl` | 40-72 px (scales with the window) | Screen titles |

Spacing scale: `--fs-space-1` to `--fs-space-7` = 4, 8, 12, 16, 24, 32 and 48 px.

### Typography

Four families, each a token:

- **Pixel** (`--fs-font-pixel`): Press Start 2P (SIL OFL), for arcade chrome and eyebrow labels.
- **Display** (`--fs-font-display`): Georgia serif, for narrative and headline text, matching the "engraved gold typography" reference.
- **UI** (`--fs-font-ui`): Arial, for small interface details.
- **Mono** (`--fs-font-mono`): used only inside the AI inspector, for algorithm names, candidate scores and timeline codes. The shift in register reads as "instrumentation" against the serif game chrome around it.

### Migration status

The AI rival panel (all five states) and the shared page colours use only tokens. In the older stylesheets, every value that matched a token was replaced with it (179 font sizes, 244 font-family stacks, 38 colours and 393 spacing values). Values that are not on the scale remain, mostly in in-game HUD labels and minified menu rules. They will be moved onto the scale screen by screen in Phase 4.

## The pixel skin (2026-11-14, retired 2026-11-18)

Replaced by the cinematic interface above; kept here as a record.

Menus, cinematics, dialogs and the overlays during play are drawn as pixel art. Gameplay canvases (the 3D cave and hall, the 2D encounters) keep their painted rendering. `?skin=classic` shows the earlier painted look for comparison.

**How it is applied.** The root of the arcade and the account shell carry `data-skin="pixel"`. `src/styles/farshore-pixel-shell.css` (loaded by the layout) holds the fonts, the palette and the frame images; `src/styles/farshore-pixel.css` and `farshore-pixel-motion.css` load last in the arcade, and every rule is scoped to `.fs-app.a-app[data-skin="pixel"]`, so the older layered sheets are restyled without being rewritten. `scripts/css-codemod.mjs` made those sheets read three variables (`--fs-font-floor`, `--fs-round`, and the font tokens); with the skin off they resolve to the old values.

**Palette.** One palette for art and interface: ink `#04080f`, night `#071523`, deep `#0b2033`, lapis `#123049`, sea `#1d4a66`, cream `#f6f0e3`, mist `#93afc0`, bronze `#8a5a2b`/`#c08a3e`, gold `#e9b85c`/`#ffe3a1`. Cyan `#32d4f5` stays reserved for AI state, red for threat, green for success. The pixel art is quantized to the same colours (`src/lib/render/palette.generated.ts`).

**Type.** Pixelify Sans (weight 500 for reading, 700 for headings and labels) carries everything players read; Press Start 2P is for the wordmark, numerals and countdowns, at multiples of 8 px; VT323 is the AI's instrument voice and the map's numerals, where Pixelify's zero could pass for a D. No text is smaller than 12 px. Italics are not used: the faces have none.

**Frames.** One notched 9-slice frame per tier, drawn as SVG `border-image`s: paper (bronze, main panels), inset (sunken wells), AI (cyan, AI state only) and the button outline. Buttons have one style: an ink outline, a bevel and a hard drop; gold is the primary action, sea marks the chosen option, a checker pattern marks disabled. Radii are 0.

**Motion.** Interface moves in whole steps (`steps()`), never in blurs. Each screen has one moment: a dithered dissolve between screens (`PixelTransition`), the wordmark gathering from the sea on the splash (`WordmarkAssembly`), stars, petals, embers, notes or rain drifting over scenes (`PixelAmbience`), art resolving through 32, 16, 8 and 4 px mosaics, typed story lines, taunts and subtitles (`Typewriter`), the title card's slam and the result's falling stars. Lightning is limited to one small flash every few seconds. Reduced motion stops all of it and shows the final state.

**Words.** One term per concept: a *trial* is one of the eight episodes, an *island* is a place on the chart, the *rival* is the AI opponent, its plan is its *strategy*, the campaign and save are the *voyage*, and the map screen is the *Voyage map*. A button's second line stays only when it adds something the label does not say. Developer details (model names, setup steps) live in Settings and the AI Lab, not on play screens.

## The immersive gameplay stage (`src/components/play/game-stage.tsx`)

The highest-priority correction from the design brief: the previous Cyclops screen was a small canvas embedded in a page column. The replacement is a dedicated, full-viewport stage:

- `position: fixed; inset: 0` — the stage owns the whole browser viewport, independent of page scroll position.
- `document.body`/`documentElement` get `overflow: hidden` and `overscroll-behavior: none` for the stage's entire mounted lifetime, restored to their prior values on unmount (not just cleared) — so leaving the stage can't leave the menus mis-styled.
- The gameplay frame is a fixed 16:9 logical box (`VIEW_W=1600 × VIEW_H=900` in `src/lib/render/stage.ts`), letterboxed to fit whatever space is available via `aspect-ratio` and a `max-width` computed from the viewport height. Rendering coordinates are always in this logical space — a canvas on a phone and a canvas on a 4K monitor draw identical geometry, just scaled, which is what keeps hitboxes, obstacle sizing and HUD proportions predictable everywhere.
- Native Fullscreen API support (`F` key or the on-screen button), entering and exiting cleanly, with a guard that exits fullscreen on unmount so a player can't get stranded in it after leaving mid-attempt.
- The HUD and AI inspector are **overlays on the frame** (`position: absolute` inside `.fs-stage-hud`), not page content beside it — this is what lets the action area use essentially the whole frame rather than ceding width to a sidebar for chrome that doesn't need to be beside the action, only visible over it.

A `labMode` variant widens a dedicated side column (`clamp(330px, 26vw, 430px)`) only when the expanded AI Lab panel is open, collapsing back to full width in AI Insights or Immersive mode — so the "distinct feature" doesn't cost playable space when a player isn't using it.

## The 3D cave (`src/lib/render/cave-world.ts`)

Cyclops' Cave now renders in real 3D with three.js, in the manner of the classic temple runners: a sunlit sandstone causeway across Polyphemus' sea grotto, seen from behind and above Odysseus. The 2D renderer below remains as the fallback when WebGL is unavailable.

- **Loaded only for this encounter.** `cave-game.tsx` imports the world module with `import()`, so three.js never enters the bundle for the other seven encounters.
- **The engine stays authoritative.** The world is placed from each state snapshot. Odysseus stands at the origin and an entity `z` metres ahead in the engine sits at `-z`. Scenery (parapet blocks, braziers, gates, ruins, cliffs, the cave roof) is keyed to absolute distance travelled, so a given gate keeps its place and its look as it streams toward the camera.
- **Hazards sit inside their lanes.** Lanes are 1.55 m apart and no model is wider than 1.5 m, so a blocked lane never appears to spill into the next one.
- **Polyphemus is behind the camera**, so he is felt rather than seen: his shadow stretches past Odysseus as the chase gap closes, his footfalls shake the view, and when he locks a throw his hand rises into the top of the frame on that lane's side, holding a glowing boulder. Every gate's one-eyed mask blazes while the throw is locked, and chevrons stream down the locked lane toward the runner.
- **Three moods by progress:** a teal, torchlit grotto, then an ember-lit collapse with falling rock, then the run out through the cave mouth into daylight and open sea. The mouth is fixed once, shortly before the daylight stretch, so the player runs toward it and through it.
- **All surfaces are painted on canvas at load** (`cave-textures.ts`): flagstones with bronze lane inlays and moss, block stone, ashlar, the Greek key, the guardian mask, vines and water caustics. The repository gains no image files.
- **The arcade layer is a transparent 2D canvas on top:** pixel-font JUMP / SLIDE / DODGE tags over hazards in the runner's lane, compact badges over the others, score pops, particles, speed streaks and the danger vignette.
- **Performance:** about 150 draw calls in a busy stretch, instanced parapets and roof, merged gate geometry, and a governor that lowers the render resolution if the frame rate cannot hold. Disposal releases every geometry, material, texture and the WebGL context.

## The perspective runner (`src/lib/render/cave-scene.ts`)

The 2D fallback for Cyclops' Cave, used where WebGL is unavailable:

- A single perspective-divide function (`project(z, laneOffset)`) turns a world-space depth `z` and lane offset into screen position and scale. Every entity — obstacles, sheep, coins, the boulder in flight, Polyphemus himself — is placed through this one function, which is what keeps depth sorting, scaling and lane alignment consistent without per-entity special-casing.
- Three render passes per frame in back-to-front order: far ridges (parallax, driven by real distance travelled, not wall-clock time) → walls and torches → floor and lane guides → depth-sorted world entities → in-flight boulders → the hero sprite → particles → foreground vignette.
- A capped (240-entry) particle pool (`src/lib/render/stage.ts`) driven by **event stamps** the simulation already publishes (`struckAt`, `landedAt`, `pickupAt`) — the renderer watches for a stamp changing and fires a burst exactly once, rather than the simulation knowing anything about particles. This is the separation the brief asked for: decorative effects derived from gameplay events, never vice versa.
- Screen shake, damage flash and hit-stop are all bounded, driven by the same stamps, and independently disableable via the Visual Effects / Camera Shake preference (`src/components/menu/odyssey-preferences.tsx`) — accessibility settings the brief required, not an afterthought.
- Reduced motion (`still`) freezes every decorative animation — ambient particles, footstep dust, flicker — while leaving the actual game state (position, hazards, HUD numbers) fully live and legible.

## The explainable AI inspector (`src/components/ai/ai-inspector.tsx`)

Three modes, switchable live with `F3` or the on-screen chip group, matching the design brief's Immersive / AI Insights / AI Lab split exactly:

- **Immersive** — no inspector. Only fair, on-screen attack telegraphs (the red lane stripe, the countdown ring) remain, because those are gameplay information every player is entitled to, not AI debug output.
- **AI Insights** — a compact, dark-navy-and-gold overlay panel (`.ai-insights`, positioned clear of the HUD) showing the opponent's current state, algorithm, selected action, confidence (or an honest "no probability model" when none exists), a countdown to telegraphed attacks, a one-line grounded reason, and the most recent outcome.
- **AI Lab** — the full six-stage pipeline as collapsible `<details>` sections (Perception, Memory, Evaluation, Decision, Execution, Result), a candidate score table with the winning row highlighted and withheld options visibly dimmed with their own fairness note, a forecast-distribution bar chart when the policy produces one, live metrics (decisions, mean interval, forecast accuracy, attack success rate, search nodes, coordination events — each present only when the controller actually feeds it), and a chronological decision timeline.

A closing footnote on the AI Lab panel states explicitly: *"Every value on this panel is read from the opponent's own decision records. Opening or closing this panel does not change how the opponent plays."* — a claim that is true because the panel and the compact overlay consume the identical `InspectorFeed` the engine produced for its own use, never a parallel "demo" data path.

## HUD (`src/components/play/arcade-hud.tsx`)

Arranged per the brief: captain portrait and lives top-left, encounter name/objective/progress top-centre, score/difficulty/pause top-right, a live tactical cue strip along the bottom (reused across all eight encounters via `src/lib/story/field-notes.ts`'s `encounterCue()`, with a Cyclops-specific branch reading real hazard distance and lane-lock state). A chase-distance meter is shown only for the Cyclops encounter, where it's meaningful. Hit damage flashes red across the frame (outside the camera-shake transform, so it stays legible even when the screen is shaking); pickups fire a floating `+score`/`+HEALTH` callout anchored over the lane that earned it, stacked rather than overlapping on rapid pickups.

## The voyage chart (`src/components/menu/voyage-chart.tsx`)

Replaces the previous abstract island-and-route map with eight hand-drawn SVG landmarks — a lotus garden with glowing blossoms, a cave mouth with the Cyclops' torchlit silhouette, wind-swept peaks, Circe's purple towers, jagged singing rocks, Scylla's twin headlands with an animated whirlpool, a storm-battered coast with an animated lightning strike, and Ithaca's golden colonnade — each reacting to its lock state (muted/grey when locked, its real tint and a completion checkmark when cleared). A ship rides the actual SVG route path (computed via `getPointAtLength`, so it always sits exactly on the curve), its position driven by real campaign progress rather than a fixed illustration. Weather motifs (mist, wind streaks, a storm bolt, a magical glow) animate per-island and freeze completely under reduced motion. The companion panel shows the hovered or selected island's genre, objective, controls, difficulty picker, personal best and medal, and the entry button — live preview on hover, not just on click.

## Accessibility

- Reduced motion is honoured at three levels: the system preference (which sets the in-game toggle's starting value), the in-game toggle (which decides: a player on a device that asks for reduced motion can still turn it off and get the cinematics; `data-motion` on the app root tells the stylesheets), and (for the cave) an additional Visual Effects strength slider independent of the motion toggle, so a player can keep full particle density while declining camera shake, or vice versa.
- Every colour-coded state (locked/unlocked/cleared islands, danger cues, candidate table rows) is paired with an icon, text label, or pattern, not colour alone.
- Keyboard navigation is complete: arrow-key trial grid navigation, full pause-menu focus trapping, `Escape` to pause/resume, `F3` to cycle the inspector without losing focus context.
- All interactive SVG/canvas regions carry `role`, `aria-label` and (for the voyage chart's island targets) `aria-pressed`/keyboard activation, not mouse-only hit targets.

## The cinematic layer (`src/styles/farshore-cinema.css`)

Loaded after every other sheet and extending, not replacing, the language above.

- **One orchestrated transition.** Every screen change fades up from night with a gold horizon line drawn across the dark (`.fs-curtain`), instead of per-section entrance effects. Pages inside the chrome rise out of it over 0.75 s.
- **Opening titles.** The splash opens with anamorphic shutter bars, a slow Ken Burns push on the art, sea mist, the wordmark resolving out of a blur with a band of light crossing the gold, then the tagline and start prompt in sequence.
- **Prologue.** A full-bleed two-part scene: chapter line, a two-line headline that rises line by line, the cast, then the eight trials as a numbered route of portrait cards. The bard reads it aloud when voice is on.
- **Encounter title card.** The opening countdown is a title card: chapter, trial name, the rival with the model-chosen strategy, the rival's taunt as a subtitle, and a countdown ring. A resume after a pause is a plain countdown.
- **Buttons say what they do.** Menu, briefing, pause and result buttons carry a second line with the consequence or context ("Next: Cyclops' Cave · 1 of 8 cleared", "Same rival strategy · nothing is saved", "This attempt will not be saved").
- **The codex.** Beside every board, a real column (never overlapping the board) holds the objective with live per-encounter trackers read from engine state, the rival card with its strategy and live line, the commentary log, and the bonus challenge. Commentary also appears as a broadcast subtitle over the action.
- **Phones.** In portrait, the stage stops letterboxing to 16:9 and becomes a scrolling column: sticky HUD, the board at full width, its controls, the cue strip, then the inspector or codex.
- **Reduced motion** (the in-game toggle, which starts from the system setting) removes the curtain, mist, shutters, reveals, pulses and the 3D cinematics; information stays in place.

### The mythic cinematics (3D)

Two short films in three.js, built from the Cyclops' Cave kit so they share one world with the 3D encounters: painted stone, marble, bronze braziers, ruins and sea cliffs, with Odysseus as the pixel sprite on a camera-facing card (crisp against painted stone, with bloom on fire and light). Timeline in `src/lib/story/cinema.ts` (pure and tested), drawn by `src/lib/render/cinema-world.ts`, shown by `src/components/menu/mythic-cinema.tsx`.

- **The gate (7.4 s).** When the Oracle's key is won and the player presses "Enter the trial", Odysseus walks up a torch-lit causeway to the trial's bronze gate. The gold key falls in a shaft of light, tips into the sun-seal and turns a quarter, runes in the trial's colour ignite along the doors, the doors swing open on light, and the camera rides into it before the trial starts.
- **The walk (8.8 s).** After a win, "Next trial" shows Odysseus walking out through the gate he opened, along the sea causeway, while the sky blends from one trial's light to the next, to the next trial's gate, its runes stirring under the title card. The bard reads the crossing line. It replaces the 2D chart crossing, which stays as the fallback when WebGL is unavailable.
- Every screen inside the chrome arrives like a camera move (`fs-ride-in`: out of depth, slightly below the eye line, drawing into focus), and the briefing's scene settles from a push-in.
- Enter, Space, Escape or the button skip a film. Settings → Showcase has "Preview a crossing" and "Preview the gate". Development builds expose `window.farshoreCinema` (`hold`, `seek`, `world`) for frame-exact checks.

### The painted trial scenes (2026-11-28)

Every trial now fills the frame. The engines are unchanged; each view reads the engine's state from a ref every animation frame.

- **Assets.** `scripts/build-gameplay-assets.py` cuts the 24 sprites out of the two supplied atlases in `public/art/cinematic/GAMEPLAY/` (`art.png`, `art 2.png`), clears the coloured matting haze around each one, takes the painted strings off the lyre, and writes WebP to `public/assets/farshore/` (`characters`, `enemies`, `objects`, `effects`, plus `environments` and `cinematics`). `src/lib/assets/manifest.ts` lists every file and size; `tests/asset-manifest.test.mjs` checks them against `sprites.json`. `src/lib/assets/preload.ts` decodes and caches images, and the selected and next trials are preloaded while the player is on the map, menus or briefing.
- **The 2D kit.** `src/lib/render/scene-kit.ts`: one render loop per scene (stops while paused, freezes when still), pooled particles, rain, lightning, glow and silhouette caches, trauma shake. The graphics tier caps the pixel ratio; "Particles & glow" scales emission.
- **Scenes** (`src/components/play/scenes/`): Scylla & Charybdis (a 2.5D strait from a fixed three-quarter camera, laid out in the coordinates of its target reference and fitted to any screen. Underneath, a WebGL sea plane in true perspective carried by Charybdis' current: her funnel lies on the ship's own water with rotating spiral foam and a black throat, the crag is painted in the same pass as lit, cracked, mossed rock, and the ship leaves a wake and oar-splash rings. On the canvas above: a storm sky with lightning; foam flecks and wreckage drawn into the vortex; six distinct heads cut from the reference on textured, inked serpent necks leaving the dark of their caves, breathing, coiling back before a strike, lunging, recovering and reeling; the ship drawn exactly where the engine's physics puts it, riding the swell with the sea lapping its foot, its sail and pennant filling, five oars swung through the engine's stroke; near waves breaking past the camera; and a round shield raised into a lane or lowered while rowing, joined to Odysseus by a golden thread. A cue above the controls says when Scylla is recovering (row) and which strike is coming (block). Its HUD has the title, five hull shields, escape, score, timer, AI insights and pause, with shield and row controls along the bottom that are touch buttons on phones), Sirens (a four-lane rhythm lyre: gems fall down the strings to a golden hit line over A/S/D/F keycaps, strings vibrate and glow on a strike, Perfect bursts with laurels, one Siren on the rocks singing a violet ribbon into the lyre, the ship crossing the strait as the song goes on; its HUD keeps to score and combo, passage progress, temptation and pause), Scylla (six heads with their own idle, rear, lunge and recoil; the shield's height is the parry window and its boss the perfect zone), Aeolus (top-down channels drawn on the engine's collision edges), Calypso (perspective timber rows drawn where `onTimber` says there is wood), Lotus (a real-time three.js coastal ruin, `src/lib/render/lotus-world.ts`: grid x/y on the world X/Z plane, one painted limestone floor with baked occlusion and a normal map, one merged wall mesh of masonry under mossy flowering caps casting moon shadows, an instanced rocky coastline with olive trees, lotus, columns and amphorae, a shader sea with waves, moonlight and foam, a dock and rowboat by the ship's tile, illustrated billboards for Odysseus, the Lotus Wardens and the sailors with contact shadows, torch and lotus lights, an opening camera move during the countdown and a golden victory reveal before the results; the 2.5D canvas island in `lotus-iso.ts` is the fallback without WebGL), Circe (two potion cabinets and the cauldron). Cyclops' Cave keeps its 3D world, now volcanic, with `cyclops-loom.tsx` (rear-view inset of Polyphemus, his reaching hand, heartbeat, embers) over it. Ithaca keeps its 3D hall, with banners, a sunrise door and Cinzel overlays.
- **HUD and AI Insights.** The HUD is score, laurelled title, clock, an AI button and pause, with the rival's immediate action as a bottom chip. `src/components/ai/insights-drawer.tsx` replaces the sidebar: tactic in play among the trial's three, intent now, recent decisions with observed results, and the full record on "Detail". A forecast appears only when the decision carries one.
- **Opening films.** `src/components/play/trial-cinematic.tsx`: a 3 s film per trial, each its own choreography from sprites, plates and particles, played over the round's own countdown. It holds on its first beat until the trial's images and its scene's first frame are ready (12 s cap), shows the real progress, and Enter or Skip jumps to the last second of the count. Reduced motion shows one composed frame.
- **The Oracle.** Questions written ahead of time are cached on the device (`src/lib/ai/oracle-cache.ts`, re-checked before keeping) and used at once; another is written in the background after each one. A live request past 30 s, or a failed one, falls back to a question shown before, labelled "Fallback · asked before"; the live question is then kept for next time. Pythia appears through golden smoke and the passages light up before the question.
