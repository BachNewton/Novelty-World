import * as THREE from "three/webgpu";
import type { Family } from "../characters";
import type { Hand, Weapon } from "../weapons";

/**
 * Put a weapon's model in one of a character's hands: a child of that arm's joint
 * (a skinned arm's joint, or a rigid arm's own node), so it follows every clip,
 * its grip at the place the character's family closes a hand round.
 */
export function grip(character: THREE.Object3D, family: Family, model: THREE.Object3D, weapon: Weapon, hand: Hand): void {
  const arm = character.getObjectByName(`arm-${hand}`);
  if (arm === undefined) throw new Error(`adventure: ${character.name} has no arm-${hand}`);
  const [x, y, z] = weapon.grip;
  const [gx, gy, gz] = family.grip;
  model.position.set(hand === "left" ? -gx - x : gx - x, gy - y, gz - z);
  arm.add(model);
}
