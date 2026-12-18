// The Forgotten Shore: the first open-world island (about 180 x 180 m).
//
// A castaway wakes beside a wrecked boat on the south beach. A trail climbs
// through an olive grove; paved steps rise to a ruined Temple of Athena on the
// central hill; a ridge path runs east to a watchtower on the headland; a
// ravine in the western cliffs hides a sea cave. Everything here is data: the
// world engine builds terrain, places landmarks and tracks the objective from
// it (src/world/regions/forgotten-shore/build.ts places the architecture).
//
// Axes: +x east, +z north, +y up; sea level is y = 0.

import type { RegionDefinition } from "../../types.ts";

export const FORGOTTEN_SHORE: RegionDefinition = {
  id: "forgotten-shore",
  name: "The Forgotten Shore",
  terrain: {
    seed: 4417,
    size: 260,
    island: { centre: [0, 0], radius: 86, shoreNoise: 10, height: 4.6, seabed: -9, shelf: 16 },
    noise: { amplitude: 3, scale: 34, octaves: 4 },
    features: [
      // The temple hill and the low hills that frame it to the north.
      { kind: "plateau", at: [22, 34], radius: 12.5, height: 16.2, falloff: 24, stretch: [1.05, 1.35] },
      { kind: "bump", at: [-12, 52], radius: 24, height: 7.5, falloff: 10 },
      { kind: "bump", at: [44, 62], radius: 20, height: 5.5, falloff: 8 },
      // The olive grove: a broad terrace in a shallow valley.
      { kind: "plateau", at: [-34, -18], radius: 15, height: 6.2, falloff: 16 },
      // Dunes and a hollow behind the beach.
      { kind: "bump", at: [-22, -50], radius: 9, height: -1.1, falloff: 6 },
      { kind: "bump", at: [16, -60], radius: 8, height: 1.4, falloff: 6 },
      // The eastern headland and its watchtower.
      { kind: "ridge", from: [46, 4], to: [86, -24], width: 9, height: 20.5, falloff: 15 },
      { kind: "plateau", at: [63, -9], radius: 8.5, height: 22, falloff: 20 },
      // The western cliffs.
      { kind: "ridge", from: [-56, -26], to: [-77, 30], width: 11, height: 15, falloff: 13 },
      // A sea stack off the beach, for the view from the wreck.
      { kind: "bump", at: [36, -92], radius: 4.5, height: 11, falloff: 2.5 },
      { kind: "bump", at: [44, -95], radius: 2.5, height: 5, falloff: 2 },
      // The ravine down to the sea cave, and the cave itself (roofed by build.ts).
      { kind: "cut", from: [-56, 0], to: [-67, 9], width: 5, height: 2.6, falloff: 5 },
      { kind: "cut", from: [-67, 9], to: [-78, 14], width: 8, height: 1.4, falloff: 1.4 },
      // Rock where the land is steep.
      { kind: "rocky", at: [66, -12], radius: 26, strength: 1 },
      { kind: "rocky", at: [-74, 10], radius: 30, strength: 1 },
      { kind: "rocky", at: [22, 34], radius: 34, strength: 0.55 },
      { kind: "rocky", at: [38, -92], radius: 9, strength: 1 },
    ],
    paths: [
      { id: "beach-grove", points: [[-6, -68], [-12, -56], [-20, -44], [-27, -32], [-32, -24]], width: 2.6 },
      { id: "grove-temple", points: [[-26, -14], [-14, -4], [-2, 6], [8, 14], [16, 20], [20, 22]], width: 3.2, paved: true },
      { id: "temple-tower", points: [[34, 30], [44, 22], [50, 10], [55, 0], [59, -6]], width: 2.4 },
      { id: "grove-cave", points: [[-44, -14], [-52, -6], [-56, 0], [-62, 5], [-67, 9]], width: 2.4 },
      { id: "beach-east", points: [[6, -70], [18, -64], [30, -54], [42, -40], [50, -26], [54, -10], [57, -4]], width: 2.2 },
    ],
    beach: { top: 1.7, blend: 1.3 },
    // The wreck's beach, and a small cove under the western cliffs.
    coves: [{ at: [2, -80], radius: 44 }, { at: [-58, -38], radius: 16 }, { at: [30, 70], radius: 22 }],
  },
  landmarks: [
    { id: "shipwreck", name: "Shipwreck Beach", epithet: "Where the sea let you go", at: [0, -74], radius: 22, ambience: "beach", icon: "wreck" },
    { id: "grove", name: "The Olive Grove", epithet: "Old trees, older stones", at: [-34, -18], radius: 22, ambience: "grove", icon: "olive" },
    { id: "temple", name: "Veilkeeper Shrine", epithet: "The grey-eyed goddess keeps watch", at: [22, 34], radius: 19, ambience: "temple", icon: "temple" },
    { id: "watchtower", name: "The Ancient Watchtower", epithet: "The whole sea, end to end", at: [63, -9], radius: 13, ambience: "highland", icon: "tower" },
    { id: "cave", name: "The Hidden Sea Cave", epithet: "The tide remembers", at: [-75, 12], radius: 10, ambience: "cave", icon: "cave" },
  ],
  interactables: [
    {
      // Once the shore has told its story: a fishing boat on the beach, bound for Ithaca.
      id: "shore.passage", kind: "travel", destination: "ithaca", afterObjective: true, label: "Travel to Saltspire", at: [-14.4, 1.4, -84.2], radius: 3, landmark: "shipwreck", repeatable: true,
      title: "A boat for Saltspire",
      text: "A fishing boat drawn up on the sand, her sail brailed to the yard. Her owner, an old man called Kreon, says he sails to Saltspire with the morning wind and has room for one more.",
    },
    {
      id: "shipwreck.hull", kind: "inspect", label: "Inspect the wreck", radius: 2.6, facing: 70, landmark: "shipwreck", repeatable: true,
      title: "The wreck",
      text: "The hull split along the keel when she struck. The painted eye on her prow still stares out to sea, watching for a harbour she never reached. Whatever brought you here, it was not this boat's fault.",
    },
    {
      id: "grove.shrine", kind: "read", label: "Read the shrine stone", radius: 2.4, facing: 70, landmark: "grove", repeatable: true,
      title: "A shrine among the olives",
      text: "Someone keeps this place: the bowl holds fresh olive oil and a sprig of thyme. The stone reads: “For the grey-eyed one, who planted the first olive. Walk up, wanderer. She is waiting.”",
    },
    {
      id: "temple.inscription", kind: "examine", label: "Examine the inscription", radius: 2.6, facing: 65, landmark: "temple", repeatable: true,
      title: "THE EDGE IS KEPT",
      text: "Cut in the old Veilkeeper hand: “The sailors of this shore set an owl in bronze upon the altar. Whoever is lost may take it up: it knows the way home.”",
    },
    {
      id: "temple.relic", kind: "collect", label: "Take up the bronze owl", radius: 2.2, facing: 75, landmark: "temple", repeatable: false,
      requires: ["temple.inscription"], blocked: "Read the inscription first",
      title: "The Bronze Owl",
      text: "Warm, as if it has been sitting in the sun, though the cella is in shadow. Its eyes are inlaid with gold. You feel watched, and not unkindly.",
    },
    {
      id: "watchtower.survey", kind: "survey", label: "Light the beacon", radius: 2.6, facing: 80, landmark: "watchtower", repeatable: false,
      title: "The view from the watchtower",
      text: "The whole shore lies open: the wreck on the sand, the grove, the temple pale on its hill, the dark mouth of a cave in the western cliffs. Beyond them, only sea, and a smudge of land on the horizon.",
    },
    {
      id: "cave.lamp", kind: "light", label: "Take the oil lamp", radius: 2.4, facing: 80, landmark: "cave", repeatable: false,
      title: "An oil lamp",
      text: "A clay lamp with a bronze handle, still half full of oil, left in a niche at the cave mouth. You light it from the embers of the torch. Your lamp key raises or lowers it.",
    },
    {
      id: "cave.carvings", kind: "examine", label: "Examine the carvings", radius: 2.6, facing: 70, landmark: "cave", repeatable: true,
      title: "Ships on the wall",
      text: "Scratched into the wet stone, dozens of little ships, each with its rowers drawn as a comb of lines. Sailors waiting out storms, counting the days. The newest is barely weathered.",
    },
    {
      id: "cave.token", kind: "collect", label: "Pick up the bronze token", radius: 2, facing: 80, landmark: "cave", repeatable: false,
      title: "The Mariner’s Token",
      text: "A bronze disc wedged behind the rocks, stamped with a ship on one face and an owl on the other. Someone hid it here to be found.",
    },
  ],
  objective: {
    id: "echoes-of-the-shore",
    title: "Echoes of the Shore",
    steps: [
      { id: "wake", label: "Wake on Shipwreck Beach", when: { start: true } },
      { id: "explore", label: "Explore the shore (3 places)", when: { explored: 3 } },
      { id: "temple", label: "Find the Veilkeeper Shrine", when: { discovered: "temple" } },
      { id: "inscription", label: "Examine the inscription", when: { interacted: "temple.inscription" } },
      { id: "relic", label: "Take up the bronze owl", when: { interacted: "temple.relic" } },
      { id: "beacon", label: "Light the beacon on the watchtower", when: { interacted: "watchtower.survey" } },
      { id: "token", label: "Find what the sea cave hides", when: { interacted: "cave.token" } },
    ],
  },
  spawn: { id: "spawn", at: [-7, 0, -69], yaw: 0.35, landmark: "shipwreck" },
  checkpoints: [
    { id: "beach", at: [-6, 0, -64], yaw: 0.3, landmark: "shipwreck" },
    { id: "grove", at: [-30, 0, -24], yaw: 0.8, landmark: "grove" },
    { id: "temple", at: [16, 0, 19], yaw: 0.5, landmark: "temple" },
    { id: "watchtower", at: [57, 0, -3], yaw: 2.2, landmark: "watchtower" },
    { id: "cave", at: [-60, 0, 3], yaw: -1, landmark: "cave" },
  ],
  wadeDepth: 1.15,
  killHeight: -7,
};
