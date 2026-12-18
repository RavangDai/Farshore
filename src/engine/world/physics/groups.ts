// Collision groups (membership bits), apart from the physics engine so code
// that only describes shapes (a ship model, a voyage at sea) never loads Havok.

/** Collision groups (membership bits). */
export const GROUP = {
  terrain: 1,
  /** Architecture, cliffs and big rocks: block the player and the camera. */
  solid: 2,
  /** Trunks, crates, small rocks: block the player, not the camera. */
  prop: 4,
  player: 8,
} as const;
