// Where the rigged characters and the motion library live. Kept free of
// `three` so the briefing preloader can warm these without loading the engine.

export type CharacterId = "odysseus" | "sailor" | "warden";
/** Vessaline, one of the crossing's own cast (scripts/cast), and the textures her costume shares with them. */
export const VESSALINE_URL = "/assets/characters/cast/vessaline.glb";
export type CharacterDetail = "full" | "lod1";

export const MOTION_URL = "/assets/animations/farshore-motion.glb";
export const characterUrl = (id: CharacterId, detail: CharacterDetail = "full") => `/assets/characters/${id}${detail === "lod1" ? "-lod1" : ""}.glb`;

/**
 * The skeleton bones the rig drives directly (lean, twist, head steadying,
 * foot plants), by the rig's own key. Every character must have them.
 */
export const RIG_BONES = {
  pelvis: "pelvis",
  spine1: "spine_01",
  spine2: "spine_02",
  spine3: "spine_03",
  neck: "neck_01",
  head: "Head",
  clavL: "clavicle_l",
  clavR: "clavicle_r",
  armL: "upperarm_l",
  armR: "upperarm_r",
  foreL: "lowerarm_l",
  foreR: "lowerarm_r",
  handL: "hand_l",
  handR: "hand_r",
  footL: "foot_l",
  footR: "foot_r",
  ballL: "ball_l",
  ballR: "ball_r",
} as const;
export type RigBone = keyof typeof RIG_BONES;

/** Idle clips chosen outside the profiles: the dazed crew, and each warden activity's stance (ACTIVITY_STYLE). */
export const EXTRA_IDLE_CLIPS = ["idle", "dazed", "sit", "lantern", "cast_idle"] as const;

/** Every 3D file a trial needs. */
export const MOTION_ASSETS: Partial<Record<string, string[]>> = {
  cyclops: [characterUrl("odysseus"), characterUrl("sailor", "lod1"), MOTION_URL],
  lotus: [characterUrl("odysseus", "lod1"), characterUrl("sailor", "lod1"), characterUrl("warden", "lod1"), MOTION_URL],
  circe: [characterUrl("odysseus", "lod1"), characterUrl("sailor", "lod1"), VESSALINE_URL, MOTION_URL],
};
