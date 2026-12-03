import * as THREE from "three/webgpu";
import { themeColor } from "@/shared/lib/three/theme-color";
import { knownCharacter } from "../characters";
import { PLATE, STUD } from "../grid";
import { headTurn } from "../look";
import { EYE_HEIGHT } from "../physics";
import type { Point3, Presence } from "../protocol";
import type { RemotePlayer } from "../session";
import type { BrickKit } from "./brick-kit";
import { Figure, type CharacterLibrary } from "./figure";
import { GhostBrick } from "./ghost";

/**
 * Everyone else in the world, drawn from their presence: their figure where they stand (or, designing, hovering
 * with its eyes at their camera), eased toward each new presence so a figure glides between the relay's updates;
 * the clip that matches how fast it goes; the head turned to their look; and, for a designer, a line from the head
 * to what they point at, and their ghost brick.
 */

/** How quickly a figure closes on where its player last said they were: most of the way in a tenth of a second. */
const EASE_RATE = 14;
/** Level speeds, world units a second, at which a figure walks and then sprints. */
const WALKING = 0.6;
const SPRINTING = 5.2;
/** Rising or falling faster than this, a figure is in the air: it holds its idle pose, the pack having no jump. */
const AIRBORNE = 1.2;
/** A presence this far from the figure is a jump across the world (a switch of mode), not a walk: it goes at once. */
const TELEPORT = 8;

export function worldPoint(point: Point3): THREE.Vector3 {
  return new THREE.Vector3(point.x * STUD, point.y * PLATE, point.z * STUD);
}

/** What the probe tells about another player. */
export interface RemoteView {
  name: string;
  character: string;
  mode: Presence["mode"] | null;
  /** Their feet, in world units, as drawn; null before their figure is. */
  drawnAt: { x: number; y: number; z: number } | null;
}

class Remote {
  figure: Figure | null = null;
  character: string | null = null;
  readonly ghost: GhostBrick;
  readonly line: THREE.Line;
  /** Where the figure's feet are drawn, and how fast they went last frame. */
  private readonly at = new THREE.Vector3();
  private placed = false;
  private readonly velocity = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly previous = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private facing = 0;

  constructor(
    private readonly parent: THREE.Object3D,
    kit: BrickKit,
    lineMaterial: THREE.LineBasicMaterial,
  ) {
    this.ghost = new GhostBrick(kit);
    parent.add(this.ghost.mesh);
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), lineMaterial);
    this.line.frustumCulled = false;
    this.line.visible = false;
    parent.add(this.line);
  }

  get drawnAt(): THREE.Vector3 | null {
    return this.figure === null || !this.placed ? null : this.at;
  }

  update(remote: RemotePlayer, characters: CharacterLibrary, dt: number): void {
    const presence = remote.presence;
    if (presence === null) return;
    const character = knownCharacter(presence.character);
    if (character !== this.character) {
      const gltf = characters.get(character);
      if (gltf === null) return;
      this.figure?.dispose();
      this.figure = new Figure(gltf, remote.player.name);
      this.character = character;
      this.parent.add(this.figure.object);
    }
    const figure = this.figure;
    if (figure === null) return;
    figure.setName(remote.player.name);

    // A designer's camera is their eyes: the figure hovers beneath it.
    this.target.copy(worldPoint(presence.position));
    if (presence.mode === "design") this.target.y -= EYE_HEIGHT;
    this.previous.copy(this.at);
    if (!this.placed || this.at.distanceTo(this.target) > TELEPORT) {
      this.at.copy(this.target);
      this.placed = true;
    } else {
      this.at.lerp(this.target, 1 - Math.exp(-EASE_RATE * dt));
    }
    if (dt > 0) this.velocity.subVectors(this.at, this.previous).divideScalar(dt);
    figure.object.position.copy(this.at);

    const level = Math.hypot(this.velocity.x, this.velocity.z);
    const airborne = presence.mode === "design" || Math.abs(this.velocity.y) > AIRBORNE;
    figure.loop(airborne || level < WALKING ? "idle" : level < SPRINTING ? "walk" : "sprint");
    // The model faces +z; a facing of 0 looks toward −z.
    this.facing += Math.atan2(Math.sin(presence.facing - this.facing), Math.cos(presence.facing - this.facing)) * (1 - Math.exp(-EASE_RATE * dt));
    figure.object.rotation.y = this.facing + Math.PI;
    figure.update(dt, headTurn(this.facing, presence.look));

    if (presence.ghost === null) this.ghost.hide();
    else this.ghost.show(presence.ghost);
    if (presence.mode === "design" && presence.aim !== null) {
      figure.object.updateMatrixWorld(true);
      figure.eyes(this.head);
      const ends = [this.head, worldPoint(presence.aim)];
      this.line.geometry.setFromPoints(ends);
      this.line.visible = true;
    } else {
      this.line.visible = false;
    }
  }

  acted(placed: boolean): void {
    this.figure?.once(placed ? "interact-right" : "pick-up");
  }

  dispose(): void {
    this.figure?.dispose();
    this.ghost.dispose();
    this.line.removeFromParent();
    this.line.geometry.dispose();
  }
}

export class RemotePlayers {
  readonly object = new THREE.Group();
  private readonly remotes = new Map<string, Remote>();
  private readonly lineMaterial = new THREE.LineBasicMaterial({ color: themeColor("--color-brand-orange") });

  constructor(
    private readonly kit: BrickKit,
    private readonly characters: CharacterLibrary,
  ) {}

  /** Every frame: brings the figures in line with who is here and what they last said. */
  update(players: ReadonlyMap<string, RemotePlayer>, dt: number): void {
    for (const [peerId, remote] of this.remotes) {
      if (players.has(peerId)) continue;
      remote.dispose();
      this.remotes.delete(peerId);
    }
    for (const [peerId, player] of players) {
      let remote = this.remotes.get(peerId);
      if (remote === undefined) {
        remote = new Remote(this.object, this.kit, this.lineMaterial);
        this.remotes.set(peerId, remote);
      }
      remote.update(player, this.characters, dt);
    }
  }

  /** A player saved a change: their figure reaches out to place, or bends to pick up. */
  acted(peerId: string, placed: boolean): void {
    this.remotes.get(peerId)?.acted(placed);
  }

  views(players: ReadonlyMap<string, RemotePlayer>): RemoteView[] {
    return [...players].map(([peerId, player]) => {
      const at = this.remotes.get(peerId)?.drawnAt ?? null;
      return {
        name: player.player.name,
        character: player.presence?.character ?? "",
        mode: player.presence?.mode ?? null,
        drawnAt: at === null ? null : { x: at.x, y: at.y, z: at.z },
      };
    });
  }

  dispose(): void {
    for (const remote of this.remotes.values()) remote.dispose();
    this.remotes.clear();
    this.lineMaterial.dispose();
    this.object.removeFromParent();
  }
}
