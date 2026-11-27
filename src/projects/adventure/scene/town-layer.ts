import * as THREE from "three/webgpu";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { ColliderGroups } from "@/shared/lib/physics/collider-groups";
import type { Grid } from "@/shared/lib/physics/stand-ins";
import { chunkShapes, descsOf } from "../colliders";
import { walkedColumnsOf, type SolidOf } from "../support";
import type { TownTexture } from "../fantasy-town";
import { kitPieceUrl, type KitPiece } from "../kit";
import type { Placement } from "../town";
import { fitPiece, TownTextures } from "./kit-fit";
import { CHUNK, chunkOf, loadPieces, meshesOf, mergeChunk, single, solidOf, type Pieces } from "./merged";

/** Counts the layers made, so each keeps its chunks' colliders apart from another's in the same chunk. */
let layers = 0;

/** What a ray meets on a placement's own object: either face, so a mirrored piece, whose faces a mirror turns round, is met too. Never drawn. */
const PICKED = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

interface Chunk {
  placements: readonly Placement[];
  meshes: THREE.Mesh[];
  /** Round every placement in it, so a ray that misses it is tested against none of them. */
  box: THREE.Box3;
}

/**
 * The map's pieces, drawn merged by chunk as `merged.ts` draws what never
 * moves, and redrawn a chunk at a time when the map editor changes them: a
 * chunk whose placements are the same objects as before is kept, so an edit
 * rebuilds only the chunks it touched. A placement is never changed in place,
 * only replaced, so the same object means the same piece in the same place.
 */
export class TownLayer {
  readonly group = new THREE.Group();
  private readonly pieces: Pieces = new Map();
  private readonly materials = new Map<string, THREE.Material>();
  private readonly textures = new TownTextures();
  private readonly chunks = new Map<string, Chunk>();
  /** Where each placement shown stands, from when its chunk was merged. */
  private readonly bounds = new WeakMap<Placement, THREE.Box3>();
  private readonly solids = new WeakMap<Placement, THREE.Object3D>();
  /** The last map asked for, shown once every one asked before it is. */
  private queue: Promise<void> = Promise.resolve();
  /** The name each chunk's colliders go by, this layer's own. */
  private readonly named = `layer ${layers++}`;

  constructor(
    private readonly load: (url: string) => Promise<GLTF>,
    /** What the players' bodies meet, kept in step with what is shown, a chunk at a time; none for a layer nothing meets. */
    private readonly colliders: ColliderGroups | null = null,
    /** Which placements the bodies meet as their stand-ins: all of them, unless the layer's owner meets some another way. */
    private readonly met: (p: Placement) => boolean = () => true,
  ) {
    this.group.matrixAutoUpdate = false;
  }

  /**
   * Show these placements, once any piece not loaded yet has loaded. Maps are
   * shown in the order asked for, so a quick run of edits never ends on an
   * older one whose pieces happened to load later.
   */
  show(placements: readonly Placement[]): Promise<void> {
    const shown = this.queue.then(() => this.apply(placements));
    // A failure reaches whoever asked for this map; the next map is still shown after it.
    this.queue = shown.catch(() => undefined);
    return shown;
  }

  private async apply(placements: readonly Placement[]): Promise<void> {
    await Promise.all([loadPieces(this.pieces, placements, this.load), this.textures.load(placements.map((p) => p.texture))]);
    const wanted = new Map<string, Placement[]>();
    for (const p of placements) {
      const key = chunkOf(p);
      const chunk = wanted.get(key);
      if (chunk === undefined) wanted.set(key, [p]);
      else chunk.push(p);
    }
    for (const [key, chunk] of this.chunks) {
      if (!wanted.has(key)) this.drop(key, chunk);
    }
    for (const [key, chunkPlacements] of wanted) {
      const old = this.chunks.get(key);
      if (old !== undefined && same(old.placements, chunkPlacements)) continue;
      if (old !== undefined) this.drop(key, old);
      const merged = mergeChunk(chunkPlacements, this.pieces, this.materials, this.textures);
      const box = new THREE.Box3();
      chunkPlacements.forEach((p, i) => {
        this.bounds.set(p, merged.bounds[i]);
        box.union(merged.bounds[i]);
      });
      this.group.add(...merged.meshes);
      this.chunks.set(key, { placements: chunkPlacements, meshes: merged.meshes, box });
      if (this.colliders !== null) {
        const shapes = chunkShapes(chunkPlacements.filter(this.met), (piece) => meshesOf(this.pieces, piece));
        this.colliders.set(`${this.named} chunk ${key}`, (rapier) => descsOf(rapier, shapes));
      }
    }
  }

  private drop(key: string, chunk: Chunk): void {
    for (const mesh of chunk.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.chunks.delete(key);
    this.colliders?.set(`${this.named} chunk ${key}`, () => []);
  }

  /** The drawn placements whose boxes stand over a point on the ground: in its chunk, or one beside it a piece reaches over from. */
  placementsOver(x: number, z: number): Placement[] {
    const found: Placement[] = [];
    const [cx, cz] = [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const p of this.chunks.get(`${cx + dx},${cz + dz}`)?.placements ?? []) {
          const box = this.bounds.get(p);
          if (box !== undefined && x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z) found.push(p);
        }
      }
    }
    return found;
  }

  /** Where a placement stands, once it is drawn. */
  shownBoundsOf(p: Placement): THREE.Box3 | undefined {
    return this.bounds.get(p);
  }

  /** A shown placement as an object of its own, outside the scene, to cast a ray against. */
  solidOf(p: Placement): THREE.Object3D {
    let solid = this.solids.get(p);
    if (solid === undefined) {
      solid = solidOf(p, this.pieces, PICKED);
      this.solids.set(p, solid);
    }
    return solid;
  }

  /**
   * The nearest drawn placement a ray meets: the chunks it passes through
   * nearer than anything met so far, then the boxes of their placements, then
   * the faces of those whose boxes it meets.
   */
  pick(ray: THREE.Raycaster): Placement | null {
    let best: { placement: Placement; distance: number } | null = null;
    const entry = new THREE.Vector3();
    for (const chunk of this.chunks.values()) {
      if (ray.ray.intersectBox(chunk.box, entry) === null) continue;
      if (best !== null && ray.ray.origin.distanceTo(entry) > best.distance) continue;
      for (const placement of chunk.placements) {
        const box = this.bounds.get(placement);
        if (box === undefined || !ray.ray.intersectsBox(box)) continue;
        const hit = ray.intersectObject(this.solidOf(placement), true)[0] as THREE.Intersection | undefined;
        if (hit !== undefined && (best === null || hit.distance < best.distance)) best = { placement, distance: hit.distance };
      }
    }
    return best?.placement ?? null;
  }

  /** A shown placement drawn again where it stands, in a material of its own: to add to the scene, sharing its piece's geometry. */
  highlightOf(p: Placement, material: THREE.Material): THREE.Object3D {
    const object = solidOf(p, this.pieces, material);
    for (const child of object.children) child.matrix.copy(child.matrixWorld);
    return object;
  }

  /** Pieces' columns in their own frames (`walkedColumnsOf`), once their files have loaded: what holds a join up is read from them (`support.ts`). */
  async columnsOf(pieces: readonly KitPiece[]): Promise<SolidOf> {
    await loadPieces(this.pieces, pieces.map((piece) => ({ piece, x: 0, z: 0 })), this.load);
    const grids = new Map<KitPiece, Grid>();
    return (piece) => {
      let grid = grids.get(piece);
      if (grid === undefined) {
        grid = walkedColumnsOf(piece, meshesOf(this.pieces, piece));
        grids.set(piece, grid);
      }
      return grid;
    };
  }

  /** A piece as an object of its own to show apart from the map, fitted to the world, in a texture or the kit's own: a clone sharing its file's geometry and materials. */
  async pieceOf(piece: KitPiece, texture?: TownTexture): Promise<THREE.Object3D> {
    const [file] = await Promise.all([this.load(kitPieceUrl(piece)), this.textures.load([texture])]);
    const object = fitPiece(piece, file.scene).clone();
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) child.material = this.textures.paint(single(child.material), texture);
    });
    return object;
  }
}

function same(a: readonly Placement[], b: readonly Placement[]): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i]);
}
