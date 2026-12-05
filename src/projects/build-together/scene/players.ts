import * as THREE from "three/webgpu";
import { themeColor } from "@/shared/lib/three/theme-color";
import { knownCharacter } from "../characters";
import { PLATE, STUD } from "../grid";
import { headTurn } from "../look";
import { STEP_HEIGHT } from "../physics";
import { PresenceTimeline } from "../presence-timeline";
import type { Point3, Presence } from "../protocol";
import type { RemotePlayer } from "../session";
import { settled } from "../step-settle";
import { hazeAt } from "../view";
import type { BrickKit } from "./brick-kit";
import { Figure, FloatingHead, type CharacterLibrary } from "./figure";
import { GhostBrick } from "./ghost";

/**
 * Everyone else in the world, drawn from their presence played back a moment behind (`presence-timeline.ts`). On
 * foot, their figure where they stand, playing the gait their own client saw them move at, its head turned to their
 * look, and a step eased as their own camera eases it. Designing, their head alone, floating at their camera and turned to look where it looks, with a line from
 * it to what they point at. Either way, their ghost brick.
 */

export function worldPoint(point: Point3): THREE.Vector3 {
  return new THREE.Vector3(point.x * STUD, point.y * PLATE, point.z * STUD);
}

/** What the probe tells about another player. */
export interface RemoteView {
  name: string;
  character: string;
  mode: Presence["mode"] | null;
  /** Where they are drawn, in world units: their feet, or a designer's head's middle; null before they are drawn. */
  drawnAt: { x: number; y: number; z: number } | null;
}

class Remote {
  figure: Figure | null = null;
  head: FloatingHead | null = null;
  character: string | null = null;
  readonly ghost: GhostBrick;
  readonly line: THREE.Line;
  private readonly timeline = new PresenceTimeline();
  /** Where the figure's feet, or the floating head's middle, are drawn. */
  private readonly at = new THREE.Vector3();
  /** The height their feet were played back at last frame, on foot; and how far the figure is drawn below it after a step (above it, after a step down). */
  private lastY: number | null = null;
  private stepLag = 0;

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
    return this.figure === null ? null : this.at;
  }

  /** Brings the figure or the head to its player as of `now` (ms, this page's clock), its name hazed as far from `focus` as it is. */
  update(remote: RemotePlayer, characters: CharacterLibrary, dt: number, now: number, focus: THREE.Vector3): void {
    for (const heard of remote.heard) this.timeline.hear(heard.presence, heard.sentAt, heard.heardAt);
    const presence = this.timeline.sample(now);
    if (presence === null) return;
    const character = knownCharacter(presence.character);
    if (character !== this.character) {
      const gltf = characters.get(character);
      if (gltf === null) return;
      this.figure?.dispose();
      this.head?.dispose();
      this.figure = new Figure(gltf, remote.player.name);
      this.head = new FloatingHead(gltf, remote.player.name);
      this.character = character;
      this.parent.add(this.figure.object, this.head.object);
    }
    const { figure, head } = this;
    if (figure === null || head === null) return;
    const designing = presence.mode === "design";
    figure.object.visible = !designing;
    head.object.visible = designing;
    this.at.copy(worldPoint(presence.position));

    if (designing) {
      this.lastY = null;
      this.stepLag = 0;
      head.setName(remote.player.name);
      head.object.position.copy(this.at);
      head.update(presence.look);
    } else {
      figure.setName(remote.player.name);
      // A rise or a drop while they stand is a step; one past a step is a move across the world, drawn at once.
      const rise = this.lastY === null ? 0 : this.at.y - this.lastY;
      this.lastY = this.at.y;
      if (Math.abs(rise) > STEP_HEIGHT) this.stepLag = 0;
      else this.stepLag = settled(this.stepLag, presence.grounded ? rise : 0, dt);
      this.at.y += this.stepLag;
      figure.object.position.copy(this.at);
      figure.loop(presence.gait);
      // The model faces +z; a facing of 0 looks toward −z.
      figure.object.rotation.y = presence.facing + Math.PI;
      figure.update(dt, headTurn(presence.facing, presence.look));
    }
    // A name is drawn over the page rather than in the scene, so the haze that hides its player hides it here.
    const seen = String(1 - hazeAt(Math.hypot(this.at.x - focus.x, this.at.z - focus.z)));
    (designing ? head : figure).label.element.style.opacity = seen;

    if (presence.ghost === null) this.ghost.hide();
    else this.ghost.show(presence.ghost);
    if (designing && presence.aim !== null) {
      this.line.geometry.setFromPoints([this.at, worldPoint(presence.aim)]);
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
    this.head?.dispose();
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

  /** Every frame: brings the figures and heads in line with who is here and what they last said, seen from round `focus`. */
  update(players: ReadonlyMap<string, RemotePlayer>, dt: number, focus: THREE.Vector3): void {
    const now = performance.now();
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
      remote.update(player, this.characters, dt, now, focus);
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
