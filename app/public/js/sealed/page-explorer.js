// ombrafi.xyz/sealed/explorer, /sealed/block/<height|id> and /sealed/tx/<id>: the sealed lane's blocks and transfers,
// with every proof re-checked in the browser on request.
import { $, api, esc, num, coin, units, short, ago, hashrate, onChain, live, whenLive, offNote, utc, blockHref, txHref } from "/js/sealed/common.js";

const view = $("#view");
const path = location.pathname.replace(/\/$/, "");
let N = await live();

const head = (eyebrow, title, lede) => {
  $("#xEye").textContent = eyebrow;
  $("#xTitle").innerHTML = title;
  $("#xLede").innerHTML = lede || "";
  $("#xLede").hidden = !lede;
};
function bindSearch() {
  const f = $("#sf");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const q = f.q.value.trim(), m = $("#sfmsg");
    if (!q) return;
    m.textContent = ""; m.className = "sl-note";
    if (!N.live) { m.textContent = "The search opens once the node is live."; return; }
    try {
      const r = await api(`/api/search?q=${encodeURIComponent(q)}`);
      if (r.type === "block") location.href = blockHref(r.id);
      else if (r.type === "tx") location.href = txHref(r.id);
      else m.textContent = r.note || "No match.";
    } catch (err) { m.textContent = /nothing matches/.test(err.message) ? "Nothing on the lane matches that." : err.message; m.className = "sl-note err"; }
  };
}

// ---------------- home ----------------
async function home() {
  head(`Sealed lane ${N.live ? N.label : ""} · explorer`, "Blocks without<br><em>a single name.</em>", "Every block, every transfer, every proof. There is no sender, receiver or amount to read here, because the lane never had them in the clear.");
  if (!N.live) {
    view.innerHTML = `${offNote("Blocks and transfers appear here, newest first, the moment the node answers.")}
      <div class="sl-stats six sl-gap">${["Height", "Avg block", "Hashrate", "Outputs", "Quantum outputs", "Key images"].map((k) => `<div class="stat"><div class="k">${k}</div><div class="v">—</div></div>`).join("")}</div>`;
    whenLive(() => location.reload());
    return;
  }
  view.innerHTML = `
    <div class="sl-stats six" id="minis"></div>
    <div class="ex-cols sl-gap">
      <section class="card"><div class="sl-feed-h"><h3>Latest blocks</h3><span class="sl-k2" id="tipinfo"></span></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Height</th><th>Block</th><th>Age</th><th class="r">Txs</th><th class="r">Size</th><th class="r">Reward</th></tr></thead><tbody id="blocks"></tbody></table></div>
        <div class="ex-pager"><button class="btn sm" id="more" type="button">Older blocks</button><span class="sl-k2">live</span></div></section>
      <section class="card"><div class="sl-feed-h"><h3>Private transfers</h3><span class="sl-k2">mempool + confirmed</span></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Transfer</th><th>Where</th><th class="r">In / out</th><th class="r">Fee</th></tr></thead><tbody id="txs"></tbody></table></div></section>
    </div>`;
  let oldest = null;
  const row = (b, isNew) => `<tr class="${isNew ? "new" : ""}"><td class="mono"><a href="${blockHref(b.height)}">${num(b.height)}</a></td><td class="mono"><a href="${blockHref(b.id)}">${short(b.id, 10, 6)}</a></td><td>${ago(b.time)}</td><td class="r num">${b.ntx}</td><td class="r num">${(b.size / 1000).toFixed(1)} kB</td><td class="r num">${units(BigInt(b.reward) + BigInt(b.fees), N.dec, 2)}</td></tr>`;
  async function loadBlocks(before, append, fresh) {
    const r = await api(`/api/blocks?limit=15${before != null ? `&before=${before}` : ""}`);
    const html = r.blocks.map((b, i) => row(b, fresh && i === 0)).join("");
    $("#blocks").innerHTML = append ? $("#blocks").innerHTML + html : html;
    oldest = r.blocks.at(-1)?.height;
    $("#more").hidden = !(oldest > 0);
  }
  async function loadTxs() {
    const r = await api("/api/txs?limit=14");
    const all = [...r.mempool.map((t) => ({ ...t, where: `<span class="sl-tag live">pending</span>` })), ...r.recent.map((t) => ({ ...t, where: `<a href="${blockHref(t.height)}">#${num(t.height)}</a>` }))];
    $("#txs").innerHTML = all.length ? all.map((t) => `<tr><td class="mono"><a href="${txHref(t.id)}">${short(t.id, 10, 6)}</a> ${t.quantum ? '<span class="sl-tag q">q</span>' : ""}</td><td>${t.where}</td><td class="r num">${t.nin} / ${t.nout}</td><td class="r num">${units(t.fee, N.dec, 5)}</td></tr>`).join("")
      : `<tr><td colspan="4"><div class="sl-empty">No private transfers yet. Rings need 16 mature outputs; then ${N.beta ? "the bridge" : "the faucet"} and wallets start moving coins.</div></td></tr>`;
  }
  function minis(st) {
    $("#minis").innerHTML = [
      ["Height", num(st.height), "blocks sealed"], ["Avg block", st.avgBlockTime ? Number(st.avgBlockTime).toFixed(1) + " s" : "—", "target 30 s"], ["Hashrate", hashrate(st.hashrate), "Argon2id"],
      ["Outputs", num(st.outputs), "one-time keys"], ["Quantum outputs", num(st.quantumOutputs), "ML-KEM-768"], ["Key images", num(st.keyImages), "spends recorded"],
    ].map(([k, v, s]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("");
    $("#tipinfo").textContent = `difficulty ${num(st.difficulty)}`;
  }
  $("#more").onclick = () => loadBlocks(oldest - 1, true);
  minis(N);
  await Promise.all([loadBlocks(), loadTxs()]);
  onChain((ev) => {
    if (ev.stats) minis(ev.stats);
    if (ev.type === "block" || ev.type === "rollback") { loadBlocks(null, false, true); loadTxs(); }
    if (ev.type === "mempool") loadTxs();
  });
}

const notFound = (what, msg) => {
  head("Sealed lane · explorer", `${what}<br><em>not found.</em>`, esc(msg));
  view.innerHTML = `<div class="btns"><a class="btn" href="/sealed/explorer">Back to the explorer</a></div>`;
};

// ---------------- block ----------------
async function block(id) {
  let b;
  try { b = await api(`/api/block/${id}`); } catch (e) { return notFound("Block", e.message); }
  const h = b.header;
  let note = "";
  if (b.height === 0) { try { const L = await import("/js/sealed/vendor/ombra.js"); if (N.network) L.useNetwork(N.network); note = L.PARAMS.genesisNote || ""; } catch {} }
  head(`Sealed lane ${N.label} · block`, `Block<br><em>#${num(b.height)}</em>`, `${b.ntx} transaction${b.ntx === 1 ? "" : "s"} · sealed ${ago(b.time)} · ${num(b.confirmations)} confirmation${Number(b.confirmations) === 1 ? "" : "s"}`);
  view.innerHTML = `
    <div class="ex-nav">${b.height > 0 ? `<a class="btn sm" href="${blockHref(b.height - 1)}">Block ${num(b.height - 1)}</a>` : ""}${b.next ? `<a class="btn sm" href="${blockHref(b.height + 1)}">Block ${num(b.height + 1)}</a>` : ""}<a class="btn sm ghost" href="/sealed/explorer">All blocks</a></div>
    <div class="sl-2 wide-l sl-gap">
      <section class="card sl-panel"><h3>Header</h3><dl class="sl-dl">
        <dt>Block id</dt><dd>${esc(b.id)}</dd>
        <dt>Previous</dt><dd>${b.height > 0 ? `<a class="ac" href="${blockHref(esc(b.prev))}">${esc(b.prev)}</a>` : "none · genesis"}</dd>
        <dt>Time</dt><dd>${utc(b.time)}</dd>
        <dt>Difficulty</dt><dd>${num(b.diff)}</dd>
        <dt>Argon2id hash</dt><dd>${esc(b.pow)}</dd>
        <dt>Nonce</dt><dd>${num(h.nonce)}</dd>
        <dt>Merkle root</dt><dd>${esc(h.root)}</dd>
        <dt>Size</dt><dd>${num(b.size)} bytes</dd>
        <dt>Cumulative work</dt><dd>${num(b.work)}</dd>
      </dl></section>
      <section class="card sl-panel"><h3>Paid in this block</h3><dl class="sl-dl">
        <dt>${N.beta ? "Mining fund" : "Reward"}</dt><dd>${units(b.reward, N.dec)} ${esc(N.ticker)}</dd>
        <dt>Fees</dt><dd>${units(b.fees, N.dec)} ${esc(N.ticker)}</dd>
        <dt>Paid to</dt><dd class="sl-sealed">a one-time key</dd>
      </dl>${note ? `<p class="sl-note">Committed in the genesis root: “${esc(note)}”</p>` : ""}</section>
    </div>
    <section class="card sl-gap" style="padding:18px 18px 8px"><div class="sl-feed-h"><h3>Transactions</h3><span class="sl-k2">${b.txs.length}</span></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Transaction</th><th>Kind</th><th class="r">In / out</th><th class="r">Fee</th></tr></thead><tbody>
      ${b.txs.length ? b.txs.map((t) => `<tr><td class="mono"><a href="${txHref(t.id)}">${short(t.id, 14, 8)}</a></td><td><span class="sl-tag">${t.coinbase ? (b.height === 0 ? "reserve" : "coinbase") : "private"}</span>${t.ticker && t.asset ? ` <span class="sl-tag live">${esc(t.ticker)}</span>` : ""} ${t.quantum ? '<span class="sl-tag q">ML-KEM</span>' : ""}</td><td class="r num">${t.nin} / ${t.nout}</td><td class="r num">${t.asset ? "paid in " + esc(t.ticker) : units(t.fee, N.dec, 6)}</td></tr>`).join("")
        : `<tr><td colspan="4"><div class="sl-empty">Genesis carries no transactions, only the note committed in its root.</div></td></tr>`}
      </tbody></table></div></section>`;
}

// ---------------- tx ----------------
async function tx(id) {
  let d;
  try { d = await api(`/api/tx/${id}`); } catch (e) { return notFound("Transfer", e.message); }
  const t = d.tx;
  const AS = d.assets || [{ id: 0, ticker: "tOMBRA", decimals: 8 }];
  const aOf = (k) => AS.find((a) => a.id === (k ?? 0)) || AS[0];
  const fmtA = (v, k) => units(v ?? 0, aOf(k).decimals);
  const multiA = AS.length > 1;
  const where = d.inMempool ? `pending in the mempool` : `in block <a class="ac" href="${blockHref(d.block.height)}">#${num(d.block.height)}</a> · ${num(d.confirmations)} confirmation${Number(d.confirmations) === 1 ? "" : "s"}`;
  const kind = d.coinbase ? (t.cb === 0 ? "Genesis<br><em>reserve.</em>" : "Coinbase<br><em>sealed.</em>") : multiA ? `Private ${esc(aOf(d.asset).ticker)}<br><em>transfer.</em>` : "Private<br><em>transfer.</em>";
  head(`Sealed lane ${N.label} · transfer`, kind, where);
  const ins = t.in.map((inp, k) => `<div class="ex-part"><div class="lbl">Input ${k} · key image</div><div class="ex-hex">${esc(inp.ki)}</div>
      <div class="lbl">Ring of ${inp.ring.length} · global output index</div><div class="ex-ring">${inp.ring.map((g, j) => `<a href="${txHref(d.ring[k][j].txid)}" title="output ${g}">${g}</a>`).join("")}</div>
      <div class="lbl">Pseudo commitment</div><div class="ex-hex dim">${esc(inp.pc)}</div></div>`).join("");
  const outs = t.out.map((o, k) => `<div class="ex-part"><div class="lbl">Output ${k}${d.outputGidx[k] != null ? ` · index ${d.outputGidx[k]}` : ""} ${multiA ? `<span class="sl-tag live">${esc(aOf(o.a).ticker)}</span>` : ""}${o.kem ? '<span class="sl-tag q">ML-KEM-768</span>' : '<span class="sl-tag">classic</span>'}</div>
      <div class="ex-hex">${esc(o.P)}</div>
      <div class="lbl">Commitment</div><div class="ex-hex dim">${esc(o.C)}</div>
      <div class="lbl">${o.kem ? "Capsule" : "Ephemeral key"}</div><div class="ex-hex dim">${o.kem ? `${esc(o.kem.slice(0, 64))}… (${o.kem.length / 2} bytes)` : esc(o.R)}</div>
      <div class="lbl">Amount</div><div class="sl-sealed">${d.coinbase ? `${fmtA(o.amount, o.a)} ${esc(aOf(o.a).ticker)} · ${t.cb === 0 ? "genesis reserve" : (o.a ?? 0) === 0 ? "block reward" : "fees collected in this asset"}, public by design` : "sealed · commitment + 48-bit range proof"}</div></div>`).join("");
  view.innerHTML = `
    <p class="ex-id">${esc(id)}</p>
    <div class="sl-2 wide-l sl-gap">
      <section class="card sl-panel"><h3>What the lane records</h3><dl class="sl-dl">
        <dt>Size</dt><dd>${num(d.size)} bytes</dd>
        <dt>Fee</dt><dd>${fmtA(d.fee, d.asset)} ${esc(aOf(d.asset).ticker)}</dd>
        <dt>Inputs / outputs</dt><dd>${t.in.length} / ${t.out.length}</dd>
        <dt>Sender</dt><dd class="sl-sealed">hidden in ${t.in.length ? "a ring of " + t.in[0].ring.length : "nothing · new coins"}</dd>
        <dt>Receiver</dt><dd class="sl-sealed">one-time key${t.out.some((o) => o.kem) ? " · ML-KEM-768 capsule" : ""}</dd>
        <dt>Amounts</dt><dd class="sl-sealed">${d.coinbase ? "public by design" : "sealed"}</dd>
      </dl></section>
      ${d.coinbase ? `<section class="card sl-panel"><h3>Why the amount shows</h3><p>A coinbase pays newly made coins, so its amount is public: anyone can add up the supply from the lane. The receiver is still a one-time key.</p></section>`
      : `<section class="card ex-verify"><div class="ex-verify-h"><div><span class="sl-label acc"><i></i>Don't trust the node</span><p>Re-run every ring signature, range proof and the balance equation on your own machine.</p></div><button class="btn primary sm" id="vbtn" type="button">Verify in your browser</button></div><div class="ex-vlist" id="vlist"></div></section>`}
    </div>
    <div class="ex-io sl-gap"><section class="card"><h3><span>Inputs</span><span>${t.in.length}</span></h3>${ins || '<p class="sl-note">Coinbase: newly made coins, no inputs.</p>'}</section><section class="card"><h3><span>Outputs</span><span>${t.out.length}</span></h3>${outs}</section></div>`;
  const vb = $("#vbtn");
  if (vb) vb.onclick = async () => {
    vb.disabled = true; vb.textContent = "Verifying…";
    const list = $("#vlist");
    list.innerHTML = `<div>loading the verifier and the ring members…</div>`;
    try {
      const L = await import("/js/sealed/vendor/ombra.js");
      if (d.network) L.useNetwork(d.network);
      const parsed = L.parseTx(t);
      const members = d.ring.map((ring) => ring.map((m) => ({ P: L.hexToBytes(m.P), C: L.hexToBytes(m.C) })));
      const same = L.txId(parsed) === id;
      list.innerHTML = `<div class="${same ? "ok" : "bad"}">transfer id recomputed: ${same ? "matches" : "MISMATCH"}</div>`;
      await new Promise((r) => setTimeout(r, 30));
      const t0 = performance.now();
      const res = L.verifyTxCrypto(parsed, members, { onProgress: (c) => list.insertAdjacentHTML("beforeend", `<div class="${c.ok ? "ok" : "bad"}">${esc(c.name)}: ${c.ok ? "valid" : "INVALID"}</div>`) });
      list.insertAdjacentHTML("beforeend", `<div class="${res.ok ? "ok" : "bad"}"><b>${res.ok ? "All checks passed" : "Verification failed"}</b> in ${((performance.now() - t0) / 1000).toFixed(2)} s, on this device</div>`);
      vb.textContent = res.ok ? "Verified" : "Failed";
    } catch (e) {
      list.insertAdjacentHTML("beforeend", `<div class="bad">${esc(e.message)}</div>`);
      vb.disabled = false; vb.textContent = "Retry";
    }
  };
}

bindSearch();
const m = path.match(/^\/sealed\/(block|tx)\/([0-9a-f]{64}|\d{1,12})$/);
if (m && !N.live) {
  head("Sealed lane · explorer", m[1] === "block" ? `Block<br><em>${esc(m[2].length > 12 ? short(m[2], 8, 6) : "#" + m[2])}</em>` : "A sealed<br><em>transfer.</em>", "");
  view.innerHTML = offNote("This page opens the moment the node answers.");
  whenLive(() => location.reload());
} else if (m && m[1] === "block") block(m[2]);
else if (m) tx(m[2]);
else home();
