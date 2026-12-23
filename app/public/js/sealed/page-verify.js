// ombrafi.xyz/sealed/verify: every claim next to the place it can be checked. Live numbers come from the node through
// /sealed/live and the API, every 20 seconds; the contract and the repository come from the site config.
import { $, api, esc, num, copy, live, whenLive, txHref, S } from "/js/sealed/common.js";

const EXPLORER = "https://robinhoodchain.blockscout.com";
const set = (sel, text, cls) => { const el = $(sel); if (!el) return; el.textContent = text; if (cls !== undefined) el.className = cls; };
let lastRead = 0, failing = false;

function paintStatus(st) {
  const p = st.params || {};
  set("#lv-height", `block ${num(st.height)}`);
  set("#lv-chain", `${(Number(st.avgBlockTime) || p.targetBlockTime || 30).toFixed(0)} s blocks on average · ${num(st.transfers)} private transfer${Number(st.transfers) === 1 ? "" : "s"} so far`);
  const share = st.outputs ? Math.round((st.quantumOutputs / st.outputs) * 1000) / 10 : 0;
  set("#lv-sealed", `${num(st.quantumOutputs)} of ${num(st.outputs)}`);
  set("#lv-sealed-sub", `${share}% of all outputs carry an ML-KEM-768 capsule; amounts are hidden in every one`);
  if (st.genesisTime) {
    const d = new Date(st.genesisTime * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    set("#pv-genesis", `Block 0 of ${st.network || "this network"} was made on ${d}. No balance or history from any other chain is carried over, and a node refuses a data folder that comes from another genesis.`);
  }
  $("#pv-params").innerHTML = [
    ["Receivers", `${p.kem || "ML-KEM-768"} capsules`], ["Senders", `ring of ${p.ringSize || 16} (MLSAG)`], ["Amounts", "Pedersen commitments + range proofs"],
    ["Proof of work", `${p.pow || "Argon2id"}, ${Math.round((p.argonMemoryKiB || 2048) / 1024)} MiB`], ["Trusted setup", String(p.trustedSetup ?? "none")],
    ["Block time", `target ${p.targetBlockTime || 30} s · now ${(Number(st.avgBlockTime) || 0).toFixed(1)} s`],
  ].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
}
const u = (v, d, k = 2) => { const x = BigInt(v ?? 0), one = 10n ** BigInt(d), fr = (x % one).toString().padStart(d, "0").slice(0, k).replace(/0+$/, ""); return (x / one).toLocaleString("en-US") + (fr ? "." + fr : ""); };
function paintBridge(b) {
  if (!b?.tokens?.length) return;
  set("#lv-bridge-t", b.paused ? "Paused" : "Open", b.paused ? "warn" : "ok");
  set("#lv-bridge-sub", `${b.tokens.map((t) => `${u(t.locked, t.decimals)} ${t.symbol}`).join(" and ")} locked on Robinhood Chain · contract ${b.contract.slice(0, 6)}…${b.contract.slice(-4)}`);
}
// the bridge contract, once the deploy has written it to the site config
const BR = S.sealedBridge?.contract;
if (BR) {
  set("#lv-bridge-t", "Deployed", "ok");
  set("#lv-bridge-sub", `On Robinhood Chain at ${BR.slice(0, 6)}…${BR.slice(-4)}.`);
  $("#pv-bridge").innerHTML = `Its address is <button class="ac sl-linkbtn" data-copy="${esc(BR)}" title="Copy the address">${esc(BR)}</button>.`;
  $("#pv-bridge-go").innerHTML = `<a class="ac" href="${EXPLORER}/address/${esc(BR)}?tab=contract" target="_blank" rel="noopener">Source on Blockscout</a><a class="ac" href="/sealed/bridge">The bridge</a>`;
}

async function read() {
  const lv = await live(true);
  if (!lv.live) { failing = true; tick(); return; }
  paintStatus(lv);
  const tx = await api("/api/txs").catch(() => null);
  const recent = tx ? (tx.recent || []).find((t) => t.nin > 0) : null;
  if (recent) { const a = $("#pv-tx"); a.href = txHref(recent.id); a.textContent = "Verify the latest transfer"; }
  if (lv.multiAsset) api("/api/bridge").then(paintBridge, () => {});
  failing = false; lastRead = Date.now();
  tick();
}
function tick() {
  const dot = $("#lv-dot");
  if (failing && !lastRead) { set("#lv-age", "The node is not live yet"); dot.className = "dot off"; return; }
  const s = Math.max(0, Math.round((Date.now() - lastRead) / 1000));
  set("#lv-age", failing ? "The node stopped answering" : `Live · read ${s < 2 ? "just now" : `${s} s ago`}`);
  dot.className = failing ? "dot off" : "dot";
}
read();
setInterval(read, 20000);
setInterval(tick, 1000);
whenLive(() => {});

// the $OMBRA contract, once it is set
if (S.ca && /^0x[0-9a-fA-F]{40}$/.test(S.ca)) {
  set("#lv-token", `${S.ca.slice(0, 6)}…${S.ca.slice(-4)}`, "ok");
  set("#lv-token-sub", "The official $OMBRA contract on Robinhood Chain.");
  set("#lv-token-go", "Open on Blockscout");
  $("#lv-token-link").href = `${EXPLORER}/token/${S.ca}`;
  $("#pv-ca").innerHTML = `The official contract is <button class="ac sl-linkbtn" data-copy="${esc(S.ca)}" title="Copy the address">${esc(S.ca)}</button>. Any other address is fake.`;
}
if (S.github) $("#pv-code-go").innerHTML = `<a class="ac" href="${esc(S.github)}" target="_blank" rel="noopener">${esc(S.github.replace(/^https?:\/\//, ""))}</a>`;
$("#copy-run").onclick = () => copy($("#run-cmds").innerText.replace(/^#.*\n/gm, "").trim(), "Commands copied");
