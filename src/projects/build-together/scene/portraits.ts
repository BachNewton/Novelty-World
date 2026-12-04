import * as THREE from "three/webgpu";
import { disposeRenderer, forceWebGL, startRenderer } from "@/shared/lib/three/backend";
import { recordGpuEvent, sendGpuReport } from "@/shared/lib/three/gpu-log";
import { CHARACTERS } from "../characters";
import { CharacterLibrary, Figure, FIGURE_HEIGHT } from "./figure";
import { skyFill, sunlight } from "./stage";

/**
 * Each character's picture for the lobby's picker: the pack's own model, standing in its idle pose, turned a little
 * to show its shape, lit by the world's sky and sun as in play, drawn once into an image. The pictures are drawn by
 * one small renderer, each copied off its canvas in the same task it was drawn in, while the canvas still holds it.
 */

const WIDTH = 160;
const HEIGHT = 200;

export async function drawPortraits(characters = new CharacterLibrary()): Promise<Map<string, string>> {
  const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL: await forceWebGL() });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT);
  renderer.toneMapping = THREE.NeutralToneMapping;
  try {
    await startRenderer(renderer, "The characters' pictures");
    const scene = new THREE.Scene();
    scene.add(skyFill(), sunlight());
    const camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 20);
    camera.position.set(0, FIGURE_HEIGHT * 0.6, 4.6);
    camera.lookAt(0, FIGURE_HEIGHT * 0.5, 0);
    const copy = document.createElement("canvas");
    copy.width = WIDTH;
    copy.height = HEIGHT;
    const context = copy.getContext("2d");
    if (context === null) throw new Error("build together: no 2D canvas for the portraits");
    const portraits = new Map<string, string>();
    let empty = 0;
    const gltfs = await Promise.all(CHARACTERS.map((character) => characters.load(character)));
    for (const [i, character] of CHARACTERS.entries()) {
      const figure = new Figure(gltfs[i], "");
      figure.object.remove(figure.label);
      figure.object.rotation.y = 0.45;
      figure.update(0, { yaw: 0, pitch: 0 });
      scene.add(figure.object);
      renderer.render(scene, camera);
      context.clearRect(0, 0, WIDTH, HEIGHT);
      context.drawImage(renderer.domElement, 0, 0);
      if (!context.getImageData(0, 0, WIDTH, HEIGHT).data.some((value, i) => i % 4 === 3 && value > 0)) empty += 1;
      portraits.set(character, copy.toDataURL("image/png"));
      figure.dispose();
    }
    // Diagnosis: on Edge on Xbox the pictures have come out empty, though they draw elsewhere.
    if (empty > 0) {
      const reason = `${empty} of ${CHARACTERS.length} came out empty`;
      recordGpuEvent("The characters' pictures", "failed", reason);
      sendGpuReport(`The characters' pictures: ${reason}`).catch((error: unknown) => console.error(error));
    }
    return portraits;
  } finally {
    disposeRenderer(renderer);
  }
}
