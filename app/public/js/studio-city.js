// The agents page world: the OMBRA scene held on its last chapter, the blocks spread over the water. The page reads
// every agent into the column's table; the world is the backdrop. Same API as before (build, frame) so the page's
// hooks keep working.
import { mountWorldScene } from "/js/studio-orbit.js";

export function mountWorld(canvas, { onReady, inset = () => 0 } = {}) {
  mountWorldScene(canvas, { chapter: 5, world: document.getElementById("panel"), inset, onReady });
  return { build() {}, frame() {}, dispose() {} };
}
