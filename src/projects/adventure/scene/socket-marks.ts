import * as THREE from "three/webgpu";
import type { LineSocket, WaySocket } from "@/shared/lib/physics/sockets";
import { themeColor } from "@/shared/lib/three/theme-color";
import { nameLabel } from "./name-label";
import "./tokens.css";

/** What a mark says of its socket: measured, joined to its neighbour, meeting nothing at its height, or needed by a cell no piece fits. */
export type Tone = "measured" | "joined" | "unjoined" | "needed";

const TOKENS: Record<Tone, string> = {
  measured: "--color-adventure-socket",
  joined: "--color-adventure-socket-joined",
  unjoined: "--color-adventure-socket-unjoined",
  needed: "--color-adventure-socket-needed",
};

/** How far above its socket's height a mark is drawn, so the surface it marks doesn't hide it. */
const LIFT = 0.012;
/** How tall a socket's height label is, and how far above the socket it floats. */
const LABEL_HEIGHT = 0.09;
const LABEL_GAP = 0.1;
/** How far a line's mark points the way it leaves. */
const ARROW = 0.16;

const DISC = new THREE.CylinderGeometry(0.05, 0.05, 0.012, 16);
const BAR = new THREE.BoxGeometry(1, 0.01, 0.022);
const POINTER = new THREE.BoxGeometry(ARROW, 0.01, 0.022).translate(ARROW / 2, 0, 0);

/**
 * The socket debug view's marks, in a group of their own: a way's socket as a
 * disc at the middle of each stretch of its side, at its height, with a bar
 * along the stretch and its height written over it; a line's as a disc at its
 * end with a pointer the way it leaves; and a cell no piece fits crossed out.
 * Each tone draws in its own colour.
 */
export class SocketMarks {
  readonly group = new THREE.Group();
  private readonly materials = new Map<Tone, THREE.MeshBasicMaterial>();
  private readonly lines = new Map<Tone, THREE.LineBasicMaterial>();

  /** A way's socket, where it is put. */
  way(socket: WaySocket, tone: Tone, labelled = true): void {
    const along = socket.out[0] === 0 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const middle = new THREE.Vector3(socket.cell[0] + socket.out[0] / 2, 0, socket.cell[1] + socket.out[1] / 2);
    for (const stretch of socket.stretches) {
      const centre = middle.clone().addScaledVector(along, (stretch.from + stretch.to) / 2).setY(stretch.y + LIFT);
      const bar = new THREE.Mesh(BAR, this.material(tone));
      bar.position.copy(centre);
      bar.scale.x = stretch.to - stretch.from;
      if (socket.out[0] !== 0) bar.rotation.y = Math.PI / 2;
      const disc = new THREE.Mesh(DISC, this.material(tone));
      disc.position.copy(centre);
      this.group.add(bar, disc);
      if (labelled) this.label(stretch.y, centre, tone);
    }
  }

  /** A line's socket, where it is put. */
  line(socket: LineSocket, tone: Tone, labelled = true): void {
    const at = new THREE.Vector3(socket.at[0], socket.y + LIFT, socket.at[1]);
    const disc = new THREE.Mesh(DISC, this.material(tone));
    disc.position.copy(at);
    const pointer = new THREE.Mesh(POINTER, this.material(tone));
    pointer.position.copy(at);
    pointer.rotation.y = -Math.atan2(socket.out[1], socket.out[0]);
    this.group.add(disc, pointer);
    if (labelled) this.label(socket.y, at, tone);
  }

  /** A cell, by its −x, −z corner, crossed out at a height: no piece fits it. */
  cross(x: number, z: number, y: number, tone: Tone): void {
    const h = y + LIFT;
    const points = [
      [x, z, x + 1, z + 1],
      [x + 1, z, x, z + 1],
      [x, z, x + 1, z],
      [x + 1, z, x + 1, z + 1],
      [x + 1, z + 1, x, z + 1],
      [x, z + 1, x, z],
    ].flatMap(([ax, az, bx, bz]) => [new THREE.Vector3(ax, h, az), new THREE.Vector3(bx, h, bz)]);
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), this.line3(tone));
    lines.renderOrder = 2;
    this.group.add(lines);
  }

  /** A note floating at a point, in a tone's colour, drawn over whatever stands in front of it, so a socket's height is read even where its piece hides it. */
  note(text: string, at: THREE.Vector3, tone: Tone, height = 0.12): void {
    const label = nameLabel(text, height, TOKENS[tone]);
    label.material.depthTest = false;
    label.renderOrder = 3;
    label.position.copy(at);
    this.group.add(label);
  }

  /** Take every mark away, giving back what each label holds. */
  clear(): void {
    for (const child of [...this.group.children]) {
      child.removeFromParent();
      if (child instanceof THREE.Sprite) {
        child.material.map?.dispose();
        child.material.dispose();
      } else if (child instanceof THREE.LineSegments) child.geometry.dispose();
    }
  }

  private label(y: number, at: THREE.Vector3, tone: Tone): void {
    this.note(String(Math.round(y * 1000) / 1000), at.clone().setY(at.y + LABEL_GAP), tone, LABEL_HEIGHT);
  }

  private material(tone: Tone): THREE.MeshBasicMaterial {
    let material = this.materials.get(tone);
    if (material === undefined) {
      material = new THREE.MeshBasicMaterial({ color: themeColor(TOKENS[tone]) });
      this.materials.set(tone, material);
    }
    return material;
  }

  private line3(tone: Tone): THREE.LineBasicMaterial {
    let material = this.lines.get(tone);
    if (material === undefined) {
      material = new THREE.LineBasicMaterial({ color: themeColor(TOKENS[tone]), depthTest: false, transparent: true });
      this.lines.set(tone, material);
    }
    return material;
  }
}
