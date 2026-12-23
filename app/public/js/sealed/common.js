// The sealed lane on ombrafi.xyz/sealed: shared helpers for every sealed page. The site's own header, footer and
// helpers come from /js/site.js; this adds the lane bar, the node API (proxied by the app at /sealed/api/*), the live
// state and the block feed.
//
// The pages never call the node blindly. /sealed/live always answers 200 ({ live, ...status }); only when it says the
// node is up do the pages read the API and open the event stream. A node that is down is a calm note, not an error.
import { M } from "/js/site.js";

export const { $, $$, esc, toast, copy } = M;
export const S = window.SITE || {};
export const BASE = "/sealed";

// ---------- the node API ----------
export async function api(path, opts = {}) {
  const r = await fetch(BASE + path, { ...opts, headers: { "content-type": "application/json", ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, offline: j.live === false });
  return j;
}

// ---------- formatting ----------
export const COIN = 100000000n;
export function coin(atomic, digits = 4) {
  const v = BigInt(atomic ?? 0), frac = (v % COIN).toString().padStart(8, "0").slice(0, digits).replace(/0+$/, "");
  return (v / COIN).toLocaleString("en-US") + (frac ? "." + frac : "");
}
/** Any amount in its asset's own decimals (8 for tOMBRA, 5 for OMBRA on Mainnet Beta, 6 for USDG). */
export function units(atomic, decimals = 8, digits = decimals) {
  const v = BigInt(atomic ?? 0), one = 10n ** BigInt(decimals);
  const frac = (v % one).toString().padStart(decimals, "0").slice(0, digits).replace(/0+$/, "");
  return (v / one).toLocaleString("en-US") + (frac ? "." + frac : "");
}
export const num = (n) => (n == null || n === "" ? "—" : Number(n).toLocaleString("en-US"));
export const short = (h, a = 8, b = 6) => (h && h.length > a + b + 1 ? `${h.slice(0, a)}…${h.slice(-b)}` : h || "");
export function ago(t) {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - t);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
export function hashrate(h) {
  if (h == null) return "—";
  if (h >= 1e6) return (h / 1e6).toFixed(2) + " MH/s";
  if (h >= 1e3) return (h / 1e3).toFixed(2) + " kH/s";
  return Number(h).toFixed(0) + " H/s";
}
export const utc = (t) => new Date(t * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
export const blockHref = (k) => `${BASE}/block/${k}`;
export const txHref = (id) => `${BASE}/tx/${id}`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- live state ----------
// { live, network, profile, ticker, multiAsset, height, ... } shaped with the labels the pages use
function shape(s) {
  const assets = s.assets || [{ id: 0, ticker: "tOMBRA", decimals: 8 }];
  const beta = !!s.multiAsset;
  return { ...s, live: !!s.live, beta, label: beta ? "Mainnet Beta" : "testnet", ticker: s.ticker || assets[0].ticker, dec: assets[0].decimals ?? 8, assets, faucetOn: !!s.faucet };
}
let liveP = null;
export function live(fresh = false) {
  if (!liveP || fresh) liveP = fetch(BASE + "/live", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ live: false })).then(shape);
  return liveP;
}
export const net = () => live();

/** Runs fn(state) once the node is up: at once when it already is, otherwise when a later check finds it up. */
const waiting = new Set();
let polling = 0;
export function whenLive(fn) {
  live().then((st) => {
    if (st.live) return fn(st);
    waiting.add(fn);
    if (!polling) polling = setInterval(async () => {
      const s = await live(true);
      paintPill(s);
      if (!s.live) return;
      clearInterval(polling); polling = 0;
      for (const f of [...waiting]) { waiting.delete(f); try { f(s); } catch (e) { console.warn(e); } }
    }, 20000);
  });
}

// ---------- the block feed (server-sent events, with polling when the stream drops) ----------
const subs = new Set();
let es = null, lastStats = null, fallback = 0;
export function onChain(fn) {
  subs.add(fn);
  if (lastStats) fn({ type: "stats", stats: lastStats });
  whenLive(startFeed);
  return () => subs.delete(fn);
}
function emit(ev) {
  if (ev.stats) { lastStats = ev.stats; paintPill({ live: true, ...ev.stats }); }
  subs.forEach((f) => { try { f(ev); } catch (e) { console.warn(e); } });
}
function startFeed() {
  if (es || !("EventSource" in window)) return pollFeed();
  es = new EventSource(BASE + "/api/events");
  es.addEventListener("hello", (m) => emit({ type: "stats", stats: JSON.parse(m.data) }));
  for (const t of ["block", "rollback", "mempool"]) es.addEventListener(t, (m) => emit(JSON.parse(m.data)));
  // a dropped stream is not retried blindly (a node that went down answers 503): fall back to the quiet check
  es.onerror = () => { es.close(); es = null; pollFeed(); };
}
function pollFeed() {
  if (fallback) return;
  fallback = setInterval(async () => {
    const s = await live(true);
    paintPill(s);
    if (!s.live) return;
    emit({ type: "stats", stats: s });
    clearInterval(fallback); fallback = 0;
    startFeed();
  }, 15000);
}

// ---------- the lane bar under the site header ----------
const LINKS = [["/sealed", "Overview"], ["/sealed/wallet", "Wallet"], ["/sealed/explorer", "Explorer"], ["/sealed/bridge", "Bridge"],
  ["/sealed/mine", "Mine"], ["/sealed/qday", "Q-Day"], ["/sealed/verify", "Verify"], ["/sealed/agents", "Agents"], ["/sealed/docs", "Docs"]];
function laneBar() {
  const el = document.getElementById("slNav");
  if (!el) return;
  const here = location.pathname.replace(/\/$/, "") || "/";
  const on = (h) => here === h || (h === "/sealed/explorer" && /^\/sealed\/(block|tx)\//.test(here));
  el.innerHTML = `<div class="wrap">
    <a class="sl-k" href="/sealed"><i></i>Sealed lane</a>
    <div class="sl-links">${LINKS.map(([h, t]) => `<a href="${h}"${on(h) ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</div>
    <span class="sl-live" id="slLive" role="status"><i></i><span class="t">Reading the lane</span></span>
  </div>`;
  el.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest", inline: "center" });
}
function paintPill(st) {
  const p = document.getElementById("slLive");
  if (!p) return;
  p.classList.toggle("on", !!st.live);
  p.innerHTML = st.live
    ? `<i></i><span class="t">${esc(st.multiAsset ? "Mainnet Beta" : "Testnet")}</span><b>#${num(st.height)}</b>`
    : `<i></i><span class="t">Not live yet</span>`;
  p.title = st.live ? `Sealed lane ${st.multiAsset ? "Mainnet Beta" : "testnet"}, block ${num(st.height)}` : "The sealed lane's node is not live yet";
}

/** The calm note a page shows while the node is not live. */
export function offNote(text = "The pages are ready; numbers and actions appear here the moment the node answers.") {
  return `<div class="card sl-off" role="status"><i></i><b>The sealed lane is not live yet</b><span>${esc(text)}</span></div>`;
}

laneBar();
live().then((st) => {
  paintPill(st);
  document.documentElement.dataset.net = st.beta ? "beta" : "testnet";
  if (!st.live) whenLive(() => {}); // keeps checking, so the pill turns live without a reload
});

// eye button on every password field a page draws (forms are built on the fly)
const EYE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 8S4.2 3.5 8 3.5 14.2 8 14.2 8 11.8 12.5 8 12.5 1.8 8 1.8 8z"/><circle cx="8" cy="8" r="2"/></svg>';
export function eyes(root = document) {
  root.querySelectorAll("input[type=password]:not([data-eye])").forEach((inp) => {
    inp.dataset.eye = "1";
    const wrap = document.createElement("span");
    wrap.className = "sl-pw";
    inp.parentNode.insertBefore(wrap, inp);
    wrap.append(inp);
    const b = document.createElement("button");
    b.type = "button"; b.innerHTML = EYE; b.setAttribute("aria-label", "Show password");
    b.onclick = () => { const show = inp.type === "password"; inp.type = show ? "text" : "password"; b.classList.toggle("on", show); b.setAttribute("aria-label", show ? "Hide password" : "Show password"); inp.focus(); };
    wrap.append(b);
  });
}
