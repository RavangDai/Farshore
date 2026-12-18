// The Harbor of Ithaca (Phase 4): an original Greek harbour town, built as data.
//
// The town climbs from the sea: the Grand Harbor's quays (1.8 m), the Agora
// one flight up (5 m), houses on terraces to the west and north (7-14 m), the
// training ground on the east shoulder (9 m) and the Temple of Athena on the
// hill above everything (22 m). The shipyard and the player's ship lie on the
// east side of the bay, the Wandering Sailor tavern on the west quay.
//
// LAYOUT is shared with the builder (build.ts) and the navigation checks, so a
// terrace, its walls and its stairs can never disagree about where they are.
// +x east, +z north (the sea is south), metres; sea level is 0.

import type { Checkpoint, InteractableDef, Landmark, ObjectiveDef, RegionDefinition, TerrainFeature, TerrainPath, Vec2 } from "../../types.ts";
import { WORLD } from "../../../lib/lore/names.ts";

/** A level rectangle: centre, half extents, floor height. */
export type Terrace = { id: string; at: Vec2; half: Vec2; y: number };
/** A stair or ramp between two levels: from (low) to (high), width. */
export type Flight = { id: string; from: Vec2; to: Vec2; width: number; y: Vec2; kind: "stair" | "ramp" };

export const QUAY_Y = 1.8;
export const AGORA_Y = 5;
export const TEMPLE_Y = 22;

export const LAYOUT = {
  terraces: [
    { id: "quay", at: [-10, -92], half: [56, 8], y: QUAY_Y },
    { id: "tavern-yard", at: [-52, -72], half: [14, 12], y: 2 },
    { id: "agora", at: [-6, -58], half: [24, 18], y: AGORA_Y },
    { id: "shipyard", at: [62, -81], half: [22, 15], y: 1.6 },
    { id: "training", at: [53, -33], half: [19, 13], y: 9 },
    { id: "west-low", at: [-57, -47], half: [17, 10], y: 7 },
    { id: "west-mid", at: [-60, -20], half: [18, 8], y: 10.5 },
    { id: "west-high", at: [-50, 4], half: [17, 8], y: 14 },
    { id: "north-row", at: [-6, -22], half: [18, 8], y: 9.5 },
    { id: "east-row", at: [24, -10], half: [8, 6], y: 12 },
    { id: "temple", at: [5, 33], half: [19, 13], y: TEMPLE_Y },
  ] as Terrace[],
  flights: [
    // The grand stair from the quay to the agora, and the cart road beside the tavern.
    { id: "grand-stair", from: [-6, -84], to: [-6, -76], width: 14, y: [QUAY_Y, AGORA_Y], kind: "stair" },
    { id: "cart-road", from: [-34, -82], to: [-34, -64], width: 5, y: [QUAY_Y, AGORA_Y], kind: "ramp" },
    { id: "east-steps", from: [24, -82], to: [20, -66], width: 4, y: [QUAY_Y, AGORA_Y], kind: "ramp" },
    // Agora to the houses and the training ground.
    { id: "west-lane", from: [-30, -52], to: [-40, -47], width: 4, y: [AGORA_Y, 7], kind: "ramp" },
    { id: "west-climb", from: [-62, -37], to: [-62, -28], width: 4, y: [7, 10.5], kind: "stair" },
    { id: "west-top", from: [-48, -12], to: [-48, -4], width: 4, y: [10.5, 14], kind: "stair" },
    { id: "processional", from: [-6, -40], to: [-6, -30], width: 6, y: [AGORA_Y, 9.5], kind: "stair" },
    { id: "east-lane", from: [18, -48], to: [34, -38], width: 4.5, y: [AGORA_Y, 9], kind: "ramp" },
    { id: "yard-climb", from: [50, -66], to: [50, -46], width: 4, y: [1.6, 9], kind: "stair" },
    { id: "east-row-steps", from: [37, -21], to: [30, -16], width: 4, y: [9, 12], kind: "stair" },
    // The temple stair: the town's spine, climbing to the goddess.
    { id: "temple-stair", from: [5, -14], to: [5, 20], width: 8, y: [9.5, TEMPLE_Y], kind: "stair" },
  ] as Flight[],
  /** Piers: wooden decks on posts (x0, x1, z0 inland, z1 seaward), at quay height. */
  piers: [
    { id: "west-pier", x: [-43, -39], z: [-100, -118] },
    { id: "long-pier", x: [23, 27], z: [-100, -130] },
  ],
  /** The stone mole in the middle of the harbour. */
  mole: { x: [-12, -4], z: [-100, -124] },
  /** The player's ship, moored east of the Long Pier, bow to the sea. */
  ship: { at: [30.6, -116] as Vec2, yaw: Math.PI, length: 21, beam: 5.2, deck: 1.55, gangwayZ: -111 },
  tavern: { at: [-52, -71] as Vec2, half: [8, 6] as Vec2, door: [-52, -77] as Vec2 },
  slipway: { x: [64, 72], z: [-70, -112] },
};

const flats: TerrainFeature[] = LAYOUT.terraces.map(t => ({ kind: "flat", at: t.at, half: t.half, height: t.y, falloff: t.id === "quay" || t.id === "shipyard" ? 1.2 : 2.5 }));
const ramps: TerrainFeature[] = LAYOUT.flights.map(f => ({ kind: "ramp", from: f.from, to: f.to, width: f.width + 1, heights: f.y, falloff: 1.5 }));

const features: TerrainFeature[] = [
  // The hill the temple stands on, and the shoulders the houses climb.
  { kind: "bump", at: [5, 40], radius: 46, height: 15, falloff: 30 },
  { kind: "bump", at: [-60, 10], radius: 40, height: 9, falloff: 24 },
  { kind: "bump", at: [55, 0], radius: 34, height: 7, falloff: 22 },
  { kind: "ridge", from: [-110, 40], to: [110, 60], width: 30, height: 18, falloff: 40 },
  // The harbour basin: deep water off the quays.
  { kind: "cut", from: [-58, -108], to: [52, -108], width: 14, height: -3.4, falloff: 8 },
  { kind: "cut", from: [60, -100], to: [84, -96], width: 10, height: -2.6, falloff: 6 },
  ...flats,
  ...ramps,
  // The slipway runs down into the water.
  { kind: "ramp", from: [68, -70], to: [68, -112], width: 9, heights: [1.6, -2.2], falloff: 1.5 },
  // Rough limestone where the hill breaks through.
  { kind: "rocky", at: [5, 52], radius: 30, strength: 0.8 },
  { kind: "rocky", at: [-95, -30], radius: 25, strength: 0.7 },
  { kind: "rocky", at: [95, -40], radius: 25, strength: 0.7 },
];

/** Streets: paved (cobbles) and smoothed between the terraces. */
const paths: TerrainPath[] = [
  { id: "harbour-street", points: [[-62, -88], [-30, -88], [10, -88], [44, -86]], width: 7, paved: true },
  { id: "cart-road", points: [[-34, -86], [-34, -62], [-28, -56]], width: 5, paved: true },
  { id: "west-lane", points: [[-30, -52], [-42, -46], [-58, -44], [-62, -38]], width: 4, paved: true },
  { id: "west-street", points: [[-62, -30], [-60, -20], [-48, -16], [-48, -6]], width: 4, paved: true },
  { id: "east-lane", points: [[16, -50], [34, -38], [48, -32]], width: 4.5, paved: true },
  { id: "yard-climb", points: [[50, -68], [50, -46]], width: 4, paved: true },
  { id: "north-row", points: [[-6, -30], [-6, -22], [5, -16]], width: 5, paved: true },
  { id: "hill-path", points: [[24, 10], [40, 22], [60, 30]], width: 2.6 },
  { id: "goat-path", points: [[-30, 14], [-60, 20], [-85, 24]], width: 2.4 },
];

export const ITHACA_TERRAIN = {
  seed: 9721,
  size: 380,
  island: { centre: [0, 40] as Vec2, radius: 140, shoreNoise: 5, height: 6, seabed: -14, shelf: 10 },
  noise: { amplitude: 1.4, scale: 70, octaves: 4 },
  features,
  paths,
  beach: { top: 1.0, blend: 1.4 },
  // The fishermen's beach west of the tavern.
  coves: [{ at: [-80, -74] as Vec2, radius: 16 }],
};

const landmarks: Landmark[] = [
  { id: "harbor", name: "The Grand Harbor", epithet: "Every road on Saltspire ends at the water.", at: [-10, -98], radius: 30, ambience: "harbor", icon: "harbor" },
  { id: "agora", name: "The Central Agora", epithet: "Bread, oil, gossip and coin.", at: [-6, -58], radius: 24, ambience: "market", icon: "agora" },
  { id: "shipyard", name: "Nestor's Shipyard", epithet: "Cedar, pitch and patience.", at: [62, -82], radius: 22, ambience: "shipyard", icon: "shipyard" },
  { id: "residential", name: "The Terraced Houses", epithet: "Whitewashed walls, blue shutters, washing in the wind.", at: [-56, -22], radius: 30, ambience: "residential", icon: "house" },
  { id: "temple", name: "The Veilkeeper Shrine", epithet: "Grey-eyed and watchful over the bay.", at: [5, 33], radius: 24, ambience: "temple", icon: "temple" },
  { id: "training", name: "The Training Grounds", epithet: "Sweat, sand and Leon's voice.", at: [53, -33], radius: 20, ambience: "training", icon: "training" },
  { id: "tavern", name: "The Wandering Sailor", epithet: "Warm wine and taller stories.", at: [-52, -71], radius: 11, ambience: "tavern", icon: "tavern" },
  { id: "ship", name: "Your Ship", epithet: "She waits at the Long Pier.", at: [30, -116], radius: 13, ambience: "harbor", icon: "ship" },
];

const read = (id: string, label: string, landmark: string, at: [number, number, number], title: string, text: string, kind: InteractableDef["kind"] = "read", radius = 2.4): InteractableDef => ({
  id, kind, label, at, radius, facing: 80, landmark, repeatable: true, title, text,
});

const interactables: InteractableDef[] = [
  // The way back (Doros also offers it).
  { id: "ithaca.passage", kind: "travel", destination: "forgotten-shore", label: "Sail to the Forgotten Shore", at: [-8, 2.4, -121.5], radius: 2.6, landmark: "harbor", repeatable: true, title: "The passage boat", text: "A fishing boat that makes the crossing whenever the wind allows." },
  // Environmental storytelling: short, found in the world, never floating text.
  read("story.damaged-boat", "Examine the damaged boat", "harbor", [-74, 1.2, -80], "A boat that came home", "Her strakes are stove in along one side and her nets are still tangled with weed from somewhere far out. Someone has chalked a date on the transom and a single word: Waiting.", "examine"),
  read("story.memorial", "Read the memorial", "harbor", [-17, 3.0, -86.4], "To those the sea kept", `Forty-one names cut in a stone slab, some of them recent, the letters still sharp. Below them: \"They sailed out the night of ${WORLD.catastrophe}. The harbour keeps a lamp for each of them.\"`),
  read("story.cargo", "Examine the crates", "harbor", [14, 2.6, -90], "Cargo for Vitrine", "Sealed amphorae of oil, each stamped with a closed eye and addressed in red paint: For the glasshouses of Vitrine. Paid in advance. Handle gently."),
  read("story.cyclops", "Examine the charm on the post", "harbor", [-41, 2.6, -112], "A fisherman's warning", "A handprint pressed in tar on a scrap of hide, nailed to the mooring post and crossed out with three knife cuts. Scratched beneath: \"On Grael something in the dark counts its mossgoats. Do not land.\""),
  read("story.mural", "Look at the mural", "agora", [-26, 7.2, -48.6], "The voyage of the Saltspire fleet", "Painted along the stoa wall: twelve black ships leaving the harbour, the sky splitting over the sea, a wall of pale storm, an island of violet flowers, a giant asleep in chains. The last panel is unfinished: a ship coming home, its sail left blank."),
  read("story.statue", "Examine the broken statue", "agora", [15, 6.6, -73], "A king without a face", "A marble figure in a sea-captain's cloak, its head broken off at the neck. Fresh flowers lie at its feet anyway. The inscription reads only: \"Lord of Saltspire. He will return.\"", "examine"),
  read("story.lotus", "Read the words on the wall", "tavern", [-45.3, 4.0, -68.2], "Scratched by the hearth", "\"Slept in the flowers on Somnar. Forgot my wife's name for a month. Worth it.\" Under it, in another hand: \"It was not.\""),
  // The Veilkeeper Shrine: three things to learn.
  read("temple.owl", "Read the statue's inscription", "temple", [5, TEMPLE_Y + 1.3, 37.6], "The Closed Eye", "The Veilkeepers carved their sign above the statue: a horizon line over a closed eye. The fishermen say it means \"what sleeps beyond the edge, let it sleep.\" Saltspire captains leave olive sprigs here before a voyage."),
  read("temple.frieze", "Study the frieze", "temple", [-8, TEMPLE_Y + 2.2, 23.4], `The Night of ${WORLD.catastrophe}`, "Carved along the porch: one land, then a crack of light running through it, then eight islands drifting apart inside a ring of storm. Robed figures stand at the ring's edge with their hands raised. Whether they hold the storm back or call it in, the carving does not say."),
  read("temple.shrine", "Look at the votive shrine", "temple", [18, TEMPLE_Y + 0.9, 30], "The Wanderer's Niche", "Small offerings crowd the niche: a clay ship, a brass compass, a lock of hair. A tablet reads: \"You who keep the edge of the world, guide the wanderers home.\""),
  // The ship (moored, steady, boardable).
  { id: "ship.cargo", kind: "inspect", label: "Inspect the cargo", at: [30.6, 2.3, -113.6], radius: 2.4, facing: 80, landmark: "ship", repeatable: true, title: "The hold", text: "" },
  { id: "ship.helm", kind: "inspect", label: "Take the captain's place", at: [30.6, 2.9, -108.4], radius: 2.4, facing: 85, landmark: "ship", repeatable: true, title: "The captain's place", text: "" },
];

const objective: ObjectiveDef = {
  id: "welcome-to-ithaca",
  title: "Welcome to Saltspire",
  steps: [
    { id: "arrive", label: "Arrive at the Grand Harbor", when: { discovered: "harbor" } },
    { id: "doros", label: "Speak with Doros the fisherman", when: { flag: "met:doros" } },
    { id: "agora", label: "Find the Central Agora", when: { discovered: "agora" } },
    { id: "thalia", label: "Meet Thalia the merchant", when: { flag: "met:thalia" } },
    { id: "allowance", label: "Accept the welcome allowance", when: { flag: "welcome:granted" } },
    { id: "buy", label: "Buy a supply at the market", when: { flag: "bought:any" } },
    { id: "nestor", label: "Meet Nestor at the shipyard", when: { flag: "met:nestor" } },
    { id: "ship", label: "Inspect your ship", when: { flag: "ship:inspected" } },
    { id: "temple", label: "Climb to the Veilkeeper Shrine", when: { discovered: "temple" } },
  ],
};

const spawn: Checkpoint = { id: "mole", at: [-8, QUAY_Y, -112], yaw: 0, landmark: "harbor" };
const checkpoints: Checkpoint[] = [
  { id: "quay", at: [-8, QUAY_Y, -92], yaw: 0, landmark: "harbor" },
  { id: "agora", at: [-6, AGORA_Y, -66], yaw: 0, landmark: "agora" },
  { id: "tavern", at: [-52, 2, -80], yaw: 0, landmark: "tavern" },
  { id: "shipyard", at: [52, 1.6, -78], yaw: Math.PI / 2, landmark: "shipyard" },
  { id: "training", at: [44, 9, -36], yaw: Math.PI / 2, landmark: "training" },
  { id: "temple", at: [5, TEMPLE_Y, 22], yaw: 0, landmark: "temple" },
  { id: "pier", at: [25, QUAY_Y, -104], yaw: Math.PI, landmark: "ship" },
];

export const ITHACA: RegionDefinition = {
  id: "ithaca",
  name: "Saltspire, the Last Harbor",
  terrain: ITHACA_TERRAIN,
  landmarks,
  interactables,
  objective,
  spawn,
  checkpoints,
  wadeDepth: 0.85,
  killHeight: -25,
  terrainLayers: {
    // Beach sand, dry hillside grass, cobbled streets, limestone.
    slugs: ["sand", "meadow", "cobble", "limestone"],
    tile: [5, 4, 3.2, 7],
    grade: [[1.5, 1.35, 1.06, 0.7], [1.08, 1.02, 0.7, 1.05], [1.05, 1.0, 0.92, 0.85], [1.12, 1.06, 0.95, 0.45]],
  },
  opening: { title: "Saltspire, the Last Harbor", line: "Smoke from the hearths. Gulls over the quays. A town that never stopped waiting.", pose: "stand", film: "harbor" },
};
