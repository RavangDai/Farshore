import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { LINES, PLACES, SAMPLES, TRIAL_PLACE, ambienceUrl, lineUrl, pickFormat, sampleUrl } from "../src/lib/audio/library.ts";
import { CUES, STINGERS, stemUrl, stingerUrl } from "../src/lib/audio/score.ts";
import { voices } from "../src/lib/arcade/rivals.ts";
import { trials } from "../src/lib/arcade/arcade.ts";

const pack = JSON.parse(readFileSync(new URL("../docs/ai-eval/Farshore-Audio-Assets/audio-manifest.json", import.meta.url), "utf8"));
const status = JSON.parse(readFileSync(new URL("../public/audio/farshore/generation-status.json", import.meta.url), "utf8"));
const inPublic = url => existsSync(new URL(`../public${url}`, import.meta.url));

test("the registry carries the pack's scenes, narration, lines, subtitles and effects", () => {
  assert.deepEqual(Object.keys(PLACES).sort(), Object.keys(pack.scenes).sort());
  for (const [place, scene] of Object.entries(pack.scenes)) {
    assert.equal(PLACES[place].name, scene.name, place);
    assert.equal(PLACES[place].narration, scene.narration, `${place} narration`);
  }
  // The pack's Oracle lines and sounds went with the Oracle; every other line keeps the words it says.
  const kept = names => names.filter(n => !n.startsWith("oracle-")).sort();
  assert.deepEqual(Object.keys(LINES).sort(), kept(Object.keys(pack.voices)));
  for (const id of Object.keys(LINES)) assert.equal(LINES[id].subtitle, pack.voices[id].subtitle, `${id} subtitle`);
  // Every pack effect, plus the whispered phrases made for FARSHORE (scripts/audio/render-whispers.mjs).
  assert.deepEqual(Object.keys(SAMPLES).filter(n => !n.startsWith("whisper-")).sort(), kept(Object.keys(pack.sfx)));
});

test("each speaker has one consistent voice, and narration is the narrator's", () => {
  const byRole = new Map();
  for (const [id, line] of Object.entries(LINES)) {
    assert.ok(line.voice in voices, `${id} speaks with a real voice`);
    if (byRole.has(line.role)) assert.equal(byRole.get(line.role), line.voice, `${line.role} keeps one voice`);
    byRole.set(line.role, line.voice);
  }
  assert.equal(byRole.get("Narrator"), "bard");
  assert.ok(Object.values(LINES).every(l => l.kind !== "oracle"), "no Oracle lines remain");
  assert.deepEqual(Object.keys(TRIAL_PLACE).sort(), trials.map(t => t.id).sort());
});

test("every mastered file is in public/, in both formats", () => {
  for (const format of ["ogg", "mp3"]) {
    for (const place of Object.keys(PLACES)) assert.ok(inPublic(ambienceUrl(place, format)), ambienceUrl(place, format));
    for (const id of Object.keys(LINES)) assert.ok(inPublic(lineUrl(id, format)), lineUrl(id, format));
    for (const name of Object.keys(SAMPLES)) assert.ok(inPublic(sampleUrl(name, format)), sampleUrl(name, format));
    for (const [cue, info] of Object.entries(CUES)) for (const stem of info.stems) assert.ok(inPublic(stemUrl(cue, stem, format)), stemUrl(cue, stem, format));
    for (const id of Object.keys(STINGERS)) assert.ok(inPublic(stingerUrl(id, format)), stingerUrl(id, format));
  }
});

test("generation status records truthfully which assets were upgraded", () => {
  for (const id of Object.keys(LINES)) assert.match(status.voice[id], /Kokoro-82M/, id);
  for (const kind of ["ambience", "sfx"]) for (const [name, note] of Object.entries(status[kind])) assert.match(note, name.startsWith("whisper-") ? /Kokoro-82M.*whispered/ : /Original procedural starter/, `${kind}/${name}`);
  assert.equal(status.music, undefined, "the pack's music loops were replaced by the score");
  for (const [cue, info] of Object.entries(CUES)) for (const stem of info.stems) assert.match(status.score[`${cue}-${stem}`], /MuseScore General/, `${cue}-${stem}`);
});

test("OGG where the browser decodes Vorbis, MP3 otherwise", () => {
  assert.equal(pickFormat(type => (type.includes("ogg") ? "probably" : "")), "ogg");
  assert.equal(pickFormat(() => ""), "mp3");
});
