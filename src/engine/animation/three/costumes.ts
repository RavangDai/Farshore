// Props carried by the rigged characters (three.js): a Warden's lotus staff.
// (Kael's coat, harness and sword are part of his model.) A prop is placed
// in world space against the settled idle pose, then parented to its bone so it
// follows every motion. `dispose()` releases what the prop created.

import * as THREE from "three";
import type { CharacterRig } from "./character-rig.ts";

export type Prop = { object: THREE.Object3D; dispose(): void };

const _a = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** A Warden's staff, crowned with a lotus; `tip` is where the world hangs its glow. */
export function lotusStaff(rig: CharacterRig): Prop & { tip: THREE.Object3D } {
  const u = rig.unit;
  const wood = new THREE.MeshStandardMaterial({ color: 0x3b2a22, roughness: 0.78 });
  const bloom = new THREE.MeshStandardMaterial({ color: 0x8e52c8, emissive: 0x7a33c9, emissiveIntensity: 0.9, roughness: 0.5 });
  const length = 1.75 * u;
  const shaft = new THREE.CylinderGeometry(0.018 * u, 0.024 * u, length, 7);
  const petals = new THREE.ConeGeometry(0.07 * u, 0.12 * u, 6, 1, true);
  const group = new THREE.Group();
  group.name = "staff";
  const stick = new THREE.Mesh(shaft, wood);
  stick.castShadow = true;
  const crown = new THREE.Mesh(petals, bloom);
  crown.rotation.x = Math.PI;
  crown.position.y = length / 2 + 0.05 * u;
  const tip = new THREE.Object3D();
  tip.position.y = length / 2 + 0.1 * u;
  group.add(stick, crown, tip);
  // Gripped a third of the way down, upright and a little forward of the body.
  const root = rig.root;
  root.updateMatrixWorld(true);
  rig.bones.handR.getWorldPosition(_a);
  root.getWorldQuaternion(_q);
  _c.set(0, 1, 0);
  group.position.copy(_a).addScaledVector(_c, length * 0.17);
  group.quaternion.copy(_q);
  group.rotateX(0.12);
  root.add(group);
  rig.attach("handR", group);
  return {
    object: group,
    tip,
    dispose() {
      group.removeFromParent();
      shaft.dispose();
      petals.dispose();
      wood.dispose();
      bloom.dispose();
    },
  };
}
