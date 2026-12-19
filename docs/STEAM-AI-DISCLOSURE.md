# Steam AI content disclosure

Prepared 2026-12-18 from the production build: what ships in `public/`, what `npm run build` and the arcade build output contain, and what the game's code loads at runtime. It follows section 3, "Generative Artificial Intelligence Content", of the Steamworks [Content Survey](https://partner.steamgames.com/doc/gettingstarted/contentsurvey) (read 2026-12-18).

**Summary:**
- **Pre-Generated AI content: yes.** It covers the painted artwork, every recorded voice, and the writing. The music and much of the sound were made by code written with an AI assistant, and are disclosed too.
- **Live-Generated AI content: none.** The game runs no AI model and calls no AI service while it is played (§4).

Re-check this document whenever art, audio or text changes. M3's first two batches arrived on 2026-12-18:
- the ten environment paintings and the voyage chart ([M3-ART-REQUEST.md](M3-ART-REQUEST.md) §2–3);
- the nine atlas A trial sprites (§4).

Both were generated the same way: each source PNG's C2PA manifest names OpenAI and `trainedAlgorithmicMedia` (checked 2026-12-18). If the rest of M3 is made the same way, the draft stays true. A human voice cast, for example, would change it.

---

## 1. What Steam asks

The survey splits AI content in two:

> **Pre-Generated:** Any kind of content that ships with your game and is consumed by players that is created with the help of AI tools during development.
>
> **Live-Generated:** Any kind of content created with the help of AI tools while the game is running.

For live-generated content it also asks what guardrails prevent illegal content. The survey covers content "such as artwork, sound, narrative, localization", and Valve reviews AI-made content like any other content. Productivity use is outside its scope: "Efficiency gains through the use of these tools is not the focus of this section." Write the description for players. From general knowledge (Valve's January 2024 announcement; the survey page itself doesn't say), the description is shown on the store page.

---

## 2. Audit of everything that ships

File counts are for the online build (`npm run build`). The arcade Docker image ships the same art and audio, minus the open world's 3D assets and the source paintings.

### 2.1 Images

| Content | Files shipped | Made with | AI? |
|---|---|---|---|
| Painted environments (title, eight trials, Hushbloom close-up) | 10 plates: 20 WebP in `public/art/cinematic/environments` (full and card), 16 in `public/assets/farshore/environments` | OpenAI image generation (ChatGPT), M3 set of 2026-12-18. Every source PNG carries C2PA metadata naming OpenAI and gpt-image; the WebP copies are re-encoded and lose it. | **Yes** |
| Voyage chart | 1 WebP | OpenAI image generation (ChatGPT), M3 set of 2026-12-18, C2PA in the source PNG | **Yes** |
| Trial sprites and cut-outs (characters, enemies, objects, effects, film frames) | 51 WebP in `public/assets/farshore/{characters,enemies,objects,effects,cinematics}` | Cut by script from AI-generated atlases and reference paintings. Nine come from atlas A and eleven from atlas B, each assembled from the M3 sprite paintings of 2026-12-18 (OpenAI image generation (ChatGPT), with C2PA in each source PNG in `art-src/m3/sprites`). The Gullet's hull and sail layers are repainted from the reference and the M3 ship painting. | **Yes** |
| Gale Reaches pieces | 8 files in `public/assets/aeolus` | Cut from AI-generated sheets | **Yes** |
| Painted sheets (trial vignettes and portraits, hero and ship, item sheet) | 4 PNG in `public/art/farshore` (+ 4 unused in `px/`) | OpenAI image generation | **Yes** |
| Kael's HUD medallion | `public/art/farshore/portrait-kael.webp` | Cut from `art-src/m3/sheets/portrait-kael.png`, OpenAI image generation (ChatGPT), M3 set of 2026-12-18, C2PA in the source PNG | **Yes** |
| Source paintings that are still served | 10 PNG in `public/art/cinematic/GAMEPLAY`, 2 reference PNG in `public/`, 3 unused PNG in `public/art` | OpenAI image generation | **Yes** (not shown in game) |
| Route line, map markers, favicon, HUD and menu ornaments | SVG and React components | Drawn in code | No generative model; code written with an AI coding assistant (§2.5) |
| Controller glyphs | 15 SVG | Kenney Input Prompts, CC0, human-made | No |
| Terrain and architecture textures, sky | 40 texture WebP, 1 HDRI (+ WebP) | Poly Haven, CC0, human-made | No |

### 2.2 3D models

| Content | Files | Made with | AI? |
|---|---|---|---|
| Characters, animations, vegetation | 25 GLB (21 characters, 3 animation sets, 1 vegetation kit) in `public/assets/characters`, `animations`, `world/vegetation` | Quaternius packs, CC0, human-made | No |
| Kael (2 of the 21 characters: `odysseus.glb` and its LOD) | Built by `scripts/build-kael.mjs` | Quaternius CC0 parts plus coat, harness, Wayglass, buckler, sword and every texture generated in code. His design follows the AI-generated M3 sheets, but no image or model from a generative model is in the file. | No generative model; designed from AI-generated references, code written with an AI coding assistant (§2.5) |
| Props | `props.glb`, `ithaca-props.glb` | Poly Haven and Quaternius, CC0, human-made | No |
| The real-time voyage, the ship, the islands, the sea, the Gullet's water and whirlpool, the open world's buildings | Built in code at runtime | Procedural geometry and shaders, code written with an AI coding assistant | No generative model (§2.5) |

### 2.3 Audio

| Content | Files | Made with | AI? |
|---|---|---|---|
| Voice lines (narration) | 16 lines (32 files, MP3 and OGG) in `public/audio/farshore/voice` | **Kokoro-82M text-to-speech** (Apache-2.0), rendered offline from scripts written for the game | **Yes** |
| Tutorial narration | 46 lines (92 files) in `public/audio/farshore/tutorial` | Kokoro-82M, offline | **Yes** |
| Whispered voices (hardest difficulty) | 8 phrases (16 files) in `public/audio/farshore/sfx` | Kokoro-82M, then whispered by LPC resynthesis | **Yes** |
| Score and stingers | 31 cues and 7 stingers (76 files) in `public/audio/farshore/score` | Composed as code (`scripts/audio/compose-score.mjs`, written with an AI coding assistant) and performed with the MuseScore General SoundFont (MIT, human-recorded samples) | **Disclose.** No generative audio model, but the composition was written with AI help. |
| Ambience and sampled effects | 10 loops and 32 effects (84 files) | Procedural synthesis (numpy/scipy) from the external audio pack in `docs/ai-eval/Farshore-Audio-Assets`. Its README says no Stable Audio output was used. | **Disclose, to confirm.** No generative audio model. Who wrote the pack's generator code is not recorded (§6). |
| Gameplay sound effects | None (synthesized live in the browser, `src/lib/audio/sounds.ts`) | Deterministic Web Audio synthesis code, written with an AI coding assistant | No generative model at runtime (§2.5) |

### 2.4 Writing

| Content | Where | Made with | AI? |
|---|---|---|---|
| World, names, story, trial text, tutorials, dialogue, quests, Prologue script, UI copy | `src/lib/lore/names.ts`, `src/lib/arcade/*`, `src/campaign/*`, `src/world/regions/*` and the components | Written with an AI writing and coding assistant (Claude) under the developer's direction | **Yes** |
| Localization | None (English only) | n/a | n/a |

### 2.5 Code and fonts

| Content | Made with | AI? |
|---|---|---|
| Game code | Written with an AI coding assistant (Claude) | Productivity use: outside the survey's focus. Content the code *produces* (procedural visuals, the score, sound) is covered above. |
| Fonts: Cinzel, Cormorant Garamond, Inter | Human-made, SIL Open Font License | No |

---

## 3. Draft answers for the survey

**Pre-Generated: tick it.** Proposed description:

> Content in this game was created with the help of AI tools during development:
>
> - **Artwork:** the painted backgrounds, the sea chart and the character, creature and object art were generated with OpenAI's image generation from the developer's art direction, then cut out, edited and assembled for the game.
> - **Voices:** all spoken lines (narration, tutorials and whispers) were synthesized with the Kokoro text-to-speech model from scripts written for the game.
> - **Writing:** the story, dialogue and in-game text were written with the help of an AI assistant.
> - **Music and sound:** the score was composed as code with the help of an AI coding assistant and performed with a sampled instrument library; ambience and sound effects are procedural synthesis. No AI audio generator was used.
>
> The 3D models, textures and sky are human-made CC0 assets (Quaternius, Poly Haven, Kenney). The game runs no AI while you play and sends nothing to any AI service.

**Live-Generated: leave it unticked.** No content is created by AI while the game runs, so no guardrails need describing. (§4 is the evidence, should Valve ask.)

**Adult Only sexual content generated live by AI:** not applicable.

---

## 4. Confirmation: no runtime generative AI

Every AI model was removed on 2026-12-17:
- the language-model rival lines, commentary and Oracle;
- the Ollama, Kaggle and Colab model server and its notebooks;
- the live Kokoro voice (`/api/voice`);
- browser dictation;
- the trained (PPO, ONNX Runtime Web) garden rival;
- all model settings and API keys.

What remains is classic game AI, which is neither generative nor a trained model:
- A* route search;
- Recast navigation meshes and crowds;
- state machines;
- tactic menus scored by rules;
- difficulty that adapts to your last five rounds.

Checked on 2026-12-18:

| Check | Result |
|---|---|
| Runtime dependencies (`package.json` `dependencies`) | `@babylonjs/*`, `@better-auth/mongo-adapter`, `@fontsource-variable/*`, `better-auth`, `class-variance-authority`, `clsx`, `gsap`, `lucide-react`, `mongodb`, `motion`, `next`, `nodemailer`, `radix-ui`, `react`, `react-dom`, `recast-navigation`, `tailwind-merge`, `three`, `zod`. None runs or calls a model. |
| Source (`src/`, `app/`, `server/`) searched for AI SDKs, model runtimes and endpoints (OpenAI, Groq, OpenRouter, Ollama, Anthropic, Hugging Face, Transformers.js, ONNX Runtime, Kokoro, TensorFlow.js, WebLLM, ElevenLabs, Stability, Replicate, `chat/completions`) | No matches |
| Model weights in `public/` (`.onnx`, `.gguf`, `.safetensors`, `.tflite`, `.pt`, `.ort`, tokenizers) | None. The only WASM is Havok physics. |
| API routes | `account`, `attempts`, `auth`, `health`, `rounds`. None calls a model or accepts an API key. |
| Production build output (`.next/`, online and arcade builds) | See §5 |
| Offline tools that do use models | `scripts/audio/render-*.mjs` (Kokoro), development only. They load the model from a folder outside the project, never ship, and are not dependencies. |

## 5. Build output scan

Both production builds were scanned on 2026-12-18: `npm run build`, and `FARSHORE_DEPLOYMENT_MODE=arcade npm run build`. Each scan covered 518 files (15.7 MB) of `.next/` (server, static and standalone output, without the development folder and the build cache). It searched for:

- `api.openai.com`, `api.groq.com`/`groq-sdk`, `openrouter.ai`, `api.anthropic.com`, `generativelanguage.googleapis`;
- `chat/completions`, `/v1/embeddings`, `/v1/audio/speech`;
- `onnxruntime`, `ort-wasm`, `kokoro`, `ollama`, `@huggingface`/`huggingface.co`;
- `speechSynthesis.speak`, `SpeechRecognition`;
- the retired `FARSHORE_API_KEY`, `FARSHORE_MODEL_URL` and `FARSHORE_ENCRYPTION_KEY`.

**Result: no model endpoint, model runtime or speech engine in either build.** The one match was `huggingface.co` in Better Auth's built-in list of social sign-in providers ("Sign in with Hugging Face"), an OAuth login URL that the game never enables: only Google sign-in is configured. It is not an AI service.

The arcade build was also run as a production server. Its crossing film played from Settings, with no development hooks present and no failed requests.

---

## 6. Open points for the developer

1. **Confirm the writing credit.** How much of the text you wrote or rewrote yourself. The draft says "with the help of an AI assistant", which is accurate either way.
2. **Confirm the audio pack's origin.** Say who wrote `docs/ai-eval/Farshore-Audio-Assets/tools/generate_starter.py`. If an AI assistant wrote it, the draft's "procedural synthesis" line stays as it is (already disclosed under "Music and sound"). If you wrote it yourself, that line can say so.
3. **Store art and trailer.** Capsules, key art and screenshots are content too. Generated key art must be disclosed the same way. Screenshots and trailers must show real gameplay.
4. **Fix the misleading files before publishing.** `README.md` and `docs/AI_ARCHITECTURE.md` said the voices were "recorded audio" with "no synthesized speech". Both were corrected on 2026-12-18 to say the speech was synthesized offline.
5. **Keep provenance.** Keep the original PNGs, with their C2PA metadata, in `docs/` or `art-src/` as the record of how each image was made.
