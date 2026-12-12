import { DoubleSide, MeshBasicNodeMaterial, type Node } from "three/webgpu";
import { cameraPosition, float, Fn, frontFacing, If, mix, normalWorld, positionWorld, reflect, smoothstep, vec3 } from "three/tsl";
import { themeColor } from "@/shared/lib/three/theme-color";
import { sharedUniform } from "../art/shared-uniform";
import { glassSeenShut, type Outdoors } from "../art/dealers/material";
import type { Sun } from "../art/sun";
import type { RoomLighting } from "./room-light";

/*
 * Window glass over the live view. From inside it is what's behind it with a touch of glass: a little of the glass's
 * own colour, and the room mirrored in it, most at a glancing angle, which is what makes a lit room's windows mirrors
 * by night. A home's is seen from outside too: there it mirrors the world, and with distance closes to the glass the
 * home's far version has, so a room behind it can be left out with nothing seen to go.
 */

/** A pane's glass from inside: how much of its own tint it has, and how much it mirrors head on and at a glancing angle. */
const GLASS_TINT = 0.1;
const GLASS_MIRROR = 0.04;
const GLASS_MIRROR_GLANCING = 0.7;
/** From outside: how much of the world it mirrors head on and at a glancing angle. */
const OUT_MIRROR = 0.22;
const OUT_MIRROR_GLANCING = 0.85;

/** From this far to this far glass seen from outside closes: past it nothing behind it shows. */
export const GLASS_CLOSES_M = [70, 120] as const;

interface FromOutside extends Outdoors {
  sun: Sun;
  hazed: (colour: Node<"vec3">) => Node<"vec3">;
}

/** A room's glass, and a home's with `outside`: its geometry's front faces out of the building. */
export function glassMaterial(lighting: RoomLighting, outside?: FromOutside) {
  const closed = sharedUniform(0);
  const goneNow = () => smoothstep(float(GLASS_CLOSES_M[0]), float(GLASS_CLOSES_M[1]), cameraPosition.sub(positionWorld).length()).max(closed);
  const material = new MeshBasicNodeMaterial();
  material.name = outside ? "home-glass" : "dealer-window";
  const toEye = cameraPosition.sub(positionWorld).normalize();
  const glancing = float(1).sub(normalWorld.normalize().dot(toEye).abs()).pow(5);
  const mirroring = mix(float(GLASS_MIRROR), float(GLASS_MIRROR_GLANCING), glancing);
  const mirrored = reflect(toEye.negate(), normalWorld.normalize());
  const roomSeen = mix(lighting.mirrors[0], lighting.mirrors[1], smoothstep(float(0.05), float(0.5), mirrored.y)).mul(lighting.ambient.add(0.3));
  const tint = themeColor("--color-aland-drive-dealer-glass");
  const cover = mirroring.add(GLASS_TINT);
  const fromInside = vec3(tint.r, tint.g, tint.b).mul(GLASS_TINT).add(roomSeen.mul(mirroring)).div(cover);

  if (outside) {
    material.colorNode = Fn(() => {
      const normal = normalWorld.normalize().toVar();
      const colour = fromInside.toVar();
      const shut = goneNow().toVar();
      If(frontFacing, () => {
        colour.assign(glassSeenShut(outside, outside.hazed, normal, shut));
      });
      return colour;
    })();
    const gone = goneNow();
    material.opacityNode = frontFacing.select(mix(mix(float(OUT_MIRROR), float(OUT_MIRROR_GLANCING), glancing), float(1), gone), cover);
  } else {
    material.colorNode = fromInside;
    material.opacityNode = cover;
  }
  material.transparent = true;
  material.depthWrite = false;
  // Flat panes, none over another of the same: both sides in the one draw.
  if (outside) material.forceSinglePass = true;
  material.side = DoubleSide;
  return {
    material,
    /** Closed at any distance: what's behind it isn't drawn. */
    setClosed(shut: boolean) {
      closed.value = shut ? 1 : 0;
    },
  };
}
