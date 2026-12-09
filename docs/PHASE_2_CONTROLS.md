# Farshore 2.0 Phase 2

Phase 1 checkpoint `b5d02ab165fa8c2533b68ffb2bbde4154a820e02`. The gameplay entry point is `app/page.tsx` → `ArcadeApp` → `GameStage`. The main trial and interactive demo share `ArcadeRound`. Lotus Rescue Race and Lotus Hunt have their own round components. The original Cyclops grid remains available through the existing Lab route.

## Default controls

| Trial | Keyboard | Standard controller | Pointer and touch |
|---|---|---|---|
| Cyclops’ Cave | A/D or ←/→ change lanes. Space, W or ↑ jumps. S or ↓ slides. | Stick/D-pad left and right, A/Cross leaps, B/Circle slides. | Swipe sideways, up or down, or tap the existing action buttons. |
| Lotus-Eaters | WASD or arrows move. Walk onto a sailor’s tile and return to the ship. | Stick/D-pad moves. | Directional compass. |
| Island of Aeolus | W/S or ↑/↓ steer. Hold Space for full sail. | Stick/D-pad up and down, A/Cross holds full sail. | Touch helm and sail button. |
| Circe’s Palace | A/D or ←/→ select columns. W or ↑ rotates. Space drops. | Stick/D-pad left and right, B/Circle rotates, A/Cross drops. | Select a column, rotate or pour. |
| Sirens’ Passage | A/S/D/F or 1–4 strike red, blue, green and gold. [ and ] adjust timing by 10 ms. | X/Square, A/Cross, Y/Triangle, B/Circle strike the four strings. Left/right bumpers adjust timing. | Tap a string as the note reaches the line. |
| Scylla & Charybdis | W/S or ↑/↓ move the shield. Hold Space to row and release to raise the shield. | Stick/D-pad up and down, hold A/Cross to row. | Tap a shield lane or hold Row. |
| Calypso’s Raft Escape | WASD or arrows hop. Space also hops forward. | Stick/D-pad hops. | Directional buttons. |
| Palace of Ithaca | WASD or arrows aim. Hold either Shift for fine aim. Hold Space to draw and release to shoot. | Stick/D-pad aims, left bumper steadies, A/Cross draws and releases. | Mouse aims and holds the draw. Touch drags the sight and uses the Draw button. |

Escape pauses or resumes an attempt. Options, Menu or Start does the same on a standard gamepad. F toggles fullscreen except in Sirens’ Passage, which plays its gold string with F. The fullscreen button remains available on supported desktop browsers. H restores hidden controls and toggles expanded and compact layouts. F3 stays available for AI Insights in the Lab.

Blind Grid Tactics uses WASD or arrows to move and Space to hide under a sheep. In Rescue Race, WASD or arrows move. In Lotus Hunt, WASD or arrows move the possessed hunter, Tab or Q cycles hunters, 1–3 selects a hunter and Space summons or dismisses the third. The controller supports directions in both exhibitions, plus X/Square to cycle and A/Cross to summon in Hunt.

## Settings and implementation

- **Settings → Gameplay HUD** has a live preview, four visibility modes, position, scale, keycap brightness, panel opacity, contextual hints, automatic minimization, reduced motion and HUD sound. Expanded mode minimizes after about ten seconds unless pinned. Automatic position uses in-scene safe areas and opens as a small, expandable tab in the tighter touch-oriented layouts. Physical key geometry, held feedback, and the active device all come from the same input session.
- **Settings → Controls** changes primary and secondary keyboard bindings per trial. Escape cancels capture. Reset buttons restore individual bindings or every game’s defaults. Existing third aliases are shown beside the action. The controller tab shows the game’s standard mapping, glyph style and stick threshold.
- `src/systems/input` owns profiles, bindings, input sources and state. A single gameplay session owns keyboard listeners. It polls a connected standard-mapped controller, filters editor and modal input, and cancels holds on focus loss, pause, disconnection or exit. The keyboard adapter uses physical codes when available and labels them using the browser’s keyboard layout map when supported.
- `src/components/hud` owns the dock, keycaps, controller glyphs, settings and contextual prompts. It subscribes to physical key state independently of the game loop. Game-specific signals use existing obstacle data, sailor proximity and rescue events, wind conditions and tutorial state. Predictive optional hints are reduced on Hard.
- `src/components/play` routes actions into the existing game rules. Cave character rigs, movement tuning, Lotus wardens and the rival engines stay in their existing systems. Sirens still timestamps each note at the scene’s song clock. The active draw combines keyboard and pointer sources so releasing one control leaves the bow drawn until the last is released. Losing focus lets it down.
- Preferences use the browser’s existing per-device storage pattern. The HUD uses Farshore’s shared frosted glass surface. **Settings → Display → Glass Appearance** owns glass transparency and frost. The separate gameplay panel opacity sets its neutral backing layer. Frost reaches 32 px on Balanced or Cinematic and is capped at 18 px on Lite. Zero frost disables blur. Solid glass retains the accessibility fallback. Existing Farshore UI sound cues use the interface mixer channel and the HUD sound switch.
- [Asset sources and licence details](ASSET_LICENSES.md).

| Files | Phase 2 changes |
|---|---|
| `src/systems/input/{profiles,bindings,manager,use-input,hud-preferences}.ts` | Per-game actions, bindings and persistence, native input adapters, physical-state subscriptions and HUD preferences. |
| `src/components/hud/{cinematic-controls,keycap,controller-glyph,contextual-action-prompt,control-settings}.tsx`, `src/components/hud/gameplay-signals.ts`, and `src/styles/cinematic-controls.css` | Controls dock, localized keycap labels, controller masks, live settings preview and game-driven prompts. |
| `src/components/play/{game-stage,arcade-round,arcade-hud,demo-guide,hall-game,lotus-race,lotus-hunt}.tsx` | Shared input sessions, fullscreen and pause handling, portrait placement and the existing scene and exhibition entry points. |
| `src/components/play/scenes/{circe,wind,sirens,strait}-scene.tsx`, `src/lib/story/field-notes.ts`, and `src/styles/{aeolus-scene,cinema-skin}.css` | Live binding labels and shared held actions for the scenes with existing touch and mouse controls. |
| `src/ArcadeApp.tsx`, `src/components/cinema/settings-panel.tsx`, and `src/components/glass/{glass,liquid}.tsx` | Existing Settings integration and shared glass values. |
| `public/assets/hud/controllers/`, `public/assets/asset-manifest.json`, and `scripts/build-character-assets.mjs` | Local Kenney glyphs and persistent manifest attribution. |
| `tests/input-manager.test.mjs` and `scripts/verify-phase2-hud.mjs` | Unit and browser regression checks. |

## Verification

Run the repository unit tests with `npm test` and the production build with `npm run build`. The input-specific unit tests can also run by themselves with `node --experimental-strip-types --test tests/input-manager.test.mjs`.

Run the browser checks against the development server with `node --experimental-strip-types scripts/verify-phase2-hud.mjs`. It defaults to `http://localhost:53173` and isolates its Chrome profile under `.tmp/phase2-visual`. Set `FARSHORE_HUD_VISUAL_GRID=1` to capture and check all eight games in the phone viewport as well. Set `FARSHORE_HUD_TEST_URL`, `FARSHORE_TEST_CHROME` or `FARSHORE_HUD_TEST_OUTPUT` to override defaults. The browser harness uses CDP and the game’s development state probe to assert that controls reach actual game rules.

### Visual correction

The controls are positioned within the existing gameplay canvas. Automatic placement leaves the potion boards, the Sirens’ hit line and native touch controls clear. Desktop keycaps measure 36 px at the default scale. The same frosted surface used in settings samples the live scene, with 25.52 px of blur at the default frost setting. The surrounding scene supplies the warm cave, cool sea and garden reflections.

The Chrome pass exercised all eight trials at 1440 × 900 and inspected the controls at 390 × 844 with touch emulation. It checked sampled blur, physical press depth, native touch-button clearance, fullscreen containment, and that switching control modes preserves the gameplay frame size. The settings check verified that opacity, transparency, frost, brightness, and scale each affect the rendered material. All 683 repository tests passed.

| View | Previous HUD | Revised HUD |
|---|---|---|
| Cyclops’ Cave, 1440 × 900 | [External dock](screenshots/phase2-controls/after-cyclops-desktop.png) | [Held keys in the scene](screenshots/phase2-visual/after-cyclops-desktop.png) · [Fullscreen](screenshots/phase2-visual/after-cyclops-fullscreen.png) |
| Lotus-Eaters, 390 × 844 | [External dock](screenshots/phase2-controls/after-lotus-mobile.png) | [In-scene controls beside the touch compass](screenshots/phase2-visual/after-lotus-mobile.png) · [Desktop](screenshots/phase2-visual/after-lotus-desktop.png) |
| Other placements | | [Circe](screenshots/phase2-visual/after-circe-desktop.png) · [Sirens](screenshots/phase2-visual/after-sirens-desktop.png) · [Ithaca phone](screenshots/phase2-visual/after-bow-mobile.png) |
| Gameplay HUD settings | [Previous preview](screenshots/phase2-controls/after-hud-settings-desktop.png) | [Shared glass preview](screenshots/phase2-visual/after-hud-settings-desktop.png) |

### Phase 2 baseline

| Check | Result |
|---|---|
| Unit and integration suite | 683 passed with the model cache directed inside the workspace. |
| Next.js production build | Passed. |
| Gameplay browser checks | All eight trials accepted actual game actions. Saved-voyage pause, resume and automatic minimization passed. Chrome entered and exited fullscreen. Tests also covered simultaneous input, repeat suppression, frost endpoints and persistence, scale, remap conflicts and cancellation, hidden-mode restoration, reduced motion, a focused modal text field and simulated standard-gamepad connection and disconnection. |
| Cave headless Chrome sample | [120 animation-frame intervals](screenshots/phase2-controls/phase2-browser-report.json). Median 11.1 ms, 95th percentile 11.3 ms, average 85.7 fps at 1440 × 900 on Balanced with zero frost and reduced motion emulated. Hardware and system load affect the result. |

| View | Before | After |
|---|---|---|
| Cyclops’ Cave, 1440 × 900 | [Phase 1](screenshots/phase2-controls/before-cyclops-desktop.png) | [Lane and jump input](screenshots/phase2-controls/after-cyclops-desktop.png) |
| Lotus-Eaters, 390 × 844 | [Phase 1](screenshots/phase2-controls/before-lotus-mobile.png) | [Controls dock and touch compass](screenshots/phase2-controls/after-lotus-mobile.png) |
| Gameplay HUD settings, 1440 × 900 | | [Live glass and scale preview](screenshots/phase2-controls/after-hud-settings-desktop.png) |

Physical Xbox, PlayStation and generic controller testing remains open. The browser test injects a standard controller. Non-standard controller mappings are outside the supported profile. The test checks editor isolation with an Oracle-style modal text field. Physical phone gestures, a live Oracle conversation, narration mixing and longer frame-time samples remain manual checks. Authored tutorial films retain their recorded narration and default teaching cues. Live gameplay, HUD prompts and settings use current bindings.
