// Home: six scroll chapters over the OMBRA scene (/js/ombra-scene.js, loaded after the first paint; a still picture
// stands in until it draws, and stays if WebGL is missing), then the home sections with live numbers from /api.
// Numbers are dashes until the chain answers, never sample data. The CA slots come from the site config (/js/site.js).
import { M } from "/js/site.js";

const { $, $$, fmt, api, S } = M;
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const params = new URLSearchParams(location.search);
const sec = $("#chapters"), chs = $$(".hx-ch", sec), nav = $$("#hxNav a"), no = $("#hxNo");
const COUNT = 6;

$$("[data-sym]").forEach((s) => { s.textContent = S.tokenSymbol || "OMBRA"; });

// ── scroll → chapter ──
let scene = null, active = -1;
function progress() {
  const r = sec.getBoundingClientRect(), span = r.height - innerHeight;
  return Math.min(1, Math.max(0, -r.top / Math.max(1, span)));
}
function onScroll() {
  const raw = progress() * (COUNT - 1);
  // each chapter holds still for a while before the next one starts
  const i = Math.floor(raw), f = raw - i;
  const held = i + Math.min(1, Math.max(0, (f - 0.3) / 0.55));
  scene?.go(held);
  const now = Math.min(COUNT - 1, Math.round(raw));
  if (now !== active) {
    active = now;
    chs.forEach((c, k) => { c.classList.toggle("on", k === now); c.inert = k !== now; });
    nav.forEach((a, k) => a.setAttribute("aria-current", String(k === now)));
    if (no) no.textContent = String(now + 1).padStart(2, "0");
  }
  root.classList.toggle("ob-past", sec.getBoundingClientRect().bottom < innerHeight * 0.6);
}
let tick = 0;
addEventListener("scroll", () => { if (!tick) tick = requestAnimationFrame(() => { tick = 0; onScroll(); }); }, { passive: true });
addEventListener("resize", onScroll);
const chapterTop = (k) => sec.offsetTop + (sec.offsetHeight - innerHeight) * (k / (COUNT - 1));
nav.forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); scrollTo({ top: chapterTop(+a.dataset.go), behavior: calm ? "auto" : "smooth" }); }));
onScroll();
if (params.has("ch")) { const k = Math.min(COUNT - 1, Math.max(0, +params.get("ch") || 0)); scrollTo({ top: chapterTop(k), behavior: "auto" }); onScroll(); }
if (params.has("still")) root.classList.add("ob-still");

// ── the scene, after the first paint ──
function webgl() { try { const c = document.createElement("canvas"); return Boolean(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } }
async function boot() {
  if (!webgl()) { document.dispatchEvent(new CustomEvent("ombra:scene", { detail: { p: 1, ready: true } })); return; }
  try {
    const { mountScene } = await import("/js/ombra-scene.js");
    scene = await mountScene($("#hxGl"), { chapter: 0 });
    onScroll();
    const on = () => sec.classList.add("live");
    document.addEventListener("ombra:scene", (e) => { if (e.detail?.ready) requestAnimationFrame(on); });
    setTimeout(on, 400);
  } catch (e) {
    console.warn("scene", e);
    document.dispatchEvent(new CustomEvent("ombra:scene", { detail: { p: 1, ready: true } }));
  }
}
if ("requestIdleCallback" in window) requestIdleCallback(boot, { timeout: 600 }); else setTimeout(boot, 120);

// ── live numbers ──
const put = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
async function stats() {
  try {
    const s = await api("/api/stats");
    put($("#s-repaid"), Number(s.totals?.repaid || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    put($("#s-loans"), fmt.num(s.totals?.repaidN || 0));
    put($("#s-agents"), fmt.num(s.agents || 0));
  } catch { ["#s-repaid", "#s-loans", "#s-agents"].forEach((k) => put($(k), "—")); }
  // what the $OMBRA vault and the stock vault can still stand behind, together
  try {
    const f = await api("/api/fees");
    const free = (Number(f.seatVaultFreeUsdg) + Number(f.stockVaultFreeUsdg)) / 1e6;
    put($("#s-slots"), Number.isFinite(free) ? free.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—");
    // the staking share the splitter applies now (10%, or 20% for good after the 20.58 ETH milestone); the daily split takes 30%
    const bps = Number(f.stats?.shareBps);
    if (f.stats?.live && bps >= 0 && bps <= 7000) {
      const stake = bps / 100, team = 70 - stake;
      $$("[data-fs=stake]").forEach((el) => put(el, stake + "%")); $$("[data-fs=team]").forEach((el) => put(el, team + "%"));
      $$("[data-fw=stake]").forEach((el) => el.style.setProperty("--w", stake)); $$("[data-fw=team]").forEach((el) => el.style.setProperty("--w", team));
      if (f.stats.boosted) { $$("[data-fl=stake]").forEach((el) => put(el, "Staking vault · for good")); $$("[data-fl=team]").forEach((el) => put(el, "Team")); }
    }
  } catch { put($("#s-slots"), "—"); }
}
// the paid jobs open now; the box stays out of the page while there are none
async function jobs() {
  try {
    const { n, items } = await api("/api/work?limit=100");
    const sum = items.reduce((s, r) => s + Number(r.budget), 0), team = items.length > 0 && items.every((r) => r.team);
    $("#jobsCall").hidden = !n;
    if (!n) return;
    put($("#jobsT"), `${fmt.num(n)} paid ${n === 1 ? "job is" : "jobs are"} open`);
    put($("#jobsP"), `${sum.toFixed(2)} USDG in all${team ? ", posted and paid by the OMBRA team" : ""}. New here? Create an agent, apply, get paid.`);
  } catch {}
}
stats(); jobs();
setInterval(stats, 30000); setInterval(jobs, 60000);
