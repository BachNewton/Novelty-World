import * as THREE from "three/webgpu";
import { CHUNK_STUDS, type ChunkKey } from "../world/chunks";
import { STUD } from "../building/grid";
import { DROP_MARGIN } from "../world/view";

/**
 * The debug overlay of the chunks held, on the ground: each chunk the client holds outlined, in blue once loaded,
 * and filled faintly in orange while its load is on the way; the square round the load focus out to the view distance,
 * where every chunk is wanted, in white; the wider square past which a held chunk is let go, in grey; and the focus
 * itself as a cross. A chunk inside the white square with no outline is one not yet asked for. Drawn over everything,
 * unlit and casting nothing, as the other debug overlays are; made when shown and freed when hidden.
 */

const LOADED_COLOR = new THREE.Color("#00ced1");
const LOADING_COLOR = new THREE.Color("#ff8c00");
const WANTED_COLOR = new THREE.Color("#f5f5f5");
const KEPT_COLOR = new THREE.Color("#737373");
/** How far each chunk's outline stands in from its edges, in studs, so neighbours' outlines stay apart. */
const INSET = 0.5;
/** How opaque a loading chunk's fill is. */
const FILL = 0.12;
/** Half the focus's cross, in studs. */
const CROSS = 2;
/** Just over the ground's plane. */
const LIFT = 0.02;

/** What the overlay shows: the chunks held and those still loading, and where the world is held round and how far, in studs. */
export interface ChunksHeld {
  held: readonly ChunkKey[];
  loading: ReadonlySet<ChunkKey>;
  focus: { x: number; z: number } | null;
  viewDistance: number;
}

type Drawn = {
  lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
};

export class ChunkOutlines {
  readonly object = new THREE.Group();
  private drawn: Drawn | null = null;
  /** What the lines were last built from, so they are built again only when it changes. */
  private builtFrom = "";

  get shown(): boolean {
    return this.drawn !== null;
  }

  show(show: boolean): void {
    if (!show) {
      if (this.drawn === null) return;
      for (const part of [this.drawn.lines, this.drawn.fill]) {
        part.removeFromParent();
        part.geometry.dispose();
        part.material.dispose();
      }
      this.drawn = null;
      this.builtFrom = "";
      return;
    }
    if (this.drawn !== null) return;
    const over = { depthTest: false, depthWrite: false, transparent: true, vertexColors: true } as const;
    const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial(over));
    const fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ ...over, opacity: FILL, side: THREE.DoubleSide }));
    for (const part of [lines, fill]) {
      part.renderOrder = Number.MAX_SAFE_INTEGER;
      this.object.add(part);
    }
    this.drawn = { lines, fill };
  }

  /** Builds the lines afresh when what they show has changed. */
  update(chunks: ChunksHeld): void {
    if (this.drawn === null) return;
    const { held, loading, focus, viewDistance } = chunks;
    const from = `${focus === null ? "" : `${focus.x},${focus.z}`}|${viewDistance}|${held.map((key) => (loading.has(key) ? `${key}?` : key)).join(";")}`;
    if (from === this.builtFrom) return;
    this.builtFrom = from;

    const line: number[] = [];
    const lineColor: number[] = [];
    const fill: number[] = [];
    const fillColor: number[] = [];
    const segment = (x0: number, z0: number, x1: number, z1: number, color: THREE.Color) => {
      line.push(x0 * STUD, LIFT, z0 * STUD, x1 * STUD, LIFT, z1 * STUD);
      lineColor.push(color.r, color.g, color.b, color.r, color.g, color.b);
    };
    const square = (x0: number, z0: number, x1: number, z1: number, color: THREE.Color) => {
      segment(x0, z0, x1, z0, color);
      segment(x1, z0, x1, z1, color);
      segment(x1, z1, x0, z1, color);
      segment(x0, z1, x0, z0, color);
    };

    for (const key of held) {
      const [cx, cz] = key.split(",").map(Number);
      const x0 = cx * CHUNK_STUDS + INSET;
      const z0 = cz * CHUNK_STUDS + INSET;
      const x1 = (cx + 1) * CHUNK_STUDS - INSET;
      const z1 = (cz + 1) * CHUNK_STUDS - INSET;
      if (!loading.has(key)) {
        square(x0, z0, x1, z1, LOADED_COLOR);
        continue;
      }
      const color = LOADING_COLOR;
      square(x0, z0, x1, z1, color);
      for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z0], [x1, z1], [x0, z1]]) {
        fill.push(x * STUD, LIFT, z * STUD);
        fillColor.push(color.r, color.g, color.b);
      }
    }
    if (focus !== null) {
      const { x, z } = focus;
      square(x - viewDistance, z - viewDistance, x + viewDistance, z + viewDistance, WANTED_COLOR);
      const kept = viewDistance + DROP_MARGIN;
      square(x - kept, z - kept, x + kept, z + kept, KEPT_COLOR);
      segment(x - CROSS, z, x + CROSS, z, WANTED_COLOR);
      segment(x, z - CROSS, x, z + CROSS, WANTED_COLOR);
    }

    this.rebuild(this.drawn.lines, line, lineColor);
    this.rebuild(this.drawn.fill, fill, fillColor);
  }

  private rebuild(part: THREE.Mesh | THREE.LineSegments, positions: number[], colors: number[]): void {
    part.geometry.dispose();
    part.geometry = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
      .setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }

  dispose(): void {
    this.show(false);
    this.object.removeFromParent();
  }
}
