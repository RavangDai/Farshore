# FARSHORE audio design

How FARSHORE sounds, why, and how to rebuild it. The code is in `src/lib/audio/`; the asset scripts are in `scripts/audio/`.

## The audit (2026-11-26)

Before this overhaul the existing assets were measured with an AudioSet classifier (`Xenova/ast-finetuned-audioset-10-10-0.4593`) and BS.1770 loudness:

| Asset | Heard as | Verdict |
|---|---|---|
| All ten music loops (pack "procedural starters") | Electric piano, Keyboard | Replaced by the score |
| `victory`, `checkpoint-complete` | Ringtone, Ding-dong | Replaced by orchestral stingers |
| `sailor-rescue` | Doorbell | The procedural lyre `rescue` plays instead |
| `gate-open` | Explosion | Replaced by the `gate-mechanism` recipe |
| `maelstrom-surge`, `sail-flap` in Aeolus | Static, White noise | Recipes (`splash-big`, `flap`) instead |
| `sea-monster-roar`, `raft-creak`, `water-splash` | generic "Sound effect" | Recipes (`roar`, `creak`, `splash`) instead |
| `ui-back`, `glass-open/close` | Sigh, Zipper, Speech | New interface family |
| `bow-twang`, `target-hit`, `boulder-rumble`, `magic-pulse`, `ui-hover` | Plucked string, Bang, Explosion, Glockenspiel, Ding | Kept |
| Procedural recipes (89) | Mostly correct | Kept; loudness rebalanced (below) |

The engine had its own problems: the music ducked about 13 dB and came straight back in under 0.5 s; the live AI voices played on a second AudioContext that bypassed the master volume, limiter and mute; and both master compressors ran with Web Audio's default 30 dB knee and automatic make-up gain, which added about 6 dB to everything and squashed it.

## The mix

One graph, seven channels, each with its own slider (Settings → Sound):

```
score ─ duck ─ speech pocket ─ peril muffle ─ hush ┐
ambience ─ duck ─ hush ────────────────────────────┤
effects ─ duck ────────────────────────────────────┼─ glue compressor ┐
interface ─ duck ──────────────────────────────────┘                  ├─ master ─ limiter ─ safety clipper
narration ─ speech leveller ──────────────────────────────────────────┘
```

* `src/lib/audio/mix.ts` holds every level. The compressors use a hard knee, so their make-up gain is known (`(1 / curve(0 dBFS))^0.6`) and divided out: compressing never makes the game louder. The browser check measured 4.80, 6.00 and 1.425 dB of make-up for glue, leveller and limiter, exactly as computed.
* The sliders stay linear (a saved 0.24 still means 0.24); per-channel reference gains place the defaults where a film mix would: dialogue near -18 LUFS, the full score about 5 dB under it, the big effects level with the voice, the interface well below.
* **Ducking.** A recorded voice line takes the score down 15 dB with a 5 dB cut at 2.4 kHz and 3 dB at 4.8 kHz, the ambience 9 dB, the effects 4 dB and the interface 2 dB, in about 0.4 s. When the voice ends they wait 0.45 s and return over about 2 s. A live line holds the duck from its first sentence to its last, so the music never swells in the pauses.
* **Narration underscore.** Under a chapter narration the cue's pulse and drive step back to 30% and a warm open-fifth pad (the `underscore` cue) rises under the bard.
* **Spatial cues.** Every sound has a pan and a distance (0 beside you, 1 far off): farther is quieter, low-passed (air absorption) and wetter. The Cyclops' footfalls and breathing come closer as he does. Each scene has its own reverb (cave long and dark, sea short and open). Stereo panning is used rather than HRTF, which costs CPU per voice and only helps on headphones.
* **Never annoying.** Interface sounds have minimum gaps, vary a little each time, and get softer when many are fired within 2.5 s. At most 4 copies of a sound and 24 voices play at once.
* **Mute.** "Music & sounds" off suspends the graph and silences the recorded voices too, as its label says.

## The score

`src/lib/audio/score.ts` is the single source of truth for the cues; `scripts/audio/compose-score.mjs` composes them (reading the same tempos and lengths) and renders each stem through the MuseScore General SoundFont; `scripts/audio/master_score.py` adds a synthesised concert-hall reverb, sets each stem's loudness, and writes OGG Vorbis plus an MP3 fallback.

Every cue is centred on D, so any two crossfade cleanly and the overlays sit under any of them. The one recurring idea is the **homeward motif** (D, a rising fifth, an upper-neighbour fall back to D): the horns at the menu, the lyre in Ithaca, the brass in major when a trial is won.

| Cue | Mood | Stems | Instruments |
|---|---|---|---|
| menu | mysterious, majestic | bed, pulse | low strings, choir, horns, harp, timpani; the motif on horns |
| voyage | expansive, adventurous | bed, pulse, drive | strings, celli ostinato, horns and oboe, taiko and timpani |
| lotus | hypnotic, unsettling | bed, pulse, drive | pedal D, voices, bowed glass, harp ostinato, pan flute, hand drums |
| cyclops | heavy, dark, pursuing | bed, pulse, drive | basses, tuba, low choir, celli ostinato, taiko, brass stabs |
| aeolus | swirling, stormy | bed, pulse, drive | string runs, flutes, harp glissandi, brass calls, timpani rolls |
| circe | enchanting, sly | bed, pulse, drive | harp waltz, English horn, celesta, pizzicato, temple-block clock |
| sirens | seductive, dangerous | bed, pulse, drive | voices (the song itself), harp, tremolo celli, heartbeat drums |
| scylla | terror, relentless | bed, pulse, drive | tremolo strings, low choir, 8th-note taiko and timpani, brass |
| calypso | longing, storm | bed, pulse, drive | a cello line of longing, harp, timpani rolls, brass swells |
| bow | noble, tense | bed, pulse, drive | the motif on lyre, oboe, march drums, snare rolls, brass |
| wrath | relentless, intimidating | bed | tremolo basses, a tritone choir cluster, bowed glass, cymbal swells |
| underscore | warm, supportive | bed | open-fifth strings and voices |

Stingers: victory (powerful resolution), defeat (haunting English horn), unlock (rising flourish), correct (suspension resolving), wrong (restrained minor second), chime (bronze bells and horns), begin (low boom under the gate).

**Adaptive states** (`scoreMix` in `score.ts`): the main menu plays the menu cue; the map plays the voyage cue with its drive half open; a briefing plays the trial's bed with a hint of its pulse; in play the pulse is always there and the drive opens with real tension (a chase at full tension is the drive at full); near defeat the pulse and drive thin, the score muffles towards 700 Hz and a heartbeat rises; a win plays the victory stinger over the voyage cue; a loss plays the defeat stinger over the trial's bed, muffled.

Tension and peril come from the rules that decide each round (`danger()` in `cues.ts`): the Cyclops' gap and hits, the Lotus guardians' pursuit, Aeolus' gusts, Calypso's lightning, the Sirens' temptation, Scylla's hull and whirlpool, how close Vessaline is and how sure of you, and a rival ahead as time runs out at the bow.

Loops are rendered three times and the middle pass kept, a whole number of the synthesiser's 128-sample blocks long, with the first quarter second blended in from what really follows the end; the reverb is convolved circularly. Every stem wraps with no step larger than its neighbouring samples, after Vorbis encoding.

## Interface sounds

One per purpose (`UI_SOUNDS` in `voyage-audio.ts`); a button can name its own with `data-sfx`.

| Purpose | Sound |
|---|---|
| hover | a small bronze bowl touched with a felt mallet |
| button | a soft brass latch, pressed and released |
| back / close a panel | the latch, lower; a gentle descending breath |
| tab, option, island | one lyre string and a bronze tick |
| switch | a latch and a faint bell |
| begin a trial | an ancient gate (bolt, chain ratchet, stone grind, hinge creak, settling boom) under an orchestral boom |
| difficulty | bronze struck in ceremony over a frame drum |
| correct / wrong answer | the `correct` / `wrong` stingers |
| a trial first cleared | the `unlock` flourish; otherwise the bronze `chime` |
| open the map | parchment unfolding |
| locked | a dull knock on wood |

There is no shop in FARSHORE, so no purchase sound was added.

## Each trial's identity

On the menus each island plays its own one-shots over its ambience; in play only the ones marked `play`, since there every sound means something.

* **The Deepshepherd's Hollow** (`cyclops-cave`): heavy footfalls closing with the pursuit, his breathing in the dark (nearer as he nears), stones loosening from the roof, cave reverb, the chase drums of the cue's drive.
* **The Hushbloom Garden** (`lotus-eaters`): the hypnotic harp ostinato, real whispered phrases far off ("Stay. Forget the sea."), wind in the leaves, a brook, birds.
* **The Gale Reaches** (`aeolus`): sails flapping, gusts, distant thunder, the swirling string runs.
* **The Glass Conservatory** (`circes-palace`): rain on the glass and potions somewhere at work; her steps and the hum of her lamp come nearer as she does. Each scare has its own sound, set off by the rules that stage it, so sound and picture agree.
* **The Choir Narrows** (`sirens-passage`): the Hollow Choir's far song, a harp, the song sung by the cue's voices.
* **The Gullet Strait** (`scylla-charybdis`): a deep roar and surging water far off, thunder, the whirlpool bed driven by its pull.
* **The Driftwreck Crossing** (`calypsos-raft`): the raft creaking, spray, rain and thunder.
* **The Hall of Twelve Rings** (`ithaca`): a bowstring and the arrow finding its target in the hall.

## The voyage between islands

The real-time voyage (`voyageCues` in `src/lib/story/voyage.ts`) plays over the voyage cue. Its one-shots are timed to the film and panned to where the sound is on screen, so they swap sides when the route mirrors the scene:

- **Throughout:** the sea and the wind from the start (the wind louder on windier routes), the sail filling, hull creaks, rope strain and flaps.
- **The oars:** every stroke's catch, taken from the same stroke the rowers pull (`catchesBetween` in the deck script). It is loud, with a splash, on the low shot beside the oars, and quiet elsewhere.
- **Kael's footsteps:** one on the planks for each footfall of his walk to the prow (`kaelSteps`).
- **The Veilstone:** the rigging's clink as the Wayglass needle settles. If the stone was won, the relic sound, a bright ting and the blessing as it lights in the ring; if not, none of the three.
- **The reveal:** a gust as the camera lifts, then a low rumble on the reveal of the island ahead.
- **The weather:** rain on wet routes; two more gusts in high wind; birds near land on fair routes; the whirlpool's roar on the approach to the Gullet Strait; thunder 0.4 s after each lightning flash, the first far off and the rest near.

A skip stops the film's clock, so no further cue fires; sounds already started ring out. Every sound is one of the game's recipes, rendered in the browser; nothing is fetched or generated by a service. The narration and the sound settings are unchanged.

## The Sleeper's Wrath

FARSHORE has no separate "Impossible" mode, so the Sleeper's Wrath is the sound of the **Hard** difficulty in a real round (not a practice, the demo or the lab). Under the trial's own cue a tempo-less drone (the `wrath` cue) rises with tension; every 7-15 s (sooner as tension rises) one of: the Sleeper whispers from somewhere ("We see you.", "Wake us.", "Kneel, wanderer.", "The deep remembers."), something vast strikes far off, distant thunder or a bronze bowl pitched low, or the score and the air fall silent for 1.6-2.6 s before a deep supernatural impact. Nothing fires over a voice. Near defeat the heartbeat takes over, as in every mode.

## Performance

Files load per place, on demand, and are decoded once into a cache bounded at 200 MB, the least recently used going first (a trial's three stems take about 40 MB decoded). Interface stingers load as soon as audio is unlocked. Procedural sounds render once per variant while the briefing is read. A scripted browser session through the title, map, a briefing, a round and a result fetched 33 files, 7.5 MB in all (measured before the Oracle was removed, so a little less now). The score is 16 MB of OGG and 13 MB of MP3 fallback on disk.

## Verifying

* `npm test` covers the rules: `tests/audio-score.test.mjs` (adaptive states, duck depths, make-up gain, the clipper, peril, interface routing), `tests/audio-engine.test.mjs` (channels, stems in sync, ducking and its release, stingers, the underscore, distance, Wrath, background tabs), `tests/audio-library.test.mjs` (every file present in both formats).
* A headless Edge session against the dev server (title and intro narration, map, Cyclops briefing and chapter, a Hard round to defeat, a victory, mute and unmute, every interface sound alone): no clipping anywhere (peak -8.9 dBFS), every duck at -15 dB, mute suspends and unmute resumes, settings persist, no page errors. Interface peaks in the real mix run from about -28 dBFS (hover, switch) through -20 (buttons) to -13 (begin); victory is the loudest moment at -12.7.

## Rebuilding the assets

```bash
# the score (needs the SoundFont and spessasynth_core; neither ships with the game)
curl -O https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3
npm i --no-save spessasynth_core@4.4.12
node --experimental-strip-types scripts/audio/compose-score.mjs --soundfont MuseScore_General.sf3
# the whispered phrases (Kokoro, offline: see "Voice lines" below for the tools)
node --experimental-strip-types scripts/audio/render-whispers.mjs [name ...]
# mastering (python -m pip install numpy scipy soundfile)
python -I scripts/audio/master_score.py            # the score, stingers and whispers
python -I scripts/audio/master_score.py --whispers [name ...]   # only the whispers
```

### Voice lines

The narrator's chapter lines, the characters' lines and the narrated "How to play" lines are recorded files. The game plays them and runs no speech model. They are rendered once, offline, with Kokoro-82M, then mastered:

```bash
# the speech engine lives outside the project; it is not a game dependency
npm install --prefix <tools-dir> kokoro-js@1.2.1 @huggingface/transformers@3.8.1
export FARSHORE_VOICE_TOOLS=<tools-dir>
node --experimental-strip-types scripts/audio/render-voices.mjs [line-id ...]    # src/lib/audio/library.ts LINES
node --experimental-strip-types scripts/audio/render-tutorial.mjs [line-id ...]  # src/lib/arcade/tutorial.ts
python -I scripts/audio/master_audio.py --voices [line-id ...]
python -I scripts/audio/master_tutorial.py [line-id ...]
```

* **Casting** is `CAST` in `scripts/audio/voice-tools.mjs`: one Kokoro voice and speed per speaker. Big voices get their weight from EQ in the browser, never from a pitch shift.
* **Invented names** are respelled for the engine by `spoken()` in `src/lib/lore/names.ts` (Kael is read as "Kay-el", Vhorrak as "Vorrak", the Thornwardens as "Thorn-wardens"). The subtitles keep the real spelling.
* **Checking.** Every line was transcribed with Whisper (`whisper-base.en`) and compared with its subtitle. On the 2026-12-17 render the mean word error rate was 2.1% on the nine narrator lines and 7.2% on the sixteen "How to play" lines that changed. Three of the four new whispers came back word for word; the fourth, "Kneel, wanderer.", was heard as "Neil wanderers", which sounds the same. Nearly all the remaining errors are invented names spelled the ordinary way ("Goroth", "Vorak", "Thorne Wardens", "Savera"), which sound right. Changing a line means re-rendering and checking that line; the subtitle in `audio-manifest.json` must match `LINES` (a test checks it).
* **Disclosure.** These are AI-generated voices. A human recording can replace any file: keep its id, record it at the same text, and master it the same way.

The audio pack's ambience, voice lines and effects are mastered by `scripts/audio/master_audio.py` as before. The narrated "How to play" lines (`public/audio/farshore/tutorial`) get the same voice treatment from `scripts/audio/master_tutorial.py`. They play through `VoyageAudio.tutorial()` as chapter narration, so the score's motion steps back and the underscore holds the bard up, just as it does for his arrival lines.

## Licences and attribution

| What | Source | Licence | Attribution |
|---|---|---|---|
| The score and stingers (composition) | Original, `scripts/audio/compose-score.mjs` | Part of FARSHORE | None needed |
| The instrument samples the score is rendered with | MuseScore General SoundFont 0.2 (osuosl.org) | MIT | Required: the notices in `public/audio/farshore/score/LICENSE-MuseScore_General.md` (FluidR3 by Frank Wen; FluidR3Mono by Michael Cowgill; MuseScore General adaptation by S. Christian Collins; temple blocks by Ethan Winer; drumline cymbals by Michael Schorsch) ship with the files |
| The voice lines (narration, characters, "How to play") | Original lines spoken by Kokoro-82M (Apache-2.0), rendered offline | Part of FARSHORE | None needed (AI-generated: disclose on store pages) |
| The whispered phrases | Original lines spoken by Kokoro-82M (Apache-2.0), whispered by LPC resynthesis | Part of FARSHORE | None needed |
| Procedural effects and interface sounds | Original code, `src/lib/audio/sounds.ts` | Part of FARSHORE | None needed |
| spessasynth_core 4.4.12 | npm (build-time tool only, not shipped) | Apache-2.0 | None needed for the rendered audio |
| The audio pack (ambience, voice starters, effects) | `docs/ai-eval/Farshore-Audio-Assets` | As before | Unchanged |
