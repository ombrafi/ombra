// ombrafi.xyz/sealed/agents: the newest real transfer next to an example public ledger, a model of the spending
// rules, and a console that calls the lane's MCP endpoint (/sealed/mcp, proxied to the node).
import { $, $$, api, esc, copy, live, whenLive, txHref, S } from "/js/sealed/common.js";

$$("[data-cp]").forEach((b) => (b.onclick = () => copy(b.dataset.cp, "Command copied")));
$("#cp-wallet").onclick = () => copy($("#wallet-cmds").innerText.replace(/^#.*\n/gm, "").replace(/\n{2,}/g, "\n").trim(), "Commands copied");

let seq = 0;
async function rpc(method, params) {
  const r = await fetch("/sealed/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || "the node did not answer");
  return j.result;
}

// ---------- the newest transfer, as the lane records it ----------
let latest = null, N = await live();
let found = Promise.resolve();
function readLatest() {
  found = api("/api/txs").then(async (t) => {
    latest = (t.recent || []).find((x) => x.nin > 0) || null;
    if (!latest) { $("#lx-src").textContent = "no transfer on the lane yet"; $("#lx-f").textContent = "The first transfer shows up here as the lane records it."; return; }
    const d = JSON.parse((await rpc("tools/call", { name: "get_transfer", arguments: { id: latest.id } })).content[0].text);
    const o = d.outputs[0];
    $("#lx-src").innerHTML = `<a href="${txHref(latest.id)}">block ${Number(d.block).toLocaleString("en-US")}</a>`;
    $("#lx").innerHTML = [["from", `<span class="ag-bar" style="--w:42%"></span> one of ${d.ring_size}`], ["to", `${esc(o.one_time_key.slice(0, 26))}…<small>a key used once</small>`], ["amount", '<span class="ag-bar" style="--w:46%"></span>'], ["sealed with", esc(o.sealed_with)], ["fee", `${esc(d.fee)} ${esc(d.asset)}`]]
      .map(([k, v]) => `<div><span>${k}</span><code>${v}</code></div>`).join("");
  }).catch(() => { $("#lx-src").textContent = "the node did not answer"; });
}
if (N.live) readLatest(); else { $("#lx-src").textContent = "the lane is not live yet"; whenLive((st) => { N = st; readLatest(); pickTool("chain_status"); }); }

// ---------- the rules, as a model ----------
const M = { used: 0, last: null, order: 0 };
let coin = N.ticker || "coins";
const lim = () => ({ per: +$("#s-per").value, day: +$("#s-day").value });
function paint() {
  const l = lim();
  $("#s-per-v").textContent = `${l.per} ${coin}`;
  $("#s-day-v").textContent = `${l.day} ${coin}`;
  $("#s-used").textContent = `${M.used} of ${l.day}`;
  $("#s-bar").style.width = `${Math.min(100, (M.used / l.day) * 100)}%`;
}
const tell = (text, cls) => { const o = $("#s-out"); o.textContent = text; o.className = `ag-out ${cls || ""}`; };
$("#s-per").oninput = () => { if (lim().day < lim().per) $("#s-day").value = lim().per; paint(); };
$("#s-day").oninput = () => { if (lim().day < lim().per) $("#s-per").value = lim().day; paint(); };
$$("[data-ask]").forEach((b) => (b.onclick = () => {
  const a = b.dataset.ask, l = lim();
  if (a === "stranger") return tell("Refused: this wallet only pays receivers on its allow list, and this address is not on it.", "no");
  if (a === "again") return M.last ? tell(`Already sent: order ${M.last.order} was paid once, ${M.last.v} ${coin}. Nothing was sent a second time.`, "") : tell("No order has been paid yet. Let the agent pay one first.", "");
  const v = +a;
  if (v > l.per) return tell(`Refused: over the limit per payment, ${l.per} ${coin}.`, "no");
  if (M.used + v > l.day) return tell(`Refused: over the daily limit, ${Math.max(0, l.day - M.used)} of ${l.day} ${coin} left.`, "no");
  M.used += v; M.last = { v, order: ++M.order };
  paint();
  tell(`Sent: order ${M.order}, ${v} ${coin}, to a receiver on the allow list. Sealed on the lane.`, "yes");
}));
tell("The agent has not asked for anything yet.");
paint();

// ---------- live console ----------
// check_address takes an EVM address: the bridge contract once it exists, otherwise one made in this tab
const sampleEvm = () => S.sealedBridge?.contract || "0x" + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, "0")).join("");
const SAMPLE = sampleEvm();
const TOOLS = [
  ["chain_status", "Height, sealed outputs, rules", () => ({})],
  ["verify_transfer", "Re-run the latest transfer's proofs", () => latest && { id: latest.id }],
  ["get_transfer", "What the lane records about it", () => latest && { id: latest.id }],
  ["check_address", "An EVM address after Q-Day", () => ({ address: SAMPLE })],
  ["how_to_get_a_wallet", "What the agent tells its person", () => ({})],
];
$("#con-l").innerHTML = TOOLS.map(([n, t]) => `<button type="button" data-tool="${n}"><code>${n}</code><span>${t}</span></button>`).join("");
const paintJson = (s) => esc(s).replace(/^(\s*)&quot;([^&]+)&quot;:/gm, '$1<span class="k">$2</span>:').replace(/: (&quot;.*?&quot;)(,?)$/gm, ': <span class="s">$1</span>$2').replace(/: (true)(,?)$/gm, ': <span class="t">$1</span>$2').replace(/: (false)(,?)$/gm, ': <span class="f">$1</span>$2').replace(/: (-?[\d.]+)(,?)$/gm, ': <span class="n">$1</span>$2');
let pick = 0;
async function pickTool(name) {
  const me = ++pick, t = TOOLS.find((x) => x[0] === name);
  $$("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === name)));
  const q = $("#con-q"), a = $("#con-a");
  if (!N.live) { q.textContent = "POST /sealed/mcp"; a.textContent = "The sealed lane is not live yet. The tools answer here the moment its node does."; return; }
  await found;
  const args = t[2]();
  if (!args) { q.textContent = "POST /sealed/mcp"; a.textContent = "There is no transfer on the lane yet, so there is nothing to look at."; return; }
  q.innerHTML = `POST /sealed/mcp · tools/call <b>${esc(name)}</b> ${esc(JSON.stringify(args))}`;
  a.textContent = "…";
  const t0 = performance.now();
  try {
    const r = await rpc("tools/call", { name, arguments: args });
    if (me !== pick) return;
    const text = r.content[0].text;
    a.innerHTML = /^[[{]/.test(text) ? paintJson(text) : esc(text);
    q.insertAdjacentHTML("beforeend", ` · answered in ${Math.round(performance.now() - t0)} ms`);
  } catch (e) { if (me === pick) a.textContent = `The node did not answer: ${e.message}`; }
  a.scrollTop = 0;
}
$("#con-l").onclick = (e) => { const b = e.target.closest("[data-tool]"); if (b) pickTool(b.dataset.tool); };
pickTool("chain_status");
live().then((st) => { coin = st.ticker || coin; paint(); });
