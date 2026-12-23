// The world behind the studio pages (board, participate; the agents page uses /js/studio-city.js the same way): the
// OMBRA scene from /js/ombra-scene.js, full-bleed behind the glass reading column, held on one chapter per page
// (board: the towers of repaid blocks, participate: the fee ring). Its centre sits in the area right of the column.
// A still picture shows until WebGL draws, and stays where WebGL is missing. The wheel over the world scrolls the
// reading column (desktop), so a visitor can scroll from anywhere on the page.
export const ORBIT = { count: 6, kite: 4, professor: 3, sea: 0 };
export const STOPS = [0, 3, 4];
export const stopGlide = () => 0;
export const STATIONS = [{ f: 0, fx: 0.5 }, { f: 3, fx: 0.5 }, { f: 4, fx: 0.5 }];
export const focusAt = () => 0.5;
export function handoff() { try { sessionStorage.removeItem("ombra.orbit"); } catch {} return null; }

const phone = () => matchMedia("(max-width: 960px)").matches;

export function mountWorldScene(canvas, { chapter = 0, world = canvas.parentElement, inset = () => 0, onReady } = {}) {
  const wrap = canvas.parentElement;
  wrap?.classList.add("ob-world");
  let scene = null;
  const ok = (() => { try { const c = document.createElement("canvas"); return Boolean(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } })();
  if (ok) {
    import("/js/ombra-scene.js").then(({ mountScene }) => mountScene(canvas, { chapter, inset, noCat: chapter === 3 /* the board: the cat would sit behind the reading column */ })).then((s) => {
      scene = s;
      document.addEventListener("ombra:scene", (e) => { if (e.detail?.ready) { wrap?.classList.add("live"); onReady?.(); } }, { once: false });
      setTimeout(() => { wrap?.classList.add("live"); onReady?.(); }, 900);
    }).catch((e) => { console.warn("scene", e); onReady?.(); });
  } else onReady?.();
  const col = document.querySelector(".col");
  if (col && world) world.addEventListener("wheel", (e) => {
    if (phone() || e.ctrlKey) return;
    const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? col.clientHeight : 1;
    col.scrollTop += e.deltaY * px;
  }, { passive: true });
  return { get scene() { return scene; } };
}

// the old signature, kept for /js/studio-park.js: `start` is the chapter to hold
export function orbitScene(canvas, { start = 0, world = canvas.parentElement, inset = () => 0 } = {}) {
  const w = mountWorldScene(canvas, { chapter: start, world, inset });
  const go = (f) => w.scene?.go(f);
  return { get frame() { return start; }, get target() { return start; }, follow: go, glideTo: go, jump: go, warm: () => Promise.resolve() };
}
