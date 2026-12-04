"use client";

import { useEffect } from "react";
import { subscribeGamepads } from "@/shared/lib/gamepad";
import { onXbox } from "@/shared/lib/three/backend";
import { sendGpuReport } from "@/shared/lib/three/gpu-log";

/** How many events a report holds before it is sent. */
const ENOUGH = 30;

function described(element: Element | null): string {
  if (element === null) return "none";
  const label = element.getAttribute("aria-label") ?? element.textContent.trim().slice(0, 24);
  return `${element.tagName.toLowerCase()}${label === "" ? "" : ` "${label}"`}`;
}

/**
 * Diagnosis, on Xbox only: a pad doesn't move round the menus there, though it does elsewhere. While a menu (`open`)
 * is up, what reaches the page is recorded (pad presses, key and pointer events, where the focus goes, and whether
 * the pad's focus shows), with the menu's size against its content's, and sent to the GPU reports once, as it
 * closes or once there is enough of it.
 */
export function useMenuInputReport(open: string): void {
  useEffect(() => {
    if (open === "none") return;
    const seen: string[] = [];
    const started = performance.now();
    let sent = false;
    const note = (what: string) => {
      const showing = document.documentElement.hasAttribute("data-pad-nav") ? "shown" : "hidden";
      seen.push(`${Math.round(performance.now() - started)}ms ${what} | focus ${described(document.activeElement)}, pad focus ${showing}`);
      if (seen.length >= ENOUGH) send();
    };
    const send = () => {
      if (sent || seen.length === 0) return;
      sent = true;
      const dialog = document.querySelector('[role="dialog"]');
      seen.push(
        dialog === null
          ? "no dialog"
          : `dialog ${dialog.clientWidth}×${dialog.clientHeight}, content ${dialog.scrollHeight} tall, stud ${getComputedStyle(dialog).getPropertyValue("--stud")}; window ${window.innerWidth}×${window.innerHeight}, page ${document.documentElement.scrollHeight} tall, fullscreen ${matchMedia("(display-mode: fullscreen)").matches || window.innerHeight === screen.height}`,
      );
      onXbox()
        .then((xbox) => (xbox ? sendGpuReport(`Build Together: input in the ${open}`, seen) : null))
        .catch((error: unknown) => console.error(error));
    };
    const onKey = (event: KeyboardEvent) => {
      note(`${event.type} key=${event.key} code=${event.code} keyCode=${event.keyCode} repeat=${event.repeat}`);
    };
    const onPointer = (event: PointerEvent) => note(`${event.type} ${event.pointerType}`);
    const onFocus = (event: FocusEvent) => note(`focusin on ${described(event.target instanceof Element ? event.target : null)}`);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("focusin", onFocus, true);
    const unsubscribe = subscribeGamepads({
      onButton: (edge) => note(`pad ${edge.name ?? `button ${edge.button}`} ${edge.pressed ? "down" : "up"}`),
    });
    note(`opened`);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("focusin", onFocus, true);
      unsubscribe();
      send();
    };
  }, [open]);
}
