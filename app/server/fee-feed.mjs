// Posts every creator-fee movement into a "Creator Fee" topic of the OMBRA Telegram group, so it stays out of the
// main chat: each split, each swap into the seat vault or the stock vault, each daily split through OmbraDailySplit
// (a third to the stock funder, a third to the GPU wallet, a third buys $OMBRA and burns it) and each direct team
// top-up, with its transaction. Reads the same events as ombrafi.xyz/fees (fees-flow.mjs).
// The topic: FEE_FEED_CHAT (the group's chat id) and FEE_FEED_TOPIC (the topic's message_thread_id) in the environment,
// or "chat" and "thread" in data/fee-feed.json. Neither is set until the topic exists; without one the feed stays off.
// What was posted lives in data/fee-feed.json.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "./config.mjs";
import { feesFlow } from "./fees-flow.mjs";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const STATE_FILE = fileURLToPath(new URL("../data/fee-feed.json", import.meta.url));
const TICK_MS = 120_000, FIRST_MS = 90_000;
const ENV_CHAT = process.env.FEE_FEED_CHAT || "", ENV_TOPIC = Number(process.env.FEE_FEED_TOPIC || 0);
let state = null, busy = false;

const load = () => { try { return JSON.parse(readFileSync(STATE_FILE, "utf8")); } catch { return null; } };
const save = () => { try { writeFileSync(STATE_FILE, JSON.stringify(state)); } catch (e) { console.warn("[fee-feed] save", e.message); } };
const lc = (x) => String(x || "").toLowerCase();
const key = (e) => `${e.tx}:${e.i}`;

function fmt(px) {
  const eth = (w, d = 4) => { const v = Number(w || 0) / 1e18; const s = `${v.toFixed(d)} ETH`; return px ? `${s} ($${(v * px).toFixed(2)})` : s; };
  const usdg = (u) => `${(Number(u || 0) / 1e6).toFixed(2)} USDG`;
  const tok = (w) => Math.round(Number(w || 0) / 1e18).toLocaleString("en-US");
  return { eth, usdg, tok };
}

function compose(group, d) {
  const { eth, usdg, tok } = fmt(Number(d.ethUsd || 0));
  const a = d.addresses || {};
  const ex = config().explorer;
  const link = (h) => (ex ? `${ex}/tx/${h}` : h);
  const out = [];
  const split = group.find((e) => e.kind === "split");
  const earlier = group.find((e) => e.kind === "earlier");
  if (split) {
    const due = (BigInt(split.amount) * 3000n) / 10000n; // OmbraDailySplit.DUE_BPS
    out.push([
      "Creator fee split",
      `${eth(split.amount)} came in from Pons.`,
      `- ${eth(split.toStaking)} (${split.shareBps / 100}%) to the seat funder, for seat lines`,
      `- ${eth(split.toTeam)} to the team`,
      earlier ? `Fees from before activation paid to the team first: ${eth(earlier.amount)}.` : "",
      `Daily split: ${eth(due)} (30% of this fee) is now due from the team's share. It goes out through OmbraDailySplit in one transaction a day: a third to the stock funder for stock lines, a third to the GPU wallet, and a third buys $OMBRA and burns it. That send is posted here when it lands.`,
    ].filter(Boolean).join("\n"));
  }
  for (const e of group) {
    if (e.kind === "shared") {
      out.push([
        "Daily split",
        `${eth(e.amount)} went out through OmbraDailySplit in one transaction:`,
        `- ${eth(e.toStock)} to the stock funder, for stock lines`,
        `- ${eth(e.toGpu)} to the GPU wallet`,
        `- ${eth(e.toBuy)} bought ${tok(e.burned)} $OMBRA, burned at once (sent to 0x…dEaD)`,
        BigInt(e.stillOwed || 0) > 0n ? `Still due: ${eth(e.stillOwed)}.` : "Nothing more is due.",
      ].join("\n"));
    } else if (e.kind === "received" && e.source === "stockFunder" && a.dailySplit && lc(e.from) === lc(a.dailySplit)) {
      // the stock funder's part of a daily split: told in the daily split's own post
    } else if (e.kind === "received" && e.source === "stockFunder") {
      const who = lc(e.from) === lc(a.team) ? "The team" : `${e.from.slice(0, 6)}…${e.from.slice(-4)}`;
      out.push(`${who} sent ${eth(e.amount)} to the stock funder for stock lines.`);
    } else if (e.kind === "swapped") {
      const stock = e.source === "stockFunder";
      const now = stock ? d.stockVaultUsdg : d.seatVaultUsdg;
      out.push(`${stock ? "Stock" : "Seat"} funder swapped ${eth(e.ethIn)} to ${usdg(e.usdgOut)} and added it to the ${stock ? "stock" : "seat"} vault.${now != null ? ` The ${stock ? "stock" : "seat"} vault now holds ${usdg(now)}.` : ""}`);
    } else if (e.kind === "vaultFunded" && !(a.funders || [a.seatFunder, a.stockFunder]).some((f) => lc(f) === lc(e.from))) {
      const who = [a.team, a.deployer].some((t) => lc(t) === lc(e.from)) ? "The team" : `${e.from.slice(0, 6)}…${e.from.slice(-4)}`;
      out.push(`${who} added ${usdg(e.usdgIn)} to the ${e.source === "stockVault" ? "stock" : "seat"} vault directly.`);
    } else if (e.kind === "vaultMoved") {
      out.push(`The team moved ${usdg(e.usdgIn)} from the first ${e.source === "stockVault" ? "stock" : "seat"} vault into the new one, which checks the collateral's price at every loan.`);
    } else if (e.kind === "boosted") {
      out.push("Market cap reached 20.58 ETH: the seat share of every split is 20% from now on, for good.");
    }
  }
  if (!out.length) return "";
  return `${out.join("\n\n")}\n\nTx: ${link(group[0].tx)}\nLive: ombrafi.xyz/fees`;
}

async function post(text) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: state.chat, message_thread_id: state.thread, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15_000),
  }).then((x) => x.json());
  if (!r.ok) throw new Error(r.description || "sendMessage failed");
}

async function tick() {
  if (busy || !state) return;
  busy = true;
  try {
    const d = await feesFlow();
    const seen = new Set(state.seen || []);
    if (!state.started) {
      // first run: everything so far is history; post one summary instead of replaying it
      for (const e of d.events || []) seen.add(key(e));
      const { eth, usdg } = fmt(Number(d.ethUsd || 0));
      const s = d.stats || {};
      await post([
        "This topic follows the $OMBRA creator fee. Every split, every swap into the seat vault or the stock vault, and every daily split with its buy and burn is posted here with its transaction, so the main chat stays clear.",
        "",
        `So far: ${eth(s.totalSplit)} split, ${eth(s.totalToStaking)} to seat lines, ${d.stockVaultUsdg != null ? usdg(d.stockVaultUsdg) : "—"} in the stock vault.`,
        "The splitter sends 10% of every fee to seat lines (20% for good once the market cap reaches 20.58 ETH). Once a day 30% of the fee goes out through OmbraDailySplit: 10% to the stock funder, 10% to the GPU wallet, and 10% buys $OMBRA and burns it.",
        "",
        "Live: ombrafi.xyz/fees",
      ].join("\n"));
      state.started = Date.now();
    } else {
      // older than the feed itself = history (e.g. an event found by a wider scan): never post it as news; no time yet = next tick
      const fresh = (d.events || []).filter((e) => !seen.has(key(e)) && e.time && e.time * 1000 >= state.started);
      const byTx = new Map();
      for (const e of [...fresh].reverse()) { if (!byTx.has(e.tx)) byTx.set(e.tx, []); byTx.get(e.tx).push(e); }
      for (const group of byTx.values()) {
        const text = compose(group, d);
        if (text) await post(text);
        for (const e of group) seen.add(key(e));
      }
    }
    state.seen = [...seen].slice(-800);
    save();
  } catch (e) { console.warn("[fee-feed]", e.message); }
  finally { busy = false; }
}

export function initFeeFeed() {
  const c = config();
  if (!TOKEN || c.local) return;
  state = load() || {};
  if (ENV_CHAT && ENV_TOPIC) Object.assign(state, { chat: ENV_CHAT, thread: ENV_TOPIC });
  if (!state.chat || !state.thread) { state = null; console.warn("[fee-feed] off: no topic set (FEE_FEED_CHAT and FEE_FEED_TOPIC, or chat and thread in data/fee-feed.json)"); return; }
  console.log("[fee-feed] on, topic", state.thread);
  setTimeout(() => { tick(); setInterval(tick, TICK_MS).unref(); }, FIRST_MS).unref();
}

export const _compose = compose; // for tests
