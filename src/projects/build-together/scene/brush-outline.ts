import * as THREE from "three/webgpu";
import { themeColor } from "@/shared/lib/three/theme-color";
import { STUD } from "../grid";
import { BRUSH_SIZES, type BrushSize, type Square } from "../paint";

/**
 * The brush's square on the ground: the outline of exactly the cells a stroke would paint, along the lanes between
 * their studs. Each side alternates dark and light a stud at a time, as a paint program's selection does, so it reads
 * on any colour of ground and counts its size in studs. It is a pointer, not part of the world: drawn over everything,
 * unlit, untouched by the haze, casting nothing.
 */
export class BrushOutline {
  readonly object: THREE.LineSegments;
  private readonly material: THREE.LineBasicMaterial;
  private readonly shapes = new Map<BrushSize, THREE.BufferGeometry>();

  constructor() {
    const dark = themeColor("--color-surface-primary");
    const light = themeColor("--color-text-primary");
    for (const size of BRUSH_SIZES) this.shapes.set(size, outline(size, dark, light));
    this.material = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
    this.object = new THREE.LineSegments(this.shape(1), this.material);
    this.object.renderOrder = 1;
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  private shape(size: BrushSize): THREE.BufferGeometry {
    const geometry = this.shapes.get(size);
    if (geometry === undefined) throw new Error(`build together: no brush outline of size ${size}`);
    return geometry;
  }

  show(square: Square): void {
    this.object.geometry = this.shape(square.size);
    this.object.position.set(square.x * STUD, 0, square.z * STUD);
    this.object.visible = true;
  }

  hide(): void {
    this.object.visible = false;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const geometry of this.shapes.values()) geometry.dispose();
    this.material.dispose();
  }
}

/** A square `size` studs a side from the origin, as segments a stud long, alternating `dark` and `light` round it. */
function outline(size: number, dark: THREE.Color, light: THREE.Color): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  // Round the square from its corner: along +x, then +z, then back along x, then back along z.
  const corners = [
    [0, 0],
    [size, 0],
    [size, size],
    [0, size],
  ];
  let stud = 0;
  for (let side = 0; side < 4; side++) {
    const [x0, z0] = corners[side];
    const [x1, z1] = corners[(side + 1) % 4];
    for (let i = 0; i < size; i++, stud++) {
      const color = stud % 2 === 0 ? dark : light;
      const a = i / size;
      const b = (i + 1) / size;
      positions.push((x0 + (x1 - x0) * a) * STUD, 0, (z0 + (z1 - z0) * a) * STUD, (x0 + (x1 - x0) * b) * STUD, 0, (z0 + (z1 - z0) * b) * STUD);
      colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}
