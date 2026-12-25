// Loading and sharing rigged characters and the motion library (three.js).
//
// Every GLB is fetched and parsed once per page and kept: a retry or the next
// trial reuses it. Instances are skeleton-aware clones that share geometry and
// textures with the cached original; only the few materials an instance tints
// are its own. The motion library's clips are shared by every character, which
// works because all of them use one skeleton (see scripts/build-character-assets.mjs).

import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import type { ClipInfo, ClipTable } from "../types.ts";
import { MOTION_URL, characterUrl } from "../assets.ts";

export { MOTION_URL, VESSALINE_URL, characterUrl, type CharacterId, type CharacterDetail } from "../assets.ts";

const cache = new Map<string, Promise<GLTF>>();
let loader: GLTFLoader | null = null;

function gltfLoader() {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    // Textures packed inside a GLB are decoded from blob: URLs. three's default
    // ImageBitmapLoader fetch()es them, which the site's CSP (connect-src 'self')
    // refuses; an <img> may load blob: URLs (img-src), so decode them that way.
    loader.register(parser => {
      const images = new THREE.TextureLoader(parser.options.manager);
      images.setCrossOrigin(parser.options.crossOrigin);
      (parser as unknown as { textureLoader: THREE.Loader }).textureLoader = images;
      return { name: "farshore_image_textures" };
    });
  }
  return loader;
}

/** Fetch and parse a GLB once; later calls share the same promise. A failure is forgotten so a retry can try again. */
export function loadGltf(url: string): Promise<GLTF> {
  let p = cache.get(url);
  if (!p) {
    p = gltfLoader().loadAsync(url);
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

export type MotionLibrary = {
  clips: Map<string, THREE.AnimationClip>;
  table: ClipTable;
  /** The clips' own mannequin: where its hips rest, and how high its thighs hang. */
  hips?: { rest: THREE.Vector3; height: number };
};

/** How high a skeleton's thighs hang over its root, in its own bind pose and units. */
export function hipHeight(model: THREE.Object3D) {
  const root = model.getObjectByName("root"), pelvis = model.getObjectByName("pelvis"), thigh = model.getObjectByName("thigh_l");
  if (!root || !pelvis || !thigh) return 1;
  return thigh.position.clone().applyQuaternion(pelvis.quaternion).add(pelvis.position).applyQuaternion(root.quaternion).y;
}

let library: Promise<MotionLibrary> | null = null;

/** Bones whose tracks make up the upper body (additive reactions touch only these). */
export const UPPER_BODY = /^(spine_0[123]|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|ring_|pinky_|thumb_)/;

/**
 * The shared clips plus the facts the motion engine needs about each one:
 * duration, metres per cycle (from the build) and where each foot plants
 * (measured here by playing the loop on a skeleton and finding when each
 * foot comes down).
 */
export function loadMotionLibrary(): Promise<MotionLibrary> {
  if (!library) {
    library = Promise.all([loadGltf(MOTION_URL), loadGltf(characterUrl("sailor", "lod1"))]).then(([motion, probe]) => {
      const clips = new Map<string, THREE.AnimationClip>();
      for (const clip of motion.animations) clips.set(clip.name, clip);
      const table: ClipTable = {};
      const sample = cloneSkinned(probe.scene);
      for (const clip of motion.animations) {
        const extras = (clip.userData ?? {}) as { loop?: boolean; metresPerCycle?: number };
        const info: ClipInfo = {
          duration: clip.duration,
          metresPerCycle: extras.metresPerCycle ?? 0,
          leftPlant: 0,
          rightPlant: 0,
          loop: !!extras.loop,
        };
        if (info.loop && info.metresPerCycle > 0) Object.assign(info, measurePlants(sample, clip));
        table[clip.name] = info;
      }
      const pelvis = motion.scene.getObjectByName("pelvis");
      return { clips, table, ...(pelvis ? { hips: { rest: pelvis.position.clone(), height: hipHeight(motion.scene) } } : {}) };
    });
    library.catch(() => {
      library = null;
    });
  }
  return library;
}

/**
 * Where in a locomotion loop each foot touches down: after its highest point
 * (mid-swing), the first moment it is back within a few centimetres of its
 * lowest.
 */
function measurePlants(model: THREE.Object3D, clip: THREE.AnimationClip) {
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.play();
  const feet = ["ball_l", "ball_r"].map(n => model.getObjectByName(n));
  if (!feet[0] || !feet[1]) return { leftPlant: 0, rightPlant: 0.5 };
  const N = 48;
  const heights = [new Float32Array(N), new Float32Array(N)];
  const p = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    mixer.setTime((i / N) * clip.duration);
    model.updateMatrixWorld(true);
    feet.forEach((f, k) => (heights[k][i] = f!.getWorldPosition(p).y));
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  const plant = (h: Float32Array) => {
    let hi = 0;
    let lo = 0;
    for (let i = 1; i < N; i++) {
      if (h[i] > h[hi]) hi = i;
      if (h[i] < h[lo]) lo = i;
    }
    const near = h[lo] + (h[hi] - h[lo]) * 0.12;
    for (let k = 1; k <= N; k++) {
      const i = (hi + k) % N;
      if (h[i] <= near) return i / N;
    }
    return lo / N;
  };
  return { leftPlant: plant(heights[0]), rightPlant: plant(heights[1]) };
}

const additiveCache = new WeakMap<THREE.AnimationClip, Map<number, THREE.AnimationClip>>();

/** An upper-body additive copy of a clip, relative to its pose at `ref` seconds. Cached per clip and reference. */
export function additiveClip(clip: THREE.AnimationClip, ref: number) {
  let byRef = additiveCache.get(clip);
  if (!byRef) additiveCache.set(clip, (byRef = new Map()));
  let out = byRef.get(ref);
  if (!out) {
    const upper = new THREE.AnimationClip(`${clip.name}+add`, clip.duration, clip.tracks.filter(t => UPPER_BODY.test(t.name.split(".")[0])).map(t => t.clone()));
    out = THREE.AnimationUtils.makeClipAdditive(upper, Math.round(ref * 30), undefined, 30);
    byRef.set(ref, out);
  }
  return out;
}

/** A posable copy of a cached character: shares geometry and textures with the original. */
export function instantiate(gltf: GLTF, options: { tintable?: boolean; castShadow?: boolean; receiveShadow?: boolean } = {}) {
  const model = cloneSkinned(gltf.scene);
  const owned: THREE.Material[] = [];
  model.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = !!options.castShadow;
    mesh.receiveShadow = !!options.receiveShadow;
    // Skinned meshes move outside their bind-pose bounds; the character is
    // small and always near the camera's focus, so skip culling.
    mesh.frustumCulled = false;
    if (options.tintable) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const copies = list.map(m => {
        const c = m.clone();
        owned.push(c);
        return c;
      });
      mesh.material = Array.isArray(mesh.material) ? copies : copies[0];
    }
  });
  return { model, owned };
}
