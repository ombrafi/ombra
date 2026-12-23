// ombrafi.xyz/sealed/bridge. Robinhood side: the visitor's own wallet (EIP-1193) signs approve + lock. Sealed side: a
// wallet made from a signature of that same Robinhood account plus a password, built and signed in the wallet worker.
// The node's bridge service pays deposits out on the sealed lane and releases withdrawals on Robinhood Chain.
import { $, $$, api, esc, num, short, copy, live, whenLive, offNote, txHref, sleep } from "/js/sealed/common.js";
import * as L from "/js/sealed/vendor/ombra.js";
import { openEvmWallet, walletCode } from "/js/sealed/evm-wallet.js";
import { IC } from "/js/sealed/icons.js";

const app = $("#app");
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ---------- wallet worker (the same one the wallet page uses) ----------
const worker = new Worker("/js/sealed/wallet-worker.js", { type: "module" });
let seq = 0;
const pending = new Map();
worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.error)); } };
worker.onerror = (e) => { e.preventDefault?.(); for (const [id, p] of pending) { pending.delete(id); p.rej(new Error(e.message || "wallet worker failed")); } };
const call = (msg) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); worker.postMessage({ ...msg, id }); });

// ---------- Robinhood side, by hand: four calls need no library ----------
const eth = () => window.ethereum;
const word = (h) => String(h).replace(/^0x/, "").toLowerCase().padStart(64, "0");
const enc = { addr: (a) => word(a), uint: (n) => word(BigInt(n).toString(16)), b32: (h) => word(h) };
const SEL = { balanceOf: "0x70a08231", allowance: "0xdd62ed3e", approve: "0x095ea7b3", lock: "0xca3369c6" };
const ethCall = (to, data) => eth().request({ method: "eth_call", params: [{ to, data }, "latest"] });
const balanceOf = async (token, who) => BigInt(await ethCall(token, SEL.balanceOf + enc.addr(who)));
const allowance = async (token, owner, spender) => BigInt(await ethCall(token, SEL.allowance + enc.addr(owner) + enc.addr(spender)));
const sendTx = (to, data) => eth().request({ method: "eth_sendTransaction", params: [{ from: S.evm, to, data }] });
async function waitTx(hash) {
  for (let i = 0; i < 600; i++) {
    const r = await eth().request({ method: "eth_getTransactionReceipt", params: [hash] });
    if (r) { if (r.status !== "0x1") throw new Error("the transaction reverted on Robinhood Chain"); return r; }
    await sleep(1500);
  }
  throw new Error("no receipt yet, check the explorer");
}
function units(v, dec, digits = dec) {
  const one = 10n ** BigInt(dec), x = BigInt(v), fr = (x % one).toString().padStart(dec, "0").slice(0, digits).replace(/0+$/, "");
  return (x / one).toLocaleString("en-US") + (fr ? "." + fr : "");
}

// ---------- state ----------
const S = { cfg: null, st: null, evm: null, dir: "in", token: null, W: null, spent: new Map(), pend: new Set(), timer: 0 };
const tok = () => S.cfg.tokens.find((t) => t.token === S.token) || S.cfg.tokens[0];
const gate = (label, title, body, btns = "") => { app.innerHTML = `<div class="wl-gate"><div class="card"><span class="sl-label acc"><i></i>${label}</span><h2>${title}</h2><p class="lead">${body}</p>${btns ? `<div class="btns">${btns}</div>` : ""}<p class="sl-note" id="msg" role="status"></p></div></div>`; };

async function boot() {
  const lv = await live();
  if (!lv.live) {
    app.innerHTML = `<div class="wl-gate">${offNote("The bridge reads the lane's node before anything else. It opens here once the node answers.")}</div>`;
    return whenLive(() => boot());
  }
  S.st = lv;
  try { L.useNetwork(S.st.network); } catch {}
  // the testnet runs no bridge: show the gate without asking for it
  if (!S.st.multiAsset) {
    return gate("Not open on this network", "The bridge opens with<br>Mainnet Beta.", `This node runs the sealed lane testnet. Until the bridge opens, take test coins from the faucet, send private transfers and mine from the browser.`,
      `<a class="btn primary" href="/sealed/wallet">Open the wallet</a><a class="btn" href="/sealed/docs#token">How the bridge works</a>`);
  }
  try { S.cfg = await api("/api/bridge"); }
  catch {
    return gate("Bridge not answering", "The bridge service did not<br>answer just now.", "Your funds are not affected: locks and releases are recorded on Robinhood Chain and paid out once the service answers again. Reload in a minute.",
      `<a class="btn primary" href="/sealed/bridge">Reload</a><a class="btn" href="/sealed/verify">Check the claims</a>`);
  }
  S.token = S.cfg.tokens[0]?.token;
  connectScreen();
}

function connectScreen() {
  const has = !!eth();
  gate("Step 1 · connect", "Connect your Robinhood<br>Chain wallet.", has ? "Your sealed wallet is made from a signature of this account and a password only you know. Signing sends nothing and costs nothing." : "This browser has no wallet. Install one that supports Robinhood Chain, for example MetaMask or Rabby, then reload.",
    `<button class="btn primary" id="cn" type="button" ${has ? "" : "disabled"}>${IC.wallet}Connect wallet</button>`);
  if (has) $("#cn").onclick = connect;
}

async function ensureChain() {
  const want = "0x" + S.cfg.chainId.toString(16);
  if ((await eth().request({ method: "eth_chainId" })).toLowerCase() === want) return;
  try { await eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: want }] }); }
  catch (e) {
    if (e.code !== 4902) throw e;
    await eth().request({ method: "wallet_addEthereumChain", params: [{ chainId: want, chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [S.cfg.rpc], blockExplorerUrls: [S.cfg.explorer] }] });
  }
}

async function connect() {
  const msg = $("#msg");
  try {
    msg.className = "sl-note"; msg.textContent = "Waiting for the wallet…";
    [S.evm] = await eth().request({ method: "eth_requestAccounts" });
    await ensureChain();
    const got = await openEvmWallet({ eth: eth(), account: S.evm, call, say: (t) => { if (msg.isConnected) msg.textContent = t; },
      shell: (html) => { app.innerHTML = `<div class="wl-gate"><div class="card">${html}</div></div>`; return app.querySelector(".card"); } });
    if (!got) return connectScreen();
    const r = await call({ type: "init", seed: got.seed, network: S.st.network });
    got.seed = "";
    S.W = { quantum: r.quantum, tag: r.tag };
    S.W.key = `ombra.cache.${L.PARAMS.profile}.${r.tag}`;
    S.W.cache = store.get(S.W.key) || { scanned: 0, outs: [] };
    eth().on?.("accountsChanged", () => location.reload());
    eth().on?.("chainChanged", () => location.reload());
    dashboard();
    await refresh();
    S.timer = setInterval(refresh, 5000);
  } catch (e) {
    if (!msg.isConnected) return;
    msg.className = "sl-note err"; msg.textContent = e?.code === 4001 ? "Request declined in the wallet." : e.message || String(e);
  }
}

// ---------- the bridge itself ----------
function dashboard() {
  app.innerHTML = `<div class="br">
    <section class="card">
      <h3 class="sl-k2">Move</h3>
      <div class="sl-seg sl-gap" id="dir"><button type="button" data-d="in" aria-pressed="true">Robinhood → sealed lane</button><button type="button" data-d="out" aria-pressed="false">Sealed lane → Robinhood</button></div>
      <div class="br-rail sl-gap" id="rail"></div>
      <div class="field"><label>Asset</label><div class="sl-seg" id="tok">${S.cfg.tokens.map((t) => `<button type="button" data-t="${t.token}" aria-pressed="${t.token === S.token}">${esc(t.symbol)}</button>`).join("")}</div></div>
      <div class="field"><label id="amtlbl" for="amt">Amount</label><div class="wl-amt" style="grid-template-columns:minmax(0,1fr) auto"><input class="input" id="amt" inputmode="decimal" placeholder="0.00"><button class="btn sm" id="max" type="button">Max</button></div></div>
      <p class="sl-note" id="have"></p>
      <p class="sl-note" id="explain"></p>
      <div class="btns sl-gap"><button class="btn primary" id="go" type="button">Bridge</button></div>
      <p class="sl-note" id="gomsg"></p>
    </section>
    <div class="wl-col">
      <section class="card"><h3 class="sl-k2">Your accounts</h3><dl class="sl-dl" id="acc"></dl></section>
      <section class="card"><h3 class="sl-k2">Activity</h3><div class="wl-hist" id="act"></div></section>
    </div>
  </div>`;
  const clear = () => { $("#gomsg").textContent = ""; $("#gomsg").className = "sl-note"; $("#amt").value = ""; };
  $$("#dir button").forEach((b) => (b.onclick = () => { S.dir = b.dataset.d; $$("#dir button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); clear(); form(); }));
  $$("#tok button").forEach((b) => (b.onclick = () => { S.token = b.dataset.t; $$("#tok button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); clear(); form(); }));
  $("#max").onclick = max;
  $("#go").onclick = () => (S.dir === "in" ? bridgeIn() : bridgeOut());
  form();
}

const laneSpendable = (asset) => {
  const cutoff = (S.st?.height || 0) + 1 - L.PARAMS.maturity;
  const list = [], waiting = [];
  for (const o of S.W.cache.outs) {
    if ((o.a ?? 0) !== asset || S.spent.has(o.ki) || S.pend.has(o.ki)) continue;
    (o.h <= cutoff ? list : waiting).push(o);
  }
  list.sort((a, b) => Number(BigInt(b.v) - BigInt(a.v)));
  return { list, waiting, sum: list.reduce((s, o) => s + BigInt(o.v), 0n), soon: waiting.reduce((s, o) => s + BigInt(o.v), 0n) };
};

const rhBal = new Map();
function form() {
  const t = tok(), a = L.asset(t.asset);
  const side = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  $("#rail").innerHTML = S.dir === "in" ? `${side("From", "Robinhood Chain")}<i>${IC.arrow}</i>${side("To", "Sealed lane")}` : `${side("From", "Sealed lane")}<i>${IC.arrow}</i>${side("To", "Robinhood Chain")}`;
  $("#amtlbl").textContent = `Amount (${t.symbol})`;
  $("#go").textContent = S.dir === "in" ? "Bridge to the sealed lane" : "Bridge to Robinhood";
  if (S.dir === "in") {
    const b = rhBal.get(t.token);
    $("#have").textContent = b == null ? "" : `On Robinhood Chain: ${units(b, t.decimals, 6)} ${t.symbol}`;
    const room = t.cap != null && t.locked != null ? BigInt(t.cap) - BigInt(t.locked) : null;
    $("#explain").textContent = `You approve and lock on Robinhood Chain. After ${S.cfg.rhConfirmations} confirmations the same amount arrives on the sealed lane as a sealed ${a.ticker} output to your wallet, less the network fee (about ${L.fmtAsset(t.feeEstimate || "0", t.asset, 4)} ${a.ticker}). Smallest lock: ${units(t.minLock || t.unit, t.decimals, 4)} ${t.symbol}.${room != null ? ` Room under the cap: ${units(room > 0n ? room : 0n, t.decimals, 2)} ${t.symbol}.` : ""}`;
  } else {
    const s = laneSpendable(t.asset);
    $("#have").textContent = `On the sealed lane: ${L.fmtAsset(s.sum, t.asset, 6)} ${a.ticker} spendable${s.soon ? ` · ${L.fmtAsset(s.soon, t.asset, 6)} confirming` : ""}`;
    $("#explain").textContent = `You send ${a.ticker} privately to the bridge with your Robinhood address sealed inside. After ${S.cfg.ombraConfirmations} confirmations (about ${Math.round((S.cfg.ombraConfirmations * L.PARAMS.targetBlockTime) / 60)} minutes) the same amount is released to ${short(S.evm, 8, 6)} on Robinhood Chain. The fee on the lane is paid in ${a.ticker}.`;
  }
}

function max() {
  const t = tok();
  if (S.dir === "in") {
    const b = rhBal.get(t.token) ?? 0n, unit = BigInt(t.unit);
    $("#amt").value = units(b - (b % unit), t.decimals).replace(/,/g, "");
  } else {
    const s = laneSpendable(t.asset), n = Math.min(s.list.length, 16);
    const fee = L.minFee(n * 1250 + 2 * 7600 + 400, t.asset);
    const total = s.list.slice(0, 16).reduce((x, o) => x + BigInt(o.v), 0n);
    $("#amt").value = L.fmtAsset(total > fee ? total - fee : 0n, t.asset).replace(/,/g, "");
  }
}

// the contract's state (paused, locked, cap) changes while the page is open: read it again on every refresh
const reloadCfg = async () => { try { const c = await api("/api/bridge"); if (c?.tokens?.length) S.cfg = c; } catch {} };

async function refresh() {
  try {
    const lv = await live(true);
    if (!lv.live) { $("#gomsg").textContent = "The node stopped answering; the bridge waits for it."; return; }
    await reloadCfg();
    S.st = await api("/api/status");
    let from = S.W.cache.scanned;
    while (from < S.st.outputs) {
      const r = await api(`/api/outputs?from=${from}&limit=800`);
      if (!r.outputs.length) break;
      const { found } = await call({ type: "scan", rows: r.outputs });
      for (const f of found) if (!S.W.cache.outs.some((o) => o.g === f.g)) S.W.cache.outs.push(f);
      from = r.outputs.at(-1).g + 1;
      S.W.cache.scanned = from;
    }
    store.set(S.W.key, S.W.cache);
    const ki = await L.allKeyImages(api);
    S.spent = ki.spent;
    S.pend = new Set(ki.pending);
    for (const t of S.cfg.tokens) rhBal.set(t.token, await balanceOf(t.token, S.evm).catch(() => null));
    accounts();
    form();
    await activity();
  } catch (e) { $("#gomsg").textContent = "Refresh failed: " + e.message; }
}

function accounts() {
  const rows = [
    ["Robinhood", esc(short(S.evm, 10, 8))],
    ["Sealed lane", `${esc(short(S.W.quantum, 12, 8))} <button class="wl-ib" id="cpq" type="button" title="Copy" aria-label="Copy the sealed address">${IC.copy}</button>`],
    ["Wallet code", esc(walletCode(S.W.tag))],
    ...S.cfg.tokens.map((t) => { const s = laneSpendable(t.asset); return [t.symbol, `${units(rhBal.get(t.token) ?? 0n, t.decimals, 4)} on Robinhood · ${L.fmtAsset(s.sum + s.soon, t.asset, 4)} sealed`]; }),
  ];
  $("#acc").innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("");
  $("#cpq").onclick = () => copy(S.W.quantum, "Sealed address copied");
}

async function activity() {
  const dest = S.W.dest || (S.W.dest = (await api("/api/bridge/register", { method: "POST", body: JSON.stringify({ address: S.W.quantum }) })).dest);
  const a = await api(`/api/bridge/activity?evm=${S.evm}&dest=${dest}`);
  const rh = (h) => `<a class="ac" href="${S.cfg.explorer}/tx/${h}" target="_blank" rel="noopener">${short(h, 8, 4)}</a>`;
  const label = { new: "seen", "waiting-dest": "waiting for your sealed address", retry: "queued", sent: "sent on the lane, waiting for a block", done: "arrived on the sealed lane", confirming: "confirming on the lane", releasing: "releasing", released: "released on Robinhood", unsupported: "not supported", dropped: "dropped", "too-small": "smaller than the network fee, not paid out", stuck: "held for a manual check", "mining-fund": "mining fund" };
  const rows = [
    ...a.deposits.map((d) => { const t = S.cfg.tokens.find((x) => x.token.toLowerCase() === d.token); return { t: d.updated, html: `<div class="wl-h"><span class="ic">${IC.receive}</span><span><b>Robinhood → lane</b><small>${esc(label[d.status] || d.status)} · ${rh(d.rhTx)}${d.ombraTx ? ` → <a class="ac" href="${txHref(d.ombraTx)}">${short(d.ombraTx, 8, 4)}</a>` : ""}${d.fee && t ? ` · fee ${L.fmtAsset(d.fee, t.asset, 4)}` : ""}</small></span><span></span><span class="amt">+${t && d.paid ? L.fmtAsset(d.paid, t.asset, 4) : t ? units(d.amount, t.decimals, 4) : d.amount}<small>${esc(d.symbol || "")}</small></span></div>` }; }),
    ...a.withdrawals.map((w) => ({ t: w.updated, html: `<div class="wl-h sent"><span class="ic">${IC.send}</span><span><b>Lane → Robinhood</b><small>${esc(w.status === "confirming" ? `${Math.min(w.confirmations, w.need)} / ${w.need} confirmations` : label[w.status] || w.status)} · <a class="ac" href="${txHref(w.ombraTx)}">${short(w.ombraTx, 8, 4)}</a>${w.rhTx ? ` → ${rh(w.rhTx)}` : ""}</small></span><span></span><span class="amt">−${L.fmtAsset(w.amount, w.asset, 4)}<small>${esc(w.ticker)}</small></span></div>` })),
  ].sort((x, y) => y.t - x.t);
  $("#act").innerHTML = rows.length ? rows.map((r) => r.html).join("") : `<div class="sl-empty">Nothing bridged yet.</div>`;
}

async function bridgeIn() {
  const msg = $("#gomsg");
  msg.className = "sl-note";
  await reloadCfg();
  const t = tok();
  try {
    if (S.cfg.paused) throw new Error("The bridge is paused on Robinhood Chain right now.");
    const amountLane = L.parseAsset($("#amt").value || "0", t.asset);
    if (amountLane <= 0n) throw new Error("Enter an amount.");
    const amount = amountLane * BigInt(t.unit);
    if (t.minLock && amount < BigInt(t.minLock)) throw new Error(`The smallest lock is ${units(t.minLock, t.decimals, 4)} ${t.symbol}: smaller amounts would not cover the network fee.`);
    if (t.cap != null && BigInt(t.locked) + amount > BigInt(t.cap)) throw new Error(`Above the bridge cap: at most ${units(BigInt(t.cap) - BigInt(t.locked), t.decimals, 2)} ${t.symbol} more can be locked now.`);
    if ((rhBal.get(t.token) ?? 0n) < amount) throw new Error(`Not enough ${t.symbol} on Robinhood Chain.`);
    $("#go").disabled = true;
    await ensureChain();
    const { dest } = await api("/api/bridge/register", { method: "POST", body: JSON.stringify({ address: S.W.quantum }) });
    S.W.dest = dest;
    if ((await allowance(t.token, S.evm, S.cfg.contract)) < amount) {
      msg.textContent = `Approve ${t.symbol} in your wallet…`;
      await waitTx(await sendTx(t.token, SEL.approve + enc.addr(S.cfg.contract) + enc.uint(amount)));
    }
    msg.textContent = "Confirm the lock in your wallet…";
    const h = await sendTx(S.cfg.contract, SEL.lock + enc.addr(t.token) + enc.uint(amount) + enc.b32(dest));
    msg.textContent = "Locking on Robinhood Chain…";
    await waitTx(h);
    msg.className = "sl-note ok";
    msg.textContent = `Locked. ${units(amount, t.decimals, 6)} ${t.symbol}, less the network fee, is on its way to your sealed wallet: it shows under Activity and arrives after the next blocks.`;
    $("#amt").value = "";
    refresh();
  } catch (e) { msg.className = "sl-note err"; msg.textContent = e.message || String(e); }
  finally { $("#go").disabled = false; }
}

async function bridgeOut() {
  const msg = $("#gomsg");
  msg.className = "sl-note";
  await reloadCfg();
  const t = tok();
  try {
    if (S.cfg.paused) throw new Error("The bridge is paused on Robinhood Chain right now: a transfer to it would wait until it opens.");
    const amount = L.parseAsset($("#amt").value || "0", t.asset);
    if (amount <= 0n) throw new Error("Enter an amount.");
    if (t.locked != null && amount * BigInt(t.unit) > BigInt(t.locked)) throw new Error(`The bridge holds ${units(t.locked, t.decimals, 2)} ${t.symbol} on Robinhood Chain; send at most that.`);
    const s = laneSpendable(t.asset), picked = [];
    let total = 0n;
    const room = L.minFee(40_000, t.asset);
    for (const o of s.list) { picked.push(o); total += BigInt(o.v); if (total >= amount + room || picked.length >= 16) break; }
    if (total < amount) throw new Error(`Not enough spendable ${L.asset(t.asset).ticker} on the sealed lane (new coins need ${L.PARAMS.maturity} confirmations).`);
    $("#go").disabled = true;
    msg.textContent = "Building rings and signing…";
    const memo = new Uint8Array(32);
    memo[0] = 1;
    memo.set(L.hexToBytes(S.evm.replace(/^0x/, "").toLowerCase()), 1);
    const b = await call({ type: "build", to: S.cfg.bridgeAddress, amount: amount.toString(), asset: t.asset, memo: L.bytesToHex(memo), inputs: picked.map((o) => ({ g: o.g, ai: o.ai ?? o.g })) });
    const r = await api("/api/tx", { method: "POST", body: JSON.stringify({ tx: b.tx }) });
    msg.className = "sl-note ok";
    msg.innerHTML = `Sent to the bridge in <a class="ac" href="${txHref(r.id)}">${short(r.id, 10, 6)}</a>. After ${S.cfg.ombraConfirmations} confirmations it is released to ${esc(short(S.evm, 8, 6))} on Robinhood Chain; follow it under Activity.`;
    $("#amt").value = "";
    refresh();
  } catch (e) { msg.className = "sl-note err"; msg.textContent = e.message || String(e); }
  finally { $("#go").disabled = false; }
}

document.addEventListener("visibilitychange", () => { if (!document.hidden && S.W) refresh(); });
boot();
