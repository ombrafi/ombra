// The OMBRA frame, shared by every page with the site chrome: the pixel-dot loader (first page of a visit, and the
// home, where it waits for the 3D scene), the bottom bar (ambient sound, scroll cue, chat) and the scrolled header.
// Markup: frameHTML() in /js/chrome-markup.js, written into each page by tools/page.mjs.
const $ = (s, r = document) => r.querySelector(s);
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ── loader ── "LOADING CONTENT 42%": fonts, the page, and on the home the scene's first frame
function loader() {
  const box = $("#obLoad"), pct = $("#obPct");
  if (!box || !root.classList.contains("ob-loading")) { box?.remove(); return; }
  const home = document.body.classList.contains("p-home");
  const t0 = performance.now();
  let target = 8, shown = 0, done = false;
  const bump = (v) => { target = Math.max(target, v); };
  document.fonts?.ready.then(() => bump(36));
  if (document.readyState === "complete") bump(home ? 70 : 100); else addEventListener("load", () => bump(home ? 70 : 100), { once: true });
  if (home) {
    document.addEventListener("ombra:scene", (e) => bump(e.detail?.ready ? 100 : Math.min(96, 70 + (e.detail?.p || 0) * 26)));
    setTimeout(() => bump(100), 7000); // never hold the page for a slow GPU
  }
  const tick = () => {
    if (done) return;
    // eases toward the target; time alone carries it slowly so it never sits still
    const t = performance.now() - t0;
    target = Math.max(target, Math.min(60, t / 40));
    shown += (target - shown) * 0.12 + 0.15;
    shown = Math.min(shown, target);
    if (pct) pct.textContent = Math.round(shown) + "%";
    if (shown >= 99.5 && t > (home ? 900 : 450)) return finish();
    requestAnimationFrame(tick);
  };
  const finish = () => {
    done = true;
    if (pct) pct.textContent = "100%";
    try { sessionStorage.setItem("ombra.seen", "1"); } catch {}
    root.classList.add("ob-loaded");
    document.dispatchEvent(new CustomEvent("ombra:loaded"));
    setTimeout(() => { root.classList.remove("ob-loading", "ob-loaded"); box.remove(); }, calm ? 50 : 750);
  };
  requestAnimationFrame(tick);
}

// ── ambient sound: synthesised on the spot (no audio files), off until asked for ──
let ctx = null, master = null, pinger = 0;
function startSound() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); master.connect(comp); comp.connect(ctx.destination);
    // a low drone: three soft sines a fifth apart, slowly breathing
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 760; lp.Q.value = 0.4; lp.connect(master);
    [[55, 0.07], [82.41, 0.05], [123.47, 0.028], [164.81, 0.012]].forEach(([f, g], i) => {
      const o = ctx.createOscillator(); o.type = i === 3 ? "triangle" : "sine"; o.frequency.value = f; o.detune.value = (i - 1.5) * 4;
      const v = ctx.createGain(); v.gain.value = g;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + i * 0.031; const lg = ctx.createGain(); lg.gain.value = g * 0.45;
      lfo.connect(lg); lg.connect(v.gain); o.connect(v); v.connect(lp); o.start(); lfo.start();
    });
    // still water: brown noise through a slowly moving band-pass
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 520; bp.Q.value = 0.7;
    const nl = ctx.createOscillator(); nl.frequency.value = 0.07; const nlg = ctx.createGain(); nlg.gain.value = 180; nl.connect(nlg); nlg.connect(bp.frequency); nl.start();
    const ng = ctx.createGain(); ng.gain.value = 0.11; n.connect(bp); bp.connect(ng); ng.connect(master); n.start();
    // now and then a glass note from the cube, through a long echo
    const dl = ctx.createDelay(2); dl.delayTime.value = 0.42; const fb = ctx.createGain(); fb.gain.value = 0.42; const wet = ctx.createGain(); wet.gain.value = 0.5;
    dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(master);
    const notes = [987.77, 1318.51, 1479.98, 1975.53, 1174.66];
    const ping = () => {
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = notes[(Math.random() * notes.length) | 0];
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.022, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      o.connect(g); g.connect(master); g.connect(dl); o.start(t); o.stop(t + 2.8);
      pinger = setTimeout(ping, 5200 + Math.random() * 6500);
    };
    pinger = setTimeout(ping, 1800);
  }
  ctx.resume();
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(0.85, ctx.currentTime, 0.6);
  return true;
}
function stopSound() {
  if (!ctx) return;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
  setTimeout(() => { if (master.gain.value < 0.02) ctx.suspend(); }, 1400);
}

function bar() {
  const snd = $("#obSound"), cue = $("#obScroll");
  snd?.addEventListener("click", () => {
    const on = snd.getAttribute("aria-pressed") !== "true";
    if (on && !startSound()) return;
    if (!on) stopSound();
    snd.setAttribute("aria-pressed", String(on));
    root.classList.toggle("ob-sound", on);
  });
  // the studio pages scroll their reading column on desktop, every other page scrolls the window
  const col = document.querySelector(".studio .col");
  const box = () => (col && col.scrollHeight > col.clientHeight + 4 && getComputedStyle(col).position === "fixed" ? col : null);
  cue?.addEventListener("click", (e) => {
    e.preventDefault();
    const c = box();
    const step = document.querySelector("[data-chapters]") ? innerHeight : (c ? c.clientHeight : innerHeight) * 0.85;
    (c || window).scrollBy({ top: step, behavior: calm ? "auto" : "smooth" });
  });
  // the cue fades once the page is read to its end; the header takes a glass back once the page moves
  let raf = 0;
  const on = () => {
    raf = 0;
    const c = box();
    const y = c ? c.scrollTop : scrollY, end = (c ? c.scrollHeight - c.clientHeight : document.documentElement.scrollHeight - innerHeight) - 40;
    root.classList.toggle("ob-end", end > 0 && y >= end);
    root.classList.toggle("ob-scrolled", y > 8);
  };
  const later = () => { if (!raf) raf = requestAnimationFrame(on); };
  addEventListener("scroll", later, { passive: true });
  col?.addEventListener("scroll", later, { passive: true });
  addEventListener("resize", later);
  on(); setTimeout(on, 1500);
}

function init() { loader(); bar(); }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
