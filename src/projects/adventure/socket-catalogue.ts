import type { LineSocket, WaySocket } from "@/shared/lib/physics/sockets";
import type { KitPiece } from "./kit";

/**
 * Every joining piece's sockets, unturned, as measured from its geometry by
 * `tools/socket-catalogue.ts`: rerun it when a pack is added, or the measuring
 * or the fitting changes. A way's sockets, by the side of the cell it leaves.
 */
export const WAY_SOCKETS: Partial<Record<KitPiece, readonly WaySocket[]>> = {
  "fountain-center": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.14}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.14}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.14}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.14}]},
  ],
  "planks": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
  ],
  "planks-half": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":0,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":0,"to":0.5,"y":0.06}]},
  ],
  "planks-opening": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.06}]},
  ],
  "road": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
  ],
  "road-bend": [
    {"cell":[-1,-1],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[-1,-1],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.1,"y":0.05},{"from":0.1,"to":0.5,"y":0.025}]},
    {"cell":[0,-1],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[1,-1],"out":[1,0],"stretches":[{"from":-0.5,"to":0.15,"y":0.05},{"from":0.15,"to":0.5,"y":0.025}]},
    {"cell":[1,-1],"out":[0,-1],"stretches":[{"from":-0.5,"to":-0.1,"y":0.025},{"from":-0.1,"to":0.5,"y":0.05}]},
    {"cell":[-1,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[1,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[-1,1],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[-1,1],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[0,1],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[1,1],"out":[1,0],"stretches":[{"from":-0.5,"to":-0.05,"y":0.025},{"from":-0.05,"to":0.5,"y":0.05}]},
    {"cell":[1,1],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
  ],
  "road-corner": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.15,"y":0.05},{"from":0.15,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":-0.1,"y":0.025},{"from":-0.1,"to":0.5,"y":0.05}]},
  ],
  "road-corner-inner": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.15,"y":0.05},{"from":0.15,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":-0.1,"y":0.025},{"from":-0.1,"to":0.5,"y":0.05}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
  ],
  "road-curb": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
  ],
  "road-curb-end": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.1,"y":0.05},{"from":0.1,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0,"y":0.025},{"from":0,"to":0.5,"y":0.05}]},
  ],
  "road-edge": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.05}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.025}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":-0.05,"y":0.025},{"from":-0.05,"to":0.5,"y":0.05}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":-0.05,"y":0.025},{"from":-0.05,"to":0.5,"y":0.05}]},
  ],
  "road-edge-slope": [
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.207}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.023}]},
  ],
  "road-slope": [
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.221}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.03}]},
  ],
  "stairs-full": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.2,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.2,"to":0.5,"y":0.5}]},
  ],
  "stairs-full-corner-inner": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.15,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.15,"to":0.5,"y":0.5}]},
  ],
  "stairs-full-corner-outer": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.2,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.4,"to":0.5,"y":0}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.2,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.4,"to":0.5,"y":0}]},
  ],
  "stairs-stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":0}]},
  ],
  "stairs-stone-corner": [
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":0,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.15,"to":0.5,"y":0.508}]},
  ],
  "stairs-stone-handrail": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.2,"to":0.2,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.2,"to":0.2,"y":0}]},
  ],
  "stairs-stone-round": [

  ],
  "stairs-wide-stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0}]},
  ],
  "stairs-wide-stone-handrail": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.4,"to":0.4,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.4,"to":0.4,"y":0}]},
  ],
  "stairs-wide-wood": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0}]},
  ],
  "stairs-wide-wood-handrail": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.4,"to":0.4,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.4,"to":0.4,"y":0}]},
  ],
  "stairs-wood": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":0}]},
  ],
  "stairs-wood-handrail": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.2,"to":0.2,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.2,"to":0.2,"y":0}]},
  ],
  "wall-block": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
  ],
  "wall-block-half": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
  ],
  "wall-wood-block": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":1}]},
  ],
  "wall-wood-block-half": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.5}]},
  ],
  "bridge_center_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
  ],
  "bridge_center_stoneRound": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
  ],
  "bridge_center_wood": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.23}]},
  ],
  "bridge_center_woodRound": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.34}]},
  ],
  "bridge_side_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":0.19}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.5,"y":0.29}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.5,"y":0.29}]},
  ],
  "bridge_side_stoneRound": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":0.19}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.5,"y":0.34}]},
  ],
  "bridge_side_wood": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":0.19}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.5,"y":0.29}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.5,"y":0.29}]},
  ],
  "bridge_side_woodRound": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":0.19}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.5,"y":0.34}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.5,"y":0.34}]},
  ],
  "bridge_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.4,"y":0.29}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.4,"y":0.29}]},
  ],
  "bridge_stoneNarrow": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
  ],
  "bridge_stoneRound": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.4,"y":0.34}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.4,"y":0.34}]},
  ],
  "bridge_stoneRoundNarrow": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
  ],
  "bridge_wood": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.4,"y":0.29}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.4,"y":0.29}]},
  ],
  "bridge_woodNarrow": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
  ],
  "bridge_woodRound": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.35,"to":0.4,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.35,"to":0.4,"y":0.34}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.35,"to":0.4,"y":0.34}]},
  ],
  "bridge_woodRoundNarrow": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.3,"y":-0.01}]},
  ],
  "cliff_blockCave_rock": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
  ],
  "cliff_blockCave_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
  ],
  "cliff_blockHalf_rock": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
  ],
  "cliff_blockHalf_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.49}]},
  ],
  "cliff_blockQuarter_rock": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
  ],
  "cliff_blockQuarter_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.24}]},
  ],
  "cliff_blockSlopeHalfWalls_rock": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.1,"to":0.35,"y":0.49}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.1,"to":0.35,"y":0.49}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.477}]},
  ],
  "cliff_blockSlopeHalfWalls_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.1,"to":0.35,"y":0.49}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.1,"to":0.35,"y":0.49}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.477}]},
  ],
  "cliff_blockSlopeWalls_rock": [
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.965}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.2,"to":0.2,"y":-0.01}]},
  ],
  "cliff_blockSlopeWalls_stone": [
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.965}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.2,"to":0.2,"y":-0.01}]},
  ],
  "cliff_blockSlope_rock": [
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.032}]},
  ],
  "cliff_blockSlope_stone": [
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.032}]},
  ],
  "cliff_block_rock": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
  ],
  "cliff_block_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
  ],
  "cliff_stepsCornerInner_rock": [
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
  ],
  "cliff_stepsCornerInner_stone": [
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
  ],
  "cliff_stepsCorner_rock": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.3,"to":0.5,"y":0.255}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.45,"to":0.5,"y":0.255}]},
  ],
  "cliff_stepsCorner_stone": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.3,"to":0.5,"y":0.255}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.45,"to":0.5,"y":0.255}]},
  ],
  "cliff_steps_rock": [
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "cliff_steps_stone": [
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":0.99}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_grass": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathBend": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathBendBank": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathCorner": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathCornerSmall": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
  ],
  "ground_pathCross": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
  ],
  "ground_pathEnd": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathEndClosed": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathOpen": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
  ],
  "ground_pathRocks": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
  ],
  "ground_pathSide": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathSideOpen": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
  ],
  "ground_pathSplit": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_pathStraight": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
  ],
  "ground_pathTile": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverBend": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverBendBank": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverCorner": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverCornerSmall": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
  ],
  "ground_riverCross": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
  ],
  "ground_riverEnd": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverEndClosed": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverOpen": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
  ],
  "ground_riverRocks": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
  ],
  "ground_riverSide": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.5,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverSideOpen": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.06}]},
  ],
  "ground_riverSplit": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "ground_riverStraight": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.25,"to":0.25,"y":-0.06,"sunk":true}]},
  ],
  "ground_riverTile": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":0.5,"y":-0.01}]},
  ],
  "path_stone": [

  ],
  "path_stoneCircle": [

  ],
  "path_stoneCorner": [

  ],
  "path_stoneEnd": [

  ],
  "path_wood": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":0.04}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":0.04}]},
  ],
  "path_woodCorner": [
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.25,"to":0.25,"y":0.04}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.25,"to":0.2,"y":0.04}]},
  ],
  "path_woodEnd": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":0.04}]},
  ],
  "forest/bridge": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.25,"to":0.25,"y":0.211,"sunk":true}]},
  ],
  "forest/building-platform": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.3,"to":0.3,"y":0.1}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.3,"to":0.3,"y":0.1}]},
  ],
  "forest/rocks-ramp": [
    {"cell":[0,0],"out":[1,0],"stretches":[{"from":-0.5,"to":-0.15,"y":0.308},{"from":-0.15,"to":0.2,"y":0.2}]},
    {"cell":[0,0],"out":[-1,0],"stretches":[{"from":-0.5,"to":-0.15,"y":0.5},{"from":0.15,"to":0.5,"y":0.45}]},
    {"cell":[0,0],"out":[0,1],"stretches":[{"from":-0.5,"to":-0.15,"y":0.45},{"from":-0.15,"to":0.2,"y":0.209}]},
    {"cell":[0,0],"out":[0,-1],"stretches":[{"from":-0.5,"to":-0.1,"y":0.5}]},
  ],
};

/** A line's sockets, by its ends. */
export const LINE_SOCKETS: Partial<Record<KitPiece, readonly LineSocket[]>> = {
  "fence": [
    {"at":[0.5,0.5],"y":0.38,"out":[0,1]},
    {"at":[0.5,-0.5],"y":0.38,"out":[0,-1]},
  ],
  "fence-broken": [
    {"at":[0.5,0.5],"y":0.38,"out":[0,1]},
    {"at":[0.5,-0.5],"y":0.38,"out":[0,-1]},
  ],
  "fence-curved": [
    {"at":[0.5,0.5],"y":0.38,"out":[0,1]},
    {"at":[-0.5,-0.5],"y":0.38,"out":[-1,0]},
  ],
  "fence-gate": [
    {"at":[0.5,0.5],"y":0.38,"out":[0,1]},
    {"at":[0.5,-0.5],"y":0.38,"out":[0,-1]},
  ],
  "hedge": [
    {"at":[0.375,0.5],"y":0.248,"out":[0,1]},
    {"at":[0.375,-0.5],"y":0.248,"out":[0,-1]},
  ],
  "hedge-curved": [
    {"at":[0.375,0.5],"y":0.248,"out":[0,1]},
    {"at":[-0.5,-0.375],"y":0.248,"out":[-1,0]},
  ],
  "hedge-gate": [
    {"at":[0.375,0.5],"y":0.248,"out":[0,1]},
    {"at":[0.375,-0.5],"y":0.248,"out":[0,-1]},
  ],
  "hedge-large": [
    {"at":[0.3,0.5],"y":0.598,"out":[0,1]},
    {"at":[0.3,-0.5],"y":0.598,"out":[0,-1]},
  ],
  "hedge-large-curved": [
    {"at":[0.3,0.5],"y":0.597,"out":[0,1]},
    {"at":[-0.5,-0.3],"y":0.597,"out":[-1,0]},
  ],
  "hedge-large-gate": [
    {"at":[0.3,0.5],"y":0.6,"out":[0,1]},
    {"at":[0.3,-0.5],"y":0.6,"out":[0,-1]},
  ],
  "fence_bend": [
    {"at":[0.5,0.5],"y":0.335,"out":[0,1]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_bendCenter": [
    {"at":[0.5,0.5],"y":0.335,"out":[0,1]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_corner": [
    {"at":[0.5,0.5],"y":0.335,"out":[0,1]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_gate": [
    {"at":[0.5,-0.5],"y":0.335,"out":[1,0]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_planks": [
    {"at":[0.5,-0.5],"y":0.335,"out":[1,0]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_planksDouble": [
    {"at":[0.5,-0.5],"y":0.335,"out":[1,0]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_simple": [
    {"at":[0.5,-0.5],"y":0.335,"out":[1,0]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_simpleCenter": [
    {"at":[0.5,-0.5],"y":0.335,"out":[1,0]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_simpleDiagonal": [
    {"at":[0.5,0.5],"y":0.335,"out":[1,1]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,-1]},
  ],
  "fence_simpleDiagonalCenter": [
    {"at":[0.5,0.5],"y":0.335,"out":[1,1]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,-1]},
  ],
  "fence_simpleHigh": [
    {"at":[0.5,-0.5],"y":0.335,"out":[1,0]},
    {"at":[-0.5,-0.5],"y":0.335,"out":[-1,0]},
  ],
  "fence_simpleLow": [
    {"at":[0.5,-0.5],"y":0.185,"out":[1,0]},
    {"at":[-0.5,-0.5],"y":0.185,"out":[-1,0]},
  ],
  "graveyard/brick-wall": [
    {"at":[0.5,-0.35],"y":0.724,"out":[1,0]},
    {"at":[-0.5,-0.35],"y":0.724,"out":[-1,0]},
  ],
  "graveyard/brick-wall-curve": [
    {"at":[0.325,0.5],"y":0.725,"out":[0,1]},
    {"at":[-0.5,-0.325],"y":0.725,"out":[-1,0]},
  ],
  "graveyard/brick-wall-curve-small": [
    {"at":[0.35,0.5],"y":0.724,"out":[0,1]},
    {"at":[-0.5,-0.35],"y":0.724,"out":[-1,0]},
  ],
  "graveyard/brick-wall-end": [
    {"at":[0.5,-0.35],"y":0.724,"out":[1,0]},
    {"at":[-0.5,-0.35],"y":0.85,"out":[-1,0]},
  ],
  "graveyard/fence": [
    {"at":[0.5,0],"y":0.58,"out":[1,0]},
    {"at":[-0.5,0],"y":0.62,"out":[-1,0]},
  ],
  "graveyard/fence-damaged": [
    {"at":[0.5,0],"y":0.58,"out":[1,0]},
    {"at":[-0.5,0],"y":0.62,"out":[-1,0]},
  ],
  "graveyard/fence-gate": [
    {"at":[0.5,0],"y":0.58,"out":[1,0]},
    {"at":[-0.5,0],"y":0.62,"out":[-1,0]},
  ],
  "graveyard/iron-fence": [
    {"at":[0.5,-0.325],"y":0.879,"out":[1,0]},
    {"at":[-0.5,-0.325],"y":0.879,"out":[-1,0]},
  ],
  "graveyard/iron-fence-border": [
    {"at":[0.5,-0.325],"y":0.879,"out":[1,0]},
    {"at":[-0.5,-0.325],"y":0.879,"out":[-1,0]},
  ],
  "graveyard/iron-fence-border-column": [
    {"at":[-0.5,-0.325],"y":0.879,"out":[-1,0]},
    {"at":[0.5,-0.325],"y":0.76,"out":[1,0]},
  ],
  "graveyard/iron-fence-border-curve": [
    {"at":[-0.3,0.5],"y":0.879,"out":[0,1]},
    {"at":[0.5,-0.3],"y":0.879,"out":[1,0]},
  ],
  "graveyard/iron-fence-border-gate": [
    {"at":[0.5,-0.325],"y":0.76,"out":[1,0]},
    {"at":[-0.5,-0.325],"y":0.76,"out":[-1,0]},
  ],
  "graveyard/iron-fence-curve": [
    {"at":[-0.325,0.5],"y":0.879,"out":[0,1]},
    {"at":[0.5,-0.325],"y":0.879,"out":[1,0]},
  ],
  "graveyard/iron-fence-damaged": [
    {"at":[0.5,-0.325],"y":0.879,"out":[1,0]},
    {"at":[-0.5,-0.325],"y":0.878,"out":[-1,0]},
  ],
  "graveyard/stone-wall": [
    {"at":[0.5,-0.4],"y":0.724,"out":[1,0]},
    {"at":[-0.5,-0.4],"y":0.724,"out":[-1,0]},
  ],
  "graveyard/stone-wall-column": [
    {"at":[0.5,-0.4],"y":0.724,"out":[1,0]},
    {"at":[-0.5,-0.4],"y":0.724,"out":[-1,0]},
  ],
  "graveyard/stone-wall-curve": [
    {"at":[0.375,0.5],"y":0.725,"out":[0,1]},
    {"at":[-0.5,-0.375],"y":0.725,"out":[-1,0]},
  ],
  "graveyard/stone-wall-damaged": [
    {"at":[0.5,-0.4],"y":0.723,"out":[1,0]},
    {"at":[-0.5,-0.4],"y":0.369,"out":[-1,0]},
  ],
  "forest/fence": [
    {"at":[0.5,0],"y":0.4,"out":[1,0]},
    {"at":[-0.5,0],"y":0.4,"out":[-1,0]},
  ],
};

/** The supports: every piece that holds up what is laid on it (`supportOf`), and how high, tallest first, the plainest (fewest stand-ins) first of a height. */
export const SUPPORTS: readonly { piece: KitPiece; height: number }[] = [
  { piece: "cliff_block_rock", height: 1 },
  { piece: "cliff_block_stone", height: 1 },
  { piece: "cliff_blockCave_rock", height: 1 },
  { piece: "cliff_blockCave_stone", height: 1 },
  { piece: "wall-block", height: 1 },
  { piece: "wall-wood-block", height: 1 },
  { piece: "cliff_blockHalf_rock", height: 0.5 },
  { piece: "cliff_blockHalf_stone", height: 0.5 },
  { piece: "wall-block-half", height: 0.5 },
  { piece: "wall-wood-block-half", height: 0.5 },
  { piece: "cliff_blockQuarter_rock", height: 0.25 },
  { piece: "cliff_blockQuarter_stone", height: 0.25 },
  { piece: "fountain-center", height: 0.15 },
  { piece: "planks", height: 0.05 },
];
