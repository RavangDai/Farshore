# Third-party notices

FARSHORE: Beyond the Veil is built on the open-source software and the openly licensed assets listed here. Each package's full licence text ships in its folder under `node_modules/`; asset licences are in the files named below.

FARSHORE runs no AI model and depends on no paid service. Accounts (MongoDB, email delivery, optional Google sign-in) are services the person hosting the game chooses and configures; the game plays without them.

## Software shipped with the game

Versions are those installed when this file was written (2026-12-17). `npm ls --prod` lists the full tree, including the packages these depend on.

| Package | Version | Licence | Use |
|---|---|---|---|
| [Next.js](https://nextjs.org) (`next`) | 16.3.4 | MIT | Web framework and server |
| [React](https://react.dev) (`react`, `react-dom`) | 19.2.6 | MIT | Interface |
| [Babylon.js](https://www.babylonjs.com) (`@babylonjs/core`, `@babylonjs/loaders`) | 9.39.0 | Apache-2.0 | The 3D world and campaign renderer |
| [Havok Physics for Babylon.js](https://www.npmjs.com/package/@babylonjs/havok) (`@babylonjs/havok`) | 1.3.14 | MIT | Physics and the character controller; `HavokPhysics.wasm` is served locally |
| [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) (`recast-navigation`) | 0.44.0 | MIT | Navigation meshes and crowds (wraps Recast & Detour, zlib licence) |
| [three.js](https://threejs.org) (`three`) | 0.186.1 | MIT | The trials' 3D scenes |
| [GSAP](https://gsap.com) (`gsap`) | 3.15.1 | GSAP Standard "No Charge" licence ([terms](https://gsap.com/standard-license)) | Film and menu animation. Free for commercial use; the licence forbids using GSAP in a tool that competes with Webflow's visual animation builders. |
| [Motion](https://motion.dev) (`motion`) | 14.14.0 | MIT | Interface animation |
| [Radix UI](https://www.radix-ui.com) (`radix-ui`) | 1.6.7 | MIT | Accessible dialogs, menus and controls |
| [Lucide](https://lucide.dev) (`lucide-react`) | 1.31.0 | ISC (with MIT notices for icons inherited from Feather) | Icons |
| [Better Auth](https://better-auth.com) (`better-auth`, `@better-auth/mongo-adapter`) | 1.7.7 | MIT | Accounts |
| [MongoDB Node.js driver](https://github.com/mongodb/node-mongodb-native) (`mongodb`) | 7.7.0 | Apache-2.0 | Saved progress and round history |
| [Nodemailer](https://nodemailer.com) (`nodemailer`) | 10.1.0 | MIT-0 | Account emails |
| [Zod](https://zod.dev) (`zod`) | 4.6.7 | MIT | Data validation |
| [class-variance-authority](https://github.com/joe-bell/cva) | 0.7.1 | Apache-2.0 | Component styles |
| [clsx](https://github.com/lukeed/clsx) | 2.1.1 | MIT | Class names |
| [tailwind-merge](https://github.com/dcastil/tailwind-merge) | 3.6.0 | MIT | Class names |

## Fonts

| Font | Licence | Source |
|---|---|---|
| Cinzel (`@fontsource-variable/cinzel`) | SIL Open Font License 1.1 | Fontsource |
| Cormorant Garamond (`@fontsource-variable/cormorant-garamond`) | SIL Open Font License 1.1 | Fontsource |
| Inter (`@fontsource-variable/inter`) | SIL Open Font License 1.1 | Fontsource |
| Press Start 2P, Pixelify Sans, VT323 | SIL Open Font License 1.1 | Bundled in `public/fonts/`, licence in `public/fonts/OFL.txt` |

## Development and build tools (not shipped)

| Package | Licence | Use |
|---|---|---|
| TypeScript | Apache-2.0 | Type checking |
| Tailwind CSS (`tailwindcss`, `@tailwindcss/postcss`), `tw-animate-css` | MIT | Styles |
| glTF Transform (`@gltf-transform/core`, `extensions`, `functions`) | MIT | 3D asset pipeline |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | MIT | Mesh compression and simplification for the 3D assets |
| [sharp](https://sharp.pixelplumbing.com) | Apache-2.0 (libvips: LGPL-3.0, loaded as a separate library) | Image processing for the asset builders |
| mongodb-memory-server | MIT | A throwaway database for the tests |
| `@types/*` | MIT | Type definitions |

The Python asset scripts in `scripts/` use NumPy (BSD-3-Clause), SciPy (BSD-3-Clause), soundfile (BSD-3-Clause, with libsndfile, LGPL-2.1), OpenCV (Apache-2.0) and Pillow (MIT-CMU). The music was rendered with the MuseScore General SoundFont (MIT) and spessasynth (Apache-2.0); see [docs/AUDIO-DESIGN.md](docs/AUDIO-DESIGN.md).

### Offline voice rendering (not shipped, not a dependency)

The recorded voice lines are rendered once, on a developer's machine, by `scripts/audio/render-*.mjs`. The game never loads a speech model. The tools are installed outside the project (see `scripts/audio/voice-tools.mjs`) and are not in `package.json`:

| Tool | Version | Licence |
|---|---|---|
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (ONNX export `onnx-community/Kokoro-82M-v1.0-ONNX`) | v1.0 | Apache-2.0 |
| kokoro-js | 1.2.1 | Apache-2.0 |
| `@huggingface/transformers` | 3.8.1 | Apache-2.0 |
| phonemizer (eSpeak NG compiled to WebAssembly) | 1.2.1 | Apache-2.0 |
| onnxruntime-node | 1.21.0 | MIT |
| Whisper (`Xenova/whisper-base.en`, `whisper-tiny.en`), to check each line is understood | — | Apache-2.0 (OpenAI Whisper weights: MIT) |

## Art, models, textures and sound

- 3D characters, animation and open-world models: Quaternius packs and Poly Haven textures, models and sky, all CC0 1.0. Sources, changes and checksums: [docs/ASSET_LICENSES.md](docs/ASSET_LICENSES.md) and `public/assets/asset-manifest.json`.
- Controller prompts: [Kenney Input Prompts](https://kenney.nl/assets/input-prompts), CC0 1.0.
- Painted art, sprites and sound: [docs/ART-CREDITS.md](docs/ART-CREDITS.md). Some painted images were made with image generation tools, and the recorded voice lines were rendered with the Kokoro-82M speech model (Apache-2.0). That page lists which.
- Gameplay sound effects are synthesized in code (`src/lib/audio/sounds.ts`) and are original.

## Earlier dependencies, removed

These were part of earlier versions and are no longer used by the game: Kokoro-82M through kokoro-js and Transformers.js as a live voice (they remain offline authoring tools, above), ONNX Runtime Web (the trained garden rival), and the Ollama, Colab and Kaggle model servers. Their history is in [docs/archive/ai-models/](docs/archive/ai-models/).
