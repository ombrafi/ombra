// ombrafi.xyz/sealed/mine: Argon2id mining in this tab, one Web Worker per thread, rewards to your own address.
import { $, $$, api, esc, num, units, short, hashrate, onChain, live, whenLive, toast, blockHref } from "/js/sealed/common.js";
import { isAddress } from "/js/sealed/vendor/ombra.js";

let N = await live();
const cores = Math.max(1, Math.min(navigator.hardwareConcurrency || 4, 16));
let threads = Math.max(1, Math.floor(cores / 2));
let workers = [], rates = [], job = null, mining = false, found = 0, accepted = 0, total = 0;
const saved = (() => { try { return localStorage.getItem("ombra.mine.addr") || ""; } catch { return ""; } })();
$("#addr").value = saved;
if (saved) $("#addrnote").textContent = "Filled in from your wallet in this browser.";

$("#threads").innerHTML = Array.from({ length: cores }, (_, i) => `<button type="button" data-n="${i + 1}">${i + 1}</button>`).join("");
const paintThreads = () => $$("#threads button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.n === threads)));
$$("#threads button").forEach((b) => (b.onclick = () => { threads = +b.dataset.n; paintThreads(); if (mining) { stop(); start(); } }));
paintThreads();
$("#cores").innerHTML = "<i></i>".repeat(cores);

const log = (html, dim = false) => { const l = $("#log"); if (l.firstElementChild?.dataset.idle) l.innerHTML = ""; l.insertAdjacentHTML("afterbegin", `<div class="${dim ? "dim" : ""}">${html}</div>`); };
function stats() {
  $("#mstats").innerHTML = [
    ["Job height", job ? num(job.height) : "—"], ["Difficulty", job ? num(job.diff) : "—"],
    ["Reward per block", job ? `${units(job.reward, N.dec, 4)} ${esc(N.ticker)}${N.beta && job.reward === "0" ? " · fees only" : ""}` : "—"],
    ["Hashes this session", num(total)], ["Blocks found", `${found} (${accepted} accepted)`],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
}
stats();

const addrValue = () => $("#addr").value.trim().replace(/\s+/g, "");
async function fetchJob() {
  job = await api(`/api/mining/job?address=${encodeURIComponent(addrValue())}`);
  workers.forEach((w, i) => w.postMessage({ type: "job", job: job.job, blob: job.blob, target: job.target, argon: job.argon, start: Math.floor(Math.random() * 2 ** 40) + i * 2 ** 44 }));
  stats();
}

function start() {
  const address = addrValue();
  if (!N.live) return toast("Mining opens once the node is live");
  if (!isAddress(address)) return toast("Paste a valid OMBRA address first");
  try { localStorage.setItem("ombra.mine.addr", address); } catch {}
  mining = true;
  $("#go").disabled = true; $("#stop").disabled = false;
  rates = new Array(threads).fill(0);
  workers = Array.from({ length: threads }, (_, i) => {
    const w = new Worker("/js/sealed/mine-worker.js", { type: "module" });
    w.onmessage = async (e) => {
      const m = e.data;
      if (m.type === "rate") { rates[i] = m.hashes; total += m.hashes; $("#rate").textContent = rates.reduce((a, b) => a + b, 0).toLocaleString("en-US"); stats(); }
      if (m.type === "found" && job && m.job === job.job) {
        found++;
        const j = job;
        try {
          const r = await api("/api/mining/submit", { method: "POST", body: JSON.stringify({ job: j.job, nonce: m.nonce }) });
          accepted++;
          log(`<b>block ${num(r.height)}</b> sealed · <a href="${blockHref(r.id)}">${short(r.id, 8, 6)}</a> · ${units(j.reward, N.dec, 2)} ${esc(N.ticker)} to your address`);
        } catch (err) { log(`block rejected: ${esc(err.message)}`, true); }
        fetchJob().catch(() => {});
      }
    };
    return w;
  });
  $$("#cores i").forEach((c, k) => c.classList.toggle("run", k < threads));
  log(`started ${threads} thread${threads > 1 ? "s" : ""}`, true);
  fetchJob().catch((e) => { toast(e.message); stop(); });
}
function stop() {
  workers.forEach((w) => w.terminate());
  workers = []; mining = false;
  $("#go").disabled = !N.live; $("#stop").disabled = true;
  $("#rate").textContent = "0";
  $$("#cores i").forEach((c) => c.classList.remove("run"));
  log("stopped", true);
}
$("#go").onclick = start;
$("#stop").onclick = stop;
setInterval(() => { if (mining) fetchJob().catch(() => {}); }, 20000);

const paintNet = (st) => { $("#netinfo").textContent = `lane hashrate ${hashrate(st.hashrate)} · block ${num(st.height)}`; };
if (!N.live) {
  $("#off").hidden = false;
  $("#go").disabled = true;
  $("#netinfo").textContent = "waiting for the node";
  whenLive((st) => { N = st; $("#off").hidden = true; $("#go").disabled = false; paintNet(st); });
} else paintNet(N);
onChain((ev) => {
  if (ev.stats) paintNet(ev.stats);
  if (ev.type === "block" && mining && job && ev.height >= job.height) fetchJob().catch(() => {});
});
