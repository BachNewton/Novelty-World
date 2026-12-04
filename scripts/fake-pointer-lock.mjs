/**
 * Pointer lock for pages a test or tool drives, kept inside the page.
 *
 * Chromium on Windows enforces a real pointer lock by clipping the OS cursor to the window, and does so even for a
 * headless or hidden test browser: the owner's own mouse is trapped in an invisible box while the run goes on. So a
 * driven page never takes the real lock. This stands in for it: `requestPointerLock` makes the element the
 * document's `pointerLockElement` and fires `pointerlockchange`, as the browser does, so a game's pointer-lock code
 * runs as it would, and `exitPointerLock` lets it go the same way.
 *
 * Pass it to `addInitScript`, which runs it in the page: it uses nothing from this module's scope.
 */
export function fakePointerLock() {
  let locked = null;
  const announce = () => document.dispatchEvent(new Event("pointerlockchange"));
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function requestPointerLock() {
    locked = this;
    queueMicrotask(announce);
    return Promise.resolve();
  };
  Document.prototype.exitPointerLock = function exitPointerLock() {
    if (locked === null) return;
    locked = null;
    queueMicrotask(announce);
  };
}
