import { Mesh } from "three/webgpu";
import { homeOf } from "../../homes/registry";
import { DESIGN_IDS } from "../../homes/listings";
import { joinSoups } from "../../homes/structure";
import type { ArtModel } from "../catalogue";
import { dealerMaterial, geometryOf } from "../dealers/material";

/** Where a design swaps until the LOD check has measured it: `render/homes.ts` reads what it measured. */
const KIT_SWAP_M = 300;
const REACH_M = 6000;
/** A design's plinths run down under any plot it may take: no camera is under the land they're in. */
const GROUND_Y = -0.5;

/**
 * Every design: from outside, near as it's seen from the swap (its glass and doors shut, as glass is by then) and far,
 * and inside as every face that looks into a room, checked with the outside as the one building they are.
 */
export const artModels = (): ArtModel[] =>
  DESIGN_IDS.flatMap((design): ArtModel[] => {
    const { outside, far, shut, inside } = homeOf(design).art;
    const [near, farGeometry] = [geometryOf(joinSoups([outside, shut])), geometryOf(far)];
    const exterior: ArtModel = {
      name: `home ${design}`,
      geometries: { near, far: farGeometry },
      groundY: GROUND_Y,
      onGround: false,
      drawn: {
        model: { near, far: farGeometry, swapM: KIT_SWAP_M, reachM: REACH_M },
        place: (version, _swapM, { sun, hazed, season }) => [new Mesh(version === "near" ? near : farGeometry, dealerMaterial({ kind: "sun", cutByRoom: false, sun, season }, hazed))],
      },
    };
    // With its glass and doors open to the eye: a room's faces against the outside's.
    const rooms: ArtModel = { name: `home ${design} rooms`, geometries: { whole: [geometryOf(outside), geometryOf(inside)] }, groundY: null };
    return [exterior, rooms];
  });
