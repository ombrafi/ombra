// ombrafi.xyz/sealed: the overview. Live numbers in the stage ticker and the stats row, the newest blocks and
// transfers, all read from the node through the proxy; a calm note while the node is not live.
import { $, api, num, short, ago, hashrate, units, onChain, live, whenLive, blockHref, txHref } from "/js/sealed/common.js";

const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
function paint(st) {
  $("#tick").classList.remove("off");
  set("tk-h", num(st.height));
  set("tk-b", st.avgBlockTime ? `${Number(st.avgBlockTime).toFixed(1)} s` : "—");
  set("tk-q", num(st.quantumOutputs));
  set("tk-t", num(st.transfers));
  set("st-h", num(st.height)); set("st-hs", `${st.multiAsset ? "Mainnet Beta" : "testnet"} · ${hashrate(st.hashrate)}`);
  set("st-o", num(st.outputs)); set("st-os", `${num(st.quantumOutputs)} sealed with ML-KEM-768`);
  set("st-k", num(st.keyImages)); set("st-ks", `ring of ${st.params?.ringSize || 16} on every input`);
  set("st-m", num(st.mempool)); set("st-ms", `difficulty ${num(st.difficulty)}`);
}
async function feed() {
  const [b, t] = await Promise.all([api("/api/blocks?limit=6").catch(() => null), api("/api/txs?limit=6").catch(() => null)]);
  if (b) $("#ov-blocks").innerHTML = b.blocks.map((x) => `<tr><td class="mono"><a href="${blockHref(x.height)}">${num(x.height)}</a></td><td>${ago(x.time)}</td><td class="r num">${x.ntx}</td><td class="r num">${(x.size / 1000).toFixed(1)} kB</td></tr>`).join("");
  if (t) {
    const all = [...t.mempool.map((x) => ({ ...x, where: `<span class="sl-tag live">pending</span>` })), ...t.recent.map((x) => ({ ...x, where: `<a href="${blockHref(x.height)}">#${num(x.height)}</a>` }))].slice(0, 6);
    $("#ov-txs").innerHTML = all.length ? all.map((x) => `<tr><td class="mono"><a href="${txHref(x.id)}">${short(x.id, 10, 6)}</a></td><td>${x.where}</td><td class="r"><span class="sl-sealed">sealed</span></td></tr>`).join("")
      : `<tr><td colspan="3"><div class="sl-empty">No private transfers yet. The first ones show up here as the lane records them.</div></td></tr>`;
  }
}

const st = await live();
if (st.live) { paint(st); feed(); }
else {
  $("#ov-off").hidden = false;
  $("#ov-feed").hidden = true;
  whenLive((s) => { $("#ov-off").hidden = true; $("#ov-feed").hidden = false; paint(s); feed(); });
}
onChain((ev) => {
  if (ev.stats) paint({ ...st, ...ev.stats });
  if (ev.type === "block" || ev.type === "rollback" || ev.type === "mempool") feed();
});
