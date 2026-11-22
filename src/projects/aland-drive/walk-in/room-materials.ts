import { DoubleSide, MeshBasicNodeMaterial } from "three/webgpu";
import { dealerMaterial } from "../art/dealers/material";
import { createRoomLighting, type Daylight } from "./room-light";

/*
 * What every place's rooms share, made once before the drive: the one light, the one material lit by it, and the
 * rooms' depth, drawn first (`render/draw-order.ts`) so a pixel of a room is lit once, however much stands before its
 * walls. One shader for every room, so going into one compiles nothing.
 */

export function createRoomMaterials(daylight: Daylight) {
  const lighting = createRoomLighting(daylight);
  const room = dealerMaterial({ kind: "lamps", light: lighting });
  room.name = "dealer-room";
  const depth = new MeshBasicNodeMaterial({ colorWrite: false, side: DoubleSide });
  depth.name = "room-depth";
  return {
    lighting,
    room,
    depth,
    dispose() {
      room.dispose();
      depth.dispose();
    },
  };
}

export type RoomMaterials = ReturnType<typeof createRoomMaterials>;
