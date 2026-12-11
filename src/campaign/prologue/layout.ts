// Where the prologue happens on the Forgotten Shore (world metres, x east,
// z north; Babylon yaw 0 faces +z). The island's own landmarks stay where
// Phase 3 put them: the wreck on Shipwreck Beach (4.5, -77.5), the old fire
// (-9.5, -66.5), the beach path up to the olive grove (-34, -18), the paved
// road to the Temple of Athena (22, 34), the sea stack off the beach (36, -92).

export type XZ = readonly [number, number];

export const PROLOGUE = {
  /** Where the hero wakes, facing the wreck. */
  wake: { at: [-4.2, -70.6] as XZ, yaw: 2.2 },
  /** Checkpoints: the spot and the facing a restart puts the hero at. */
  checkpoints: {
    beach: { at: [-4.2, -70.6] as XZ, yaw: 2.2 },
    grove: { at: [-24.6, -36.2] as XZ, yaw: -0.5 },
    temple: { at: [14.5, 15.6] as XZ, yaw: 0.55 },
    "temple-after": { at: [18.4, 21.5] as XZ, yaw: 3.4 },
  } as Record<string, { at: XZ; yaw: number }>,
  /** Places the story notices the hero reaching (radius in metres). */
  zones: {
    wreckage: { at: [1.6, -74.8] as XZ, r: 5.2 },
    "past-the-mast": { at: [-19.6, -45.2] as XZ, r: 3.6 },
    "grove-edge": { at: [-27.6, -31.2] as XZ, r: 4.6 },
    "temple-steps": { at: [15.2, 17.2] as XZ, r: 4.6 },
    departure: { at: [-13.2, -80.6] as XZ, r: 7 },
  } as Record<string, { at: XZ; r: number }>,
  /** The fallen mast across the beach path: jump it (rocks and wreckage close its ends). */
  beam: { centre: [-15.6, -51.6] as XZ, along: [0.832, 0.555] as XZ, length: 9.5, radius: 0.3 },
  /** The damaged crate with Odysseus's sword and shield. */
  crate: { at: [-21.6, -42.4] as XZ, yaw: 0.9 },
  /** Footprints from the crate to the grove's edge. */
  footprints: [[-22.6, -40.4], [-23.4, -38.6], [-24.4, -36.8], [-25.2, -35.0], [-26.0, -33.2], [-26.9, -31.4], [-27.8, -29.6], [-28.6, -27.8]] as XZ[],
  /** Debris washed along the beach: oars, broken planks, a torn sail, amphora shards. */
  debris: [
    { kind: "oar", at: [-1.2, -79.6] as XZ, yaw: 0.6 },
    { kind: "oar", at: [9.8, -71.2] as XZ, yaw: 2.4 },
    { kind: "plank", at: [-7.6, -74.2] as XZ, yaw: 1.3 },
    { kind: "plank", at: [12.6, -76.4] as XZ, yaw: 0.2 },
    { kind: "plank", at: [-12.8, -60.4] as XZ, yaw: 2.0 },
    { kind: "cloth", at: [6.2, -68.8] as XZ, yaw: 0.9 },
    { kind: "cloth", at: [-18.4, -47.6] as XZ, yaw: 2.8 },
    { kind: "crate", at: [-2.4, -66.2] as XZ, yaw: 0.4 },
    { kind: "crate", at: [-10.6, -51.2] as XZ, yaw: 1.1 },
    { kind: "crate", at: [-20.6, -55.4] as XZ, yaw: 0.2 },
    { kind: "rope", at: [3.4, -72.0] as XZ, yaw: 0 },
  ],
  /** Lotus petals from the grove up the road to the temple (where they took Eurylochus). */
  petals: [[-31.6, -21.2], [-28.4, -16.4], [-24.2, -11.6], [-18.6, -7.4], [-12.8, -3.0], [-6.8, 1.6], [-1.0, 6.4], [4.6, 10.4], [9.8, 13.6], [13.6, 16.4]] as XZ[],
  /** The crew on the island (until they follow). */
  crew: {
    polites: { at: [-11.4, -64.6] as XZ, yaw: 2.6 },
    elpenor: { at: [-33.2, -21.6] as XZ, yaw: 2.9 },
    eurylochus: { at: [19.6, 24.4] as XZ, yaw: 3.3 },
  },
  /** The ambush in the grove: two Lotus scouts. */
  ambush: [
    { id: "scout-1", at: [-30.4, -17.6] as XZ, yaw: 3.0 },
    { id: "scout-2", at: [-36.6, -18.4] as XZ, yaw: 2.6 },
  ],
  /** The Warden of the Shore: the temple forecourt. */
  warden: { at: [22.2, 23.2] as XZ, yaw: 3.3 },
  /** Where the Warden's call brings a scout from. */
  wardenAdd: { at: [33.6, 14.2] as XZ, yaw: -2.0 },
  /** The ship's boat drawn up on the beach (the way to Lotus Island). */
  boat: { at: [-15.6, -86.4] as XZ, yaw: Math.PI - 0.25 },
  /** The storm: the ship's run toward the sea stack, then the wreck. */
  storm: { from: [74, -160] as XZ, to: [40.5, -100] as XZ, stack: [36, -92] as XZ },
  /** Navigation bounds for the prologue's people. */
  nav: { x0: -62, x1: 52, z0: -100, z1: 50 },
} as const;

export type ZoneId = keyof typeof PROLOGUE.zones;

/**
 * What the Prologue loads beyond the open world's own files (asset-manifest.json ids): the combat
 * clips, the three crewmen and the Warden's two looks. Only /odyssey downloads them; the test
 * (tests/character-assets.test.mjs) budgets them apart from the arcade's characters.
 */
export const PROLOGUE_ASSETS = ["animations.farshore-combat", "character.polites", "character.elpenor", "character.eurylochus", "character.warden", "character.warden-captain"] as const;
