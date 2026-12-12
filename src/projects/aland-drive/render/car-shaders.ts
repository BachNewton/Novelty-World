import { Group, Mesh, type Material, type Node } from "three/webgpu";
import { cockpitGeometry, cockpitMaterial } from "../art/cars/cockpit/material";
import { KIND } from "../art/cars/cockpit/builder";
import { carMaterial, geometryOf, glassMaterial, insideGlassMaterial } from "../art/cars/material";
import { paintsOf } from "../art/cars/paints";
import type { CarSpec } from "../art/cars/build";
import type { Sun } from "../art/sun";

/*
 * Every car's shaders, built before the drive: one car's worth for each light cars are seen in, whichever car they
 * draw (`art/cars/material.ts`). What's made of them is a speck that is compiled with the scene and then never drawn,
 * and held while the game runs: three lets a shader and its pipeline go with the last thing that uses them, and this
 * is that thing, so a car made, dropped and made again compiles nothing.
 */

/** A light cars are seen in, and what its cockpits' instruments light by: none where a car there has no seat. */
export interface CarSeenIn {
  sun: Sun;
  hazed: (colour: Node<"vec3">) => Node<"vec3">;
  seats: readonly Node<"float">[];
}

export function createCarShaders(spec: CarSpec, seenIn: readonly CarSeenIn[]) {
  const [positions, normals] = [new Float32Array(9), Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0])];
  // The attributes every car's parts and cockpit carry, which is what three keys them by.
  const part = geometryOf({ positions, normals, surfaces: new Uint8Array(3), triangles: 1 });
  const face = cockpitGeometry(
    { positions, normals, uvs: new Float32Array(6), paintOf: new Uint8Array(3), kinds: new Uint8Array(3).fill(KIND.plain), params: new Float32Array(3), paints: [{ token: null, mirror: 0, gloss: 0, metal: 0, glow: 0 }], triangles: 1 },
    new Float32Array(3),
  );
  const holding = new Group();
  const materials: Material[] = [];
  const hold = (geometry: typeof part, material: Material) => {
    const mesh = new Mesh(geometry, material);
    // Compiled wherever the camera faces at the start.
    mesh.frustumCulled = false;
    holding.add(mesh);
    materials.push(material);
  };
  for (const { sun, hazed, seats } of seenIn) {
    hold(part, carMaterial({ sun, hazed, hero: true, paint: paintsOf(spec)[0], groundY: 0 }).material);
    hold(part, glassMaterial({ sun, hazed }));
    if (seats.length > 0) hold(part, insideGlassMaterial({ sun, hazed }));
    for (const glowing of seats) hold(face, cockpitMaterial({ sun, hazed, glowing }).material);
  }
  return {
    /** In the scene while it compiles, and out of it after. */
    holding,
    dispose() {
      part.dispose();
      face.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
