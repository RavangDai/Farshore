// The data an open-world region is made of. A region is registered once
// (src/world/regions/index.ts) and the world engine builds it: the engine
// never names an island, so a future region is new data plus its own
// landmark builders, not a rewrite of the engine.
//
// Coordinates are metres in Babylon's left-handed frame: +x east, +y up,
// +z north. Sea level is y = 0.

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/** One of the terrain layers the splat shader blends. */
export type SurfaceLayer = "sand" | "meadow" | "trail" | "rock";
/** What a footstep sounds like: terrain layers plus built surfaces. */
export type FootSurface = "sand" | "grass" | "stone" | "wood" | "water";

/** A change to the base island shape. Every feature fades out over `falloff` metres. */
export type TerrainFeature =
  /** A rounded hill or depression: adds `height` at the centre. */
  | { kind: "bump"; at: Vec2; radius: number; height: number; falloff?: number }
  /** Levels the ground to `height` inside `radius`, blending out over `falloff`. */
  | { kind: "plateau"; at: Vec2; radius: number; height: number; falloff: number; stretch?: Vec2; angle?: number }
  /** A long rounded ridge between two points (a headland, a cliff line). */
  | { kind: "ridge"; from: Vec2; to: Vec2; width: number; height: number; falloff: number }
  /** Cuts the ground down to `height` along a segment (a ravine, a cove, a cave floor). */
  | { kind: "cut"; from: Vec2; to: Vec2; width: number; height: number; falloff: number }
  /** Forces rock and roughness: a cliff band, a scree slope. */
  | { kind: "rocky"; at: Vec2; radius: number; strength: number }
  /** A level rectangle (a terrace, a quay, a square) with crisp edges blending out over `falloff` metres. */
  | { kind: "flat"; at: Vec2; half: Vec2; height: number; falloff: number; angle?: number }
  /** A straight graded way between two levels (a cart road, the ground under a stair). */
  | { kind: "ramp"; from: Vec2; to: Vec2; width: number; heights: Vec2; falloff: number };

/** A walkable path: the ground is smoothed along it and painted with the trail layer. */
export type TerrainPath = {
  id: string;
  points: readonly Vec2[];
  width: number;
  /** Paved stone instead of a dirt trail. */
  paved?: boolean;
};

export type TerrainSpec = {
  seed: number;
  /** Side of the square terrain grid (metres), centred on the origin. */
  size: number;
  /**
   * Island outline: a circle of `radius` whose edge wanders by up to `shoreNoise` metres.
   * Inland the ground climbs from the beach to `height`; offshore a shallow shelf
   * `shelf` metres wide drops to `seabed`.
   */
  island: { centre: Vec2; radius: number; shoreNoise: number; height: number; seabed: number; shelf: number };
  noise: { amplitude: number; scale: number; octaves: number };
  features: readonly TerrainFeature[];
  paths: readonly TerrainPath[];
  /** Height below which the ground is beach sand, and how far above it blends out. */
  beach: { top: number; blend: number };
  /** Sandy coves; elsewhere the low shore is shingle and rock. */
  coves: readonly { at: Vec2; radius: number }[];
};

export type LandmarkId = string;

export type Landmark = {
  id: LandmarkId;
  name: string;
  /** Short line shown under the name when it is discovered. */
  epithet: string;
  /** Where it is, and how close counts as "here" (discovery, the location title). */
  at: Vec2;
  radius: number;
  /** Ambience and lighting blend weight for this place. */
  ambience: Ambience;
  /** Map icon. */
  icon: "wreck" | "olive" | "temple" | "tower" | "cave" | "harbor" | "agora" | "shipyard" | "house" | "tavern" | "training" | "ship";
};

/** The sound of a place (the audio manager has a bed for each). */
export type Ambience = "beach" | "grove" | "temple" | "highland" | "cave" | "harbor" | "market" | "shipyard" | "tavern" | "training" | "residential";

/** `travel` sails to another region (only once it is open); the rest read, take or light things. */
export type InteractionKind = "examine" | "collect" | "read" | "light" | "survey" | "inspect" | "travel";

export type InteractableDef = {
  id: string;
  kind: InteractionKind;
  /** "Inspect the wreck": the prompt's verb phrase. */
  label: string;
  /**
   * Where the prompt anchors and distances are measured from (world, metres). Left out
   * in region data when the landmark builder places the object (it knows the floor height).
   */
  at?: Vec3;
  /** How close the player's chest must be (metres). */
  radius: number;
  /** Optional: the player must face it within this many degrees. */
  facing?: number;
  landmark: LandmarkId;
  /** Ids of interactions that must be done first; `blocked` is shown otherwise. */
  requires?: readonly string[];
  blocked?: string;
  /** Can it be done again (an inscription can be re-read; a relic is gone once taken)? */
  repeatable: boolean;
  /** Only once the region's objective is complete (the passage off the Forgotten Shore). */
  afterObjective?: boolean;
  /** For `travel`: the region it sails to. */
  destination?: string;
  /** What the player reads afterwards. */
  title: string;
  text: string;
};

export type ObjectiveStepId = string;
export type ObjectiveStep = {
  id: ObjectiveStepId;
  label: string;
  /** What completes it. */
  when: { discovered: LandmarkId } | { interacted: string } | { start: true } | { explored: number } | { flag: string };
};
export type ObjectiveDef = { id: string; title: string; steps: readonly ObjectiveStep[] };

export type Checkpoint = { id: string; at: Vec3; yaw: number; landmark: LandmarkId };

export type RegionDefinition = {
  id: string;
  name: string;
  terrain: TerrainSpec;
  landmarks: readonly Landmark[];
  interactables: readonly InteractableDef[];
  objective: ObjectiveDef;
  spawn: Checkpoint;
  checkpoints: readonly Checkpoint[];
  /** Water deeper than this (metres) pushes the player back to shore. */
  wadeDepth: number;
  /** Below this world height the player is recovered to the last checkpoint. */
  killHeight: number;
  /** The terrain's four splat layers (texture slugs, metres per repeat, colour grade); the shore's when left out. */
  terrainLayers?: TerrainLayers;
  /** The arrival: the title card, its line, and how the hero starts (lying on the beach, or standing). */
  opening?: { title: string; line: string; pose: "getUp" | "stand"; film: "shore" | "harbor" };
};

export type TerrainLayers = {
  /** Sand, meadow, trail (paths and streets), rock: world manifest `texture.<slug>.albedo|normal`. */
  slugs: readonly [string, string, string, string];
  tile: readonly [number, number, number, number];
  /** Per layer: rgb multipliers and the roughness scale. */
  grade: readonly (readonly [number, number, number, number])[];
};
