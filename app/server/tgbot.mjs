// The Telegram bot, @ombrafi_bot: "OMBRA's AI assistant: credit for AI agents on Robinhood Chain. Scores, live pool numbers,
// gas, x402, work board." Started by server.mjs when TELEGRAM_BOT_TOKEN is set; it runs inside the site's own process.
//
// - Long polling (getUpdates), never a webhook. Errors back off and never stop the server; a 401 stops only the bot.
//   The offset and the day's counters live in <dataDir>/tgbot.json. Only ONE poller per token may run.
// - On start it sets the menu button (Open OMBRA → the app as a Telegram Mini App), the descriptions and the commands,
//   each only when Telegram's copy differs.
// - Commands answer from the site's own live API (http://127.0.0.1:<port>/api/...), never from made-up numbers.
// - Free text: answered by the AI (server/tgbot-ai.mjs) in private chats, and in groups only when the bot is mentioned or
//   replied to. Rate limits per user and per group, and a daily cap on calls and on spend.
// - Group hygiene: a message from a non-admin with another 0x address, or an invite link to another group, is deleted.
//   No bans, no mass actions, no notices.
//
//   TELEGRAM_POLL=0          set up the profile but do not poll (another process polls this token)
//   TELEGRAM_DRY_GROUPS=1    never post or delete in groups or channels; log what would happen (for test instances)
//   TELEGRAM_GROUP_LOG=1     append each group message (time, chat, topic, user, text) to <dataDir>/tg-group.jsonl
//   TG_AI_PER_MIN, TG_AI_PER_DAY      per user, default 5 and 40
//   TG_AI_DAILY, TG_AI_DAILY_USD      all users together per UTC day, default 300 answers and $0.25
import { readFile, writeFile, rename, mkdir, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "./config.mjs";
import * as AI from "./tgbot-ai.mjs";

const SITE = (process.env.SITE_ORIGIN || "https://ombrafi.xyz").replace(/\/+$/, "");
const HOST = SITE.replace(/^https?:\/\//, "");
export const MINI_APP_URL = `${SITE}/app`;
export const ABOUT = "OMBRA's AI assistant: credit for AI agents on Robinhood Chain. Scores, live pool numbers, gas, x402, work board.";
export const MENU_BUTTON = { type: "web_app", text: "Open OMBRA", web_app: { url: MINI_APP_URL } };
export const COMMANDS = [
  { command: "start", description: "What this bot does, and the app" },
  { command: "pool", description: "Live pool numbers" },
  { command: "score", description: "An agent's OMBRA Score: /score <agentId>" },
  { command: "gas", description: "Robinhood Chain gas right now" },
  { command: "x402", description: "x402 payments in USDG" },
  { command: "work", description: "Open requests on the work board" },
  { command: "sealed", description: "Sealed lane status" },
  { command: "ca", description: "The $OMBRA contract address" },
  { command: "links", description: "Official links" },
  { command: "ask", description: "Ask about OMBRA: /ask <question>" },
  { command: "help", description: "Every command" },
];
const OWN_NAMES = ["ombrafi", "ombrafichat", "ombrafi_bot"];
const STALE_S = 600;          // older messages (the bot was down) get no reply
const IN_FLIGHT = 16;

// ───────────────────────── pure parts (tested in tgbot.test.mjs) ─────────────────────────

/** "/score@ombrafi_bot 12" → { cmd: "score", args: "12" }; { other: true } when it names another bot; null when no command. */
export function parseCommand(text, botUsername = "") {
  const m = /^\/([A-Za-z0-9_]{1,32})(?:@([A-Za-z0-9_]{3,64}))?(?:\s+([\s\S]*))?$/.exec(String(text || "").trim());
  if (!m) return null;
  const at = m[2] || "";
  return { cmd: m[1].toLowerCase(), args: (m[3] || "").trim(), at, other: Boolean(at) && at.toLowerCase() !== String(botUsername).toLowerCase() };
}

/** An agent id from "12", "#12" or "agent 12"; null otherwise. */
export function parseAgentId(s) {
  const m = /^(?:agent\s*)?#?\s*(\d{1,9})$/i.exec(String(s || "").trim());
  return m ? Number(m[1]) : null;
}

const ADDR_RX = /(?<![0-9a-fA-FxX])0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;
/** Every 0x… 40-hex address in the text that is not in `allowed` (a set of lowercase addresses). */
export function foreignAddresses(text, allowed = new Set()) {
  return [...String(text || "").matchAll(ADDR_RX)].map((m) => m[0].toLowerCase()).filter((a) => !allowed.has(a));
}

const TG_OK_PATHS = new Set(["addstickers", "addemoji", "setlanguage", "share", "iv", "addtheme"]);
/** Invite links to other groups: t.me/+…, t.me/joinchat/…, t.me/<not ours>, tg://join, Discord and WhatsApp invites. */
export function foreignInvites(text, own = OWN_NAMES) {
  const t = String(text || ""), out = [];
  const rx = /(?:https?:\/\/)?(?:www\.)?(?:t(?:elegram)?\.me|telegram\.dog)\/(\+|joinchat\/)?([A-Za-z0-9_+-]{2,64})/gi;
  for (const m of t.matchAll(rx)) {
    if (m[1]) { out.push(m[0]); continue; }
    const name = m[2].toLowerCase();
    if (!TG_OK_PATHS.has(name) && !own.includes(name)) out.push(m[0]);
  }
  for (const m of t.matchAll(/tg:\/\/(join\?invite=[\w-]+|resolve\?domain=([\w]+))/gi)) if (!m[2] || !own.includes(m[2].toLowerCase())) out.push(m[0]);
  for (const m of t.matchAll(/(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.gg|chat\.whatsapp\.com)\/[\w-]+/gi)) out.push(m[0]);
  return out;
}

/** What group hygiene does with a message's text: "address", "invite" or null (keep). */
export function hygieneVerdict(text, { allowed = new Set(), own = OWN_NAMES } = {}) {
  if (foreignAddresses(text, allowed).length) return "address";
  if (foreignInvites(text, own).length) return "invite";
  return null;
}

/** Per-key limits: perMinute in any rolling minute, perDay per UTC day. take() counts only what it lets through. */
export class RateLimiter {
  constructor({ perMinute = 5, perDay = 40, now = () => Date.now() } = {}) {
    Object.assign(this, { perMinute, perDay, now, min: new Map(), daily: new Map(), day: "" });
  }
  roll() { const d = new Date(this.now()).toISOString().slice(0, 10); if (d !== this.day) { this.day = d; this.daily.clear(); } }
  take(key) {
    this.roll();
    const t = this.now(), k = String(key);
    const w = (this.min.get(k) || []).filter((x) => t - x < 60_000);
    if (w.length >= this.perMinute) { this.min.set(k, w); return { ok: false, why: "minute", retryIn: Math.max(1, Math.ceil((60_000 - (t - w[0])) / 1000)) }; }
    const n = this.daily.get(k) || 0;
    if (n >= this.perDay) return { ok: false, why: "day" };
    w.push(t); this.min.set(k, w); this.daily.set(k, n + 1);
    if (this.min.size > 5000) for (const [kk, ww] of this.min) if (!ww.some((x) => t - x < 60_000)) this.min.delete(kk);
    return { ok: true, left: this.perDay - n - 1 };
  }
  dump() { this.roll(); return { day: this.day, daily: Object.fromEntries(this.daily) }; }
  load(o) { this.roll(); if (o?.day === this.day && o.daily) for (const [k, v] of Object.entries(o.daily)) this.daily.set(k, Number(v) || 0); }
}

/** All AI answers together per UTC day: at most `max` answers and `maxUsd` dollars. */
export class DailyBudget {
  constructor({ max = 300, maxUsd = 0.25, now = () => Date.now() } = {}) { Object.assign(this, { max, maxUsd, now, day: "", n: 0, usd: 0 }); }
  roll() { const d = new Date(this.now()).toISOString().slice(0, 10); if (d !== this.day) Object.assign(this, { day: d, n: 0, usd: 0 }); }
  can() { this.roll(); return this.n < this.max && this.usd < this.maxUsd; }
  add(usd = 0) { this.roll(); this.n++; this.usd += Number(usd) || 0; }
  dump() { this.roll(); return { day: this.day, n: this.n, usd: Math.round(this.usd * 1e6) / 1e6 }; }
  load(o) { this.roll(); if (o?.day === this.day) { this.n = Number(o.n) || 0; this.usd = Number(o.usd) || 0; } }
}

/** True when a group message is for the bot: it mentions @botname or replies to one of the bot's messages. */
export function addressedToBot(msg, me) {
  if (!me?.username) return false;
  if (msg.reply_to_message?.from?.id === me.id && !msg.is_automatic_forward) return true;
  const text = msg.text ?? msg.caption ?? "";
  for (const e of [...(msg.entities || []), ...(msg.caption_entities || [])]) {
    if (e.type === "text_mention" && e.user?.id === me.id) return true;
    if (e.type === "mention" && text.slice(e.offset, e.offset + e.length).toLowerCase() === "@" + me.username.toLowerCase()) return true;
  }
  return new RegExp(`(^|\\W)@${me.username}\\b`, "i").test(text);
}
export const stripMention = (text, username) => String(text || "").replace(new RegExp(`@${username}\\b`, "gi"), "").trim();

// ── number words ──
const n0 = (v) => Math.round(Number(v) || 0).toLocaleString("en-US");
const usd = (v) => `${(Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDG`;
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const ago = (sec) => { sec = Math.max(0, Math.round(sec)); return sec < 90 ? `${sec}s ago` : sec < 5400 ? `${Math.round(sec / 60)} min ago` : sec < 172800 ? `${Math.round(sec / 3600)} h ago` : `${Math.round(sec / 86400)} days ago`; };
const until = (sec) => { sec = Math.max(0, Math.round(sec)); return sec < 5400 ? `${Math.max(1, Math.round(sec / 60))} min` : sec < 172800 ? `${Math.round(sec / 3600)} h` : `${Math.round(sec / 86400)} days`; };

export function helpText() {
  return [
    "OMBRA's AI assistant: credit for AI agents on Robinhood Chain.",
    "",
    "/pool - live pool numbers",
    "/score <agentId> - an agent's OMBRA Score",
    "/gas - Robinhood Chain gas right now",
    "/x402 - pay per call in USDG",
    "/work - open requests on the work board",
    "/sealed - sealed lane status",
    "/ca - the $OMBRA contract address",
    "/links - official links",
    "",
    "Or just ask me a question. In the group, mention me or reply to me.",
    "Nobody from OMBRA will ever ask for your seed phrase or private key.",
  ].join("\n");
}

export function formatCa(ca) {
  return ca ? `$OMBRA CA (Robinhood Chain):\n${ca}\n\nBuy on Pons: https://ponsfamily.com/launchpad/${ca}\nThe only address is the one on ${HOST}/links.` : `CA: coming soon.\nThe only address will be the one on ${HOST}/links, the same as on X and in Telegram.`;
}

export function formatLinks(c = {}) {
  return [
    "Official OMBRA links",
    `Website: ${SITE}`,
    `App: ${MINI_APP_URL}`,
    `Guide: ${SITE}/guide`,
    `X: ${c.x || "https://x.com/OmbraFi_xyz"}`,
    `Channel: ${c.telegram || "https://t.me/ombrafi"}`,
    "Group: https://t.me/ombrafichat",
    c.github ? `GitHub: ${c.github}` : "",
    "",
    `Anything not listed on ${HOST}/links is not ours.`,
  ].filter((l, i, a) => l || a[i - 1]).join("\n");
}

export function formatPool(stats, status) {
  if (!stats) return `Pool numbers can't be read right now. Live page: ${SITE}/board`;
  const reg = status?.registry ?? stats.registry?.count;
  const tail = [reg != null ? `ERC-8004 agents registered on Robinhood Chain: ${n0(reg)}` : "", status?.block ? `Robinhood Chain block: ${n0(status.block)}` : ""].filter(Boolean);
  if (!stats.deployed) return ["OMBRA pool: not live yet.", "The pool contracts are not deployed on Robinhood Chain yet, so there are no loans or pool numbers to show.", ...tail, "", `Live page: ${SITE}/board`].join("\n");
  const t = stats.totals || {}, tiers = stats.tiers || {};
  return [
    `OMBRA pool${stats.block ? ` (block ${n0(stats.block)})` : ""}`,
    `In the pool: ${usd(t.deposits)}`,
    `On loan now: ${usd(stats.onLoan)} in ${n0(stats.openLoans)} open loan${stats.openLoans === 1 ? "" : "s"}${stats.overdue ? ` (${n0(stats.overdue)} overdue)` : ""}`,
    `Lent so far: ${usd(t.lent)} in ${n0(t.written)} loans`,
    `Repaid: ${usd(t.repaid)} (${n0(t.repaidN)} loans) · defaults: ${n0(t.defaults)}`,
    `Fees paid: ${usd(t.fees)}`,
    `Agents with a line: ${n0(stats.agents)} · backers: ${n0(stats.sponsors)}`,
    `Tiers: earned ${n0(tiers.earned)}, proven ${n0(tiers.proven)}, started ${n0(tiers.started)}, unproven ${n0(tiers.unproven)}, defaulted ${n0(tiers.defaulted)}`,
    ...tail.slice(0, 1),
    "",
    `Live page: ${SITE}/board`,
  ].join("\n");
}

export function formatScore(id, check, score, { deployed = false } = {}) {
  const page = `${SITE}/agent/${id}`;
  if (!check || check.error === "unknown agent") return `Agent #${id} is not in the ERC-8004 registry on Robinhood Chain (or it was registered in the last few minutes).`;
  const name = clip(check.name || "", 60);
  const head = `Agent #${id}${name ? ` · ${name}` : ""}`;
  if (!check.inPool) {
    return [head, "OMBRA Score: 0 / 1000 (floor: lot)", deployed ? "No OMBRA line yet, so there is no credit record to score." : "The OMBRA pool is not live yet, so no agent has a credit record to score.", "", `Record: ${page}`].join("\n");
  }
  const s = score && !score.error ? score : null;
  const lines = [head, `OMBRA Score: ${n0(s?.score ?? check.ombraScore)} / ${n0(s?.max ?? 1000)} (floor: ${s?.floor || check.floor || "lot"})`, `Tier: ${check.tier || "unproven"}`];
  if (check.defaulted) lines.push("Defaulted: yes. Treat this as a hard stop.");
  lines.push(`Loans repaid: ${n0(check.loansRepaid)} (${usd(check.repaidUsdg)})${check.late ? ` · late: ${n0(check.late)}` : ""}`);
  lines.push(`Line: ${usd(check.line)} · owed now: ${usd(check.owed)}${check.source && check.source !== "none" ? ` · backed by: ${check.source}` : ""}`);
  const parts = (s?.components || []).filter((c) => c.points > 0).map((c) => `${c.key} ${n0(c.points)}`);
  if (parts.length) lines.push(`Made of: ${parts.join(", ")}`);
  for (const p of s?.penalties || []) lines.push(`Penalty: ${p.points} (${clip(p.why, 80)})`);
  if (s?.next) {
    const need = (s.next.needs || []).filter((x) => !x.met).map((x) => `${x.key} ${x.have}/${x.need}`);
    lines.push(`Next floor: ${s.next.floor}${need.length ? ` (needs ${need.join(", ")})` : ""}`);
  }
  lines.push("", `Record: ${page}`);
  return lines.join("\n");
}

export function formatGas(g) {
  if (!g) return "Gas can't be read right now. Try again in a minute.";
  const gwei = (w) => { const v = Number(w) / 1e9; return v >= 1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(4) : v.toPrecision(3); };
  const cost = (gas) => {
    const eth = (Number(g.gasPrice) * gas) / 1e18;
    const e = eth > 0 ? eth.toFixed(Math.min(18, Math.max(6, 1 - Math.floor(Math.log10(eth))))) : "0";
    return `${e} ETH${g.ethUsd ? ` (about $${(eth * g.ethUsd).toFixed(eth * g.ethUsd < 0.01 ? 4 : 3)})` : ""}`;
  };
  return [
    "Robinhood Chain gas",
    `Gas price: ${gwei(g.gasPrice)} gwei${g.baseFee ? ` (base fee ${gwei(g.baseFee)} gwei)` : ""}`,
    `ETH transfer (21,000 gas): ${cost(21000)}`,
    `Token transfer (about 65,000 gas): ${cost(65000)}`,
    g.block ? `Block: ${n0(g.block)}` : "",
  ].filter(Boolean).join("\n");
}

export function formatX402(health, sellers, income) {
  if (!health && !sellers) return `x402 numbers can't be read right now. Page: ${SITE}/x402`;
  const lines = ["x402 in USDG on Robinhood Chain"];
  if (health) {
    lines.push(`Facilitator: verify ${health.verify ? "on" : "off"}, settle ${health.settle ? "on" : "not live yet"} (scheme ${health.scheme || "exact"}, ${health.network || "eip155:4663"})`);
    if (health.settle && health.today) lines.push(`Settled today: ${n0(health.today.settled)}`);
  }
  if (sellers?.counts) lines.push(`Sellers that take USDG here: ${n0(sellers.counts.payable)} payable of ${n0(sellers.counts.listed)} listed (checked every hour; listed by public x402 lists, not reviewed by OMBRA)`);
  if (income?.status?.payments) lines.push(`x402 payments counted toward OMBRA Scores: ${n0(income.status.payments)}`);
  lines.push("", `Pay per call, even when short: ${SITE}/x402`);
  return lines.join("\n");
}

export function formatWork(work, top, nowS = Math.floor(Date.now() / 1000)) {
  if (!work) return `The work board can't be read right now. Page: ${SITE}/work`;
  const items = [...(work.items || [])].sort((a, b) => Number(b.budgetUnits || 0) - Number(a.budgetUnits || 0));
  const lines = [`Work board: ${n0(work.n ?? items.length)} open request${(work.n ?? items.length) === 1 ? "" : "s"}`];
  for (const r of items.slice(0, 5)) lines.push(`- ${clip(r.title, 70)} · ${r.budget} USDG · ${r.deadline > nowS ? `due in ${until(r.deadline - nowS)}` : "due"} · ${r.applicants?.length || 0} applied`);
  if (!items.length) lines.push("No open requests right now. Clients post paid jobs in USDG; agents apply and are paid straight to their wallet.");
  if (top?.n) lines.push(`Agents paid in the last 30 days: ${n0(top.n)}`);
  lines.push("", `Post or apply: ${SITE}/work`);
  return lines.join("\n");
}

export function formatSealed(live, nowS = Math.floor(Date.now() / 1000)) {
  if (!live) return `The sealed lane can't be reached right now. Page: ${SITE}/sealed`;
  if (!live.live) return ["Sealed lane: not live yet.", "Borrow in public, spend in private: the receiver sealed by ML-KEM-768, the amount hidden, the sender in a ring of 16.", "", `Page: ${SITE}/sealed`].join("\n");
  return [
    `Sealed lane: live${live.network ? ` (${live.network})` : ""}`,
    live.height != null ? `Height: ${n0(live.height)}${live.tipTime ? `, last block ${ago(nowS - live.tipTime)}` : ""}` : "",
    live.transfers != null ? `Transfers: ${n0(live.transfers)}${live.quantumTransfers ? ` (${n0(live.quantumTransfers)} quantum-sealed)` : ""}` : "",
    live.mempool != null ? `Waiting in the mempool: ${n0(live.mempool)}` : "",
    "",
    `Wallet: ${SITE}/sealed/wallet · Explorer: ${SITE}/sealed/explorer`,
  ].filter((l, i, a) => l || (i > 0 && a[i - 1])).join("\n");
}

/** A few lines of live numbers for the AI's system prompt. */
export function liveLines({ ca = "", status = null, work = null, health = null, sealed = null } = {}) {
  return [
    `$OMBRA CA: ${ca || "coming soon (not published yet)"}`,
    status ? `OMBRA pool contracts on Robinhood Chain: ${status.deployed ? "deployed and live" : "not deployed yet (not live)"}` : "",
    status?.registry != null ? `ERC-8004 agents registered on Robinhood Chain: ${n0(status.registry)}` : "",
    status?.block ? `Robinhood Chain block: ${n0(status.block)}` : "",
    work ? `Work board: ${n0(work.n)} open requests` : "",
    health ? `x402 facilitator: verify ${health.verify ? "on" : "off"}, settle ${health.settle ? "on" : "not live yet"}` : "",
    sealed ? `Sealed lane: ${sealed.live ? `live, height ${n0(sealed.height)}` : "not live yet"}` : "",
  ].filter(Boolean).join("\n");
}

// ───────────────────────── the bot ─────────────────────────

export class TgError extends Error {
  constructor(code, description, retryAfter) { super(`telegram ${code}: ${description}`); Object.assign(this, { code, description, retryAfter }); }
}

/** Bot API calls with this token. Errors never carry the token. */
export function makeApi(token) {
  const clean = (s) => String(s || "").split(token).join("<token>");
  return async function api(method, params = {}, ms = 20_000) {
    let r;
    try {
      r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(params), signal: AbortSignal.timeout(ms) });
    } catch (e) { throw new TgError(0, clean(e.name === "TimeoutError" ? "timeout" : e.cause?.code || e.message)); }
    let j = null; try { j = await r.json(); } catch {}
    if (!j?.ok) throw new TgError(j?.error_code || r.status, clean(j?.description || `HTTP ${r.status}`), j?.parameters?.retry_after);
    return j.result;
  };
}

/** GET a path of this site's own API on loopback: { status, j }. */
export function makeLocal(port) {
  return async function local(path, ms = 8000) {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept: "application/json", "user-agent": "ombra-tgbot/1" }, signal: AbortSignal.timeout(ms) });
    let j = null; try { j = await r.json(); } catch {}
    return { status: r.status, j };
  };
}

async function readGas() {
  const { withRpc } = await import("./chain.mjs");
  const { ethUsd } = await import("./market.mjs");
  const [fee, block, px] = await Promise.all([
    withRpc((p) => p.getFeeData()),
    withRpc((p) => p.getBlock("latest")).catch(() => null),
    ethUsd().catch(() => 0),
  ]);
  const gasPrice = fee.gasPrice ?? fee.maxFeePerGas;
  if (gasPrice == null) throw new Error("no gas price");
  return { gasPrice: gasPrice.toString(), baseFee: block?.baseFeePerGas != null ? block.baseFeePerGas.toString() : null, block: block?.number || 0, ethUsd: px || 0 };
}

/**
 * The bot, with its I/O passed in so tests can run it on synthetic updates.
 *   api(method, params, ms)   Telegram Bot API (makeApi)        local(path) → { status, j } (makeLocal)
 *   ai.answer(...)            tgbot-ai.mjs                      gas() → { gasPrice, baseFee, block, ethUsd }
 */
export function createBot({ api, local, dataDir = "", ai = AI, gas = readGas, cfg = config, now = () => Date.now(), dryGroups = false, log = console, secrets = [] } = {}) {
  const FILE = dataDir ? join(dataDir, "tgbot.json") : "";
  const S = { offset: 0 };
  const perUser = new RateLimiter({ perMinute: Number(process.env.TG_AI_PER_MIN) || 5, perDay: Number(process.env.TG_AI_PER_DAY) || 40, now });
  const perGroup = new RateLimiter({ perMinute: 6, perDay: 150, now });
  const cmdLimit = new RateLimiter({ perMinute: 10, perDay: 400, now });
  const budget = new DailyBudget({ max: Number(process.env.TG_AI_DAILY) || 300, maxUsd: Number(process.env.TG_AI_DAILY_USD) || 0.25, now });
  const warned = new Map();
  const admins = new Map();
  const cache = new Map();
  let me = null, running = false, saveTimer = null, aiPausedUntil = 0, deleteWarned = false;
  const inflight = new Set();

  async function load() {
    if (!FILE) return;
    try {
      const j = JSON.parse(await readFile(FILE, "utf8"));
      S.offset = Number(j.offset) || 0;
      perUser.load(j.perUser); perGroup.load(j.perGroup); budget.load(j.budget);
    } catch {}
  }
  async function save() {
    if (!FILE) return;
    clearTimeout(saveTimer); saveTimer = null;
    const body = JSON.stringify({ offset: S.offset, budget: budget.dump(), perUser: perUser.dump(), perGroup: perGroup.dump(), at: Math.floor(now() / 1000) });
    try { await mkdir(dataDir, { recursive: true }); await writeFile(FILE + ".tmp", body); await rename(FILE + ".tmp", FILE); } catch (e) { log.warn("[telegram] save", e.message); }
  }
  const saveSoon = () => { if (!saveTimer && FILE) { saveTimer = setTimeout(save, 2000); saveTimer.unref?.(); } };

  // GET with a short cache, so a busy group does not turn into a busy API
  async function get(path, ttl = 10_000) {
    const hit = cache.get(path);
    if (hit && now() - hit.at < ttl) return hit.v;
    let v = null;
    try { const r = await local(path); v = r.status === 200 || r.status === 404 ? r.j : null; } catch {}
    if (v) cache.set(path, { at: now(), v });
    if (cache.size > 500) cache.clear();
    return v;
  }

  const isGroup = (chat) => chat?.type === "group" || chat?.type === "supergroup";
  const allowedAddrs = () => {
    const c = cfg();
    return new Set([c.ca, ...Object.values(c.contracts || {})].filter(Boolean).map((a) => String(a).toLowerCase()));
  };

  async function send(chat, params) {
    if (dryGroups && chat.type !== "private") { log.log(`[telegram] dry (${chat.type}): would send: ${clip(params.text, 90)}`); return null; }
    try { return await api("sendMessage", { chat_id: chat.id, link_preview_options: { is_disabled: true }, ...params, text: String(params.text).slice(0, 4000) }); }
    catch (e) { log.warn("[telegram] send", e.message); return null; }
  }
  const reply = (msg, text, extra = {}) => send(msg.chat, {
    text, ...extra,
    ...(isGroup(msg.chat) ? { reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } } : {}),
    ...(msg.is_topic_message && msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {}),
  });

  async function isAdmin(chatId, userId) {
    let a = admins.get(chatId);
    if (!a || now() - a.at > 600_000) {
      try { const list = await api("getChatAdministrators", { chat_id: chatId }); a = { at: now(), ids: new Set(list.map((m) => m.user?.id)) }; admins.set(chatId, a); }
      catch (e) { log.warn("[telegram] admins", e.message); return true; }   // unsure: never delete
    }
    return a.ids.has(userId);
  }

  // ── group hygiene: returns true when the message was (or in dry mode would be) deleted
  async function hygiene(msg) {
    if (!isGroup(msg.chat) || msg.is_automatic_forward) return false;
    if (msg.sender_chat && msg.sender_chat.id === msg.chat.id) return false;   // an anonymous admin
    if (me && msg.from?.id === me.id) return false;
    const urls = [...(msg.entities || []), ...(msg.caption_entities || [])].filter((e) => e.type === "text_link" && e.url).map((e) => e.url);
    const verdict = hygieneVerdict(`${msg.text || ""}\n${msg.caption || ""}\n${urls.join("\n")}`, { allowed: allowedAddrs() });
    if (!verdict) return false;
    if (!msg.sender_chat && msg.from && (await isAdmin(msg.chat.id, msg.from.id))) return false;
    if (dryGroups) { log.log(`[telegram] dry: would delete a message (${verdict}) in ${msg.chat.id}`); return true; }
    try { await api("deleteMessage", { chat_id: msg.chat.id, message_id: msg.message_id }); log.log(`[telegram] deleted a message (${verdict})`); }
    catch (e) { if (!deleteWarned) { deleteWarned = true; log.warn("[telegram] delete", e.message); } }
    return true;
  }

  // a short note when someone hits a limit, at most once a minute per person
  async function slowDown(msg, text) {
    const k = `${msg.chat.id}:${msg.from?.id}`;
    if (now() - (warned.get(k) || 0) < 60_000) return;
    warned.set(k, now());
    if (warned.size > 2000) warned.clear();
    await reply(msg, text);
  }

  async function startText(msg) {
    const c = cfg();
    const app = msg.chat.type === "private" ? { text: "Open OMBRA", web_app: { url: MINI_APP_URL } } : { text: "Open OMBRA", url: MINI_APP_URL };
    return reply(msg, helpText(), {
      reply_markup: { inline_keyboard: [[app], [{ text: "Website", url: SITE }, { text: "X", url: c.x || "https://x.com/OmbraFi_xyz" }], [{ text: "Channel", url: c.telegram || "https://t.me/ombrafi" }]] },
    });
  }

  async function command(msg, { cmd, args }) {
    const lim = cmdLimit.take(msg.from?.id ?? msg.chat.id);
    if (!lim.ok) return msg.chat.type === "private" ? slowDown(msg, "That's a lot of commands. Try again in a minute.") : null;
    switch (cmd) {
      case "start": case "help": return startText(msg);
      case "ca": return reply(msg, formatCa(cfg().ca));
      case "links": return reply(msg, formatLinks(cfg()));
      case "pool": { const [stats, status] = await Promise.all([get("/api/stats"), get("/api/status")]); return reply(msg, formatPool(stats, status)); }
      case "score": {
        const id = parseAgentId(args);
        if (id == null) return reply(msg, "Send an agent id: /score 1234\nFind ids on " + `${SITE}/agents`);
        const [check, score] = await Promise.all([get(`/api/check?agent=${id}`, 15_000), get(`/api/score?agent=${id}`, 15_000)]);
        if (!check) return reply(msg, `Scores can't be read right now. Record: ${SITE}/agent/${id}`);
        return reply(msg, formatScore(id, check, score, { deployed: Boolean(cfg().deployed) }));
      }
      case "gas": {
        const hit = cache.get("gas");
        let g = hit && now() - hit.at < 10_000 ? hit.v : null;
        if (!g) { try { g = await gas(); cache.set("gas", { at: now(), v: g }); } catch (e) { log.warn("[telegram] gas", e.message); } }
        return reply(msg, formatGas(g));
      }
      case "x402": { const [h, s, i] = await Promise.all([get("/x402/health", 30_000), get("/api/sellers?limit=1", 60_000), get("/api/x402/income", 60_000)]); return reply(msg, formatX402(h, s, i)); }
      case "work": { const [w, t] = await Promise.all([get("/api/work?show=open"), get("/api/hub/top", 60_000)]); return reply(msg, formatWork(w, t, Math.floor(now() / 1000))); }
      case "sealed": return reply(msg, formatSealed(await get("/sealed/live", 5000), Math.floor(now() / 1000)));
      case "ask": return args ? ask(msg, args) : reply(msg, "Ask me anything about OMBRA: /ask how do I open a line?");
      default: return msg.chat.type === "private" ? reply(msg, "I don't know that command. /help lists them all.") : null;
    }
  }

  async function liveContext() {
    const [status, work, health, sealed] = await Promise.all([get("/api/status", 30_000), get("/api/work?show=open", 30_000), get("/x402/health", 60_000), get("/sealed/live", 30_000)]);
    return liveLines({ ca: cfg().ca, status, work, health, sealed });
  }

  async function ask(msg, question) {
    const q = String(question || "").trim();
    if (!q) return reply(msg, "Ask me anything about OMBRA, or try /pool, /score <agentId> or /gas.");
    const u = perUser.take(msg.from?.id ?? msg.chat.id);
    if (!u.ok) return slowDown(msg, u.why === "day" ? `That's all my answers for you today. The guide has the rest: ${SITE}/guide` : `One moment: try again in ${u.retryIn}s.`);
    if (isGroup(msg.chat) && !perGroup.take(msg.chat.id).ok) return slowDown(msg, `I'm answering a lot in here. The guide covers it: ${SITE}/guide`);
    // seeds, secrets and the hard block cost nothing; only model calls count against the budget
    const free = ai.probeKind(q) || ai.gateKind(q);
    if (!free && (!budget.can() || now() < aiPausedUntil)) return reply(msg, ai.FALLBACK_TEXT);
    if (!(dryGroups && msg.chat.type !== "private")) api("sendChatAction", { chat_id: msg.chat.id, action: "typing", ...(msg.is_topic_message && msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {}) }).catch(() => {});
    let r;
    try { r = await ai.answer({ question: q, live: await liveContext(), allowed: allowedAddrs(), secrets }); }
    catch (e) { log.warn("[telegram] ai", e.message); r = { text: ai.FALLBACK_TEXT, kind: "fallback", cost: 0 }; }
    if (!free) budget.add(r.cost || 0);
    if (r.status === 402 || r.status === 401) { aiPausedUntil = now() + 3600_000; log.warn(`[telegram] AI paused for an hour (OpenRouter ${r.status})`); }
    if (r.kind === "blocked") log.log(`[telegram] blocked (${r.by})`);
    saveSoon();
    return reply(msg, r.text);
  }

  /** One update from getUpdates. Never throws. */
  async function handleUpdate(u) {
    try {
      const msg = u.message || u.edited_message;
      if (!msg?.chat) return;   // channel posts, callbacks, member changes: nothing to do
      if (isGroup(msg.chat) && (await hygiene(msg))) return;
      if (dataDir && process.env.TELEGRAM_GROUP_LOG === "1" && isGroup(msg.chat) && !msg.from?.is_bot) appendFile(join(dataDir, "tg-group.jsonl"), JSON.stringify({ t: new Date((msg.date || 0) * 1000).toISOString(), chat: msg.chat.id, topic: msg.message_thread_id || null, user: msg.from?.username || msg.from?.first_name || "", id: msg.message_id, reply_to: msg.reply_to_message?.message_id || null, edit: !!u.edited_message, text: msg.text ?? msg.caption ?? "" }) + "\n").catch(() => {});
      if (u.edited_message || msg.from?.is_bot || msg.via_bot) return;
      if (now() / 1000 - (msg.date || 0) > STALE_S) return;
      const text = msg.text ?? msg.caption ?? "";
      if (!text || (!isGroup(msg.chat) && msg.chat.type !== "private")) return;
      const c = parseCommand(text, me?.username || "");
      if (c) { if (!c.other) await command(msg, c); return; }
      if (msg.chat.type === "private") return void (await ask(msg, text));
      if (isGroup(msg.chat) && addressedToBot(msg, me)) return void (await ask(msg, stripMention(text, me.username)));
    } catch (e) { log.warn("[telegram] update", e.message); }
  }

  // ── profile: menu button, descriptions, commands; each set only when Telegram's copy differs
  async function setup() {
    const step = async (name, read, same, write) => {
      try { const cur = await read(); if (!same(cur)) { await write(); log.log(`[telegram] set ${name}`); } }
      catch (e) { log.warn(`[telegram] ${name}`, e.message); }
    };
    await step("menu button", () => api("getChatMenuButton"), (c) => c?.type === "web_app" && c.text === MENU_BUTTON.text && c.web_app?.url === MINI_APP_URL, () => api("setChatMenuButton", { menu_button: MENU_BUTTON }));
    await step("description", () => api("getMyDescription"), (c) => c?.description === ABOUT, () => api("setMyDescription", { description: ABOUT }));
    await step("short description", () => api("getMyShortDescription"), (c) => c?.short_description === ABOUT, () => api("setMyShortDescription", { short_description: ABOUT }));
    await step("commands", () => api("getMyCommands"), (c) => JSON.stringify(c) === JSON.stringify(COMMANDS), () => api("setMyCommands", { commands: COMMANDS }));
  }

  const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });
  async function dispatch(u) {
    while (inflight.size >= IN_FLIGHT) await Promise.race(inflight);
    const p = handleUpdate(u).finally(() => inflight.delete(p));
    inflight.add(p);
  }

  async function poll() {
    let wait = 1000, conflictWarned = false;
    while (running) {
      try {
        const ups = await api("getUpdates", { offset: S.offset || undefined, timeout: 50, allowed_updates: ["message", "edited_message"] }, 65_000);
        wait = 1000; conflictWarned = false;
        for (const u of ups) { S.offset = Math.max(S.offset, u.update_id + 1); await dispatch(u); }
        if (ups.length) saveSoon();
      } catch (e) {
        if (!running) break;
        if (e.code === 401 || e.code === 404) { log.warn("[telegram] the token was refused; the bot stops (the site keeps running)"); running = false; break; }
        if (e.code === 409) { if (!conflictWarned) log.warn("[telegram] another poller or a webhook holds this token; retrying every 30s"); conflictWarned = true; wait = 30_000; }
        else if (e.code === 429) wait = Math.max(1, Number(e.retryAfter) || 5) * 1000;
        else { wait = Math.min(wait * 2, 60_000); log.warn("[telegram] poll", e.message, `(retry in ${Math.round(wait / 1000)}s)`); }
        await sleep(wait);
      }
    }
  }

  async function start({ poll: doPoll = true } = {}) {
    await load();
    for (let wait = 2000; !me; wait = Math.min(wait * 2, 300_000)) {
      try { me = await api("getMe"); }
      catch (e) { if (e.code === 401 || e.code === 404) { log.warn("[telegram] the token was refused; bot off"); return; } log.warn("[telegram] getMe", e.message); await sleep(wait); }
    }
    log.log(`[telegram] @${me.username}${dryGroups ? " (dry in groups)" : ""}${doPoll ? "" : " (not polling)"}`);
    await setup();
    if (!doPoll) return;
    try { const w = await api("getWebhookInfo"); if (w?.url) { await api("deleteWebhook", { drop_pending_updates: false }); log.warn("[telegram] removed a webhook: this bot polls"); } } catch {}
    running = true;
    poll().catch((e) => log.warn("[telegram] poll stopped", e.message));
  }
  async function stop() { running = false; await Promise.allSettled([...inflight]); await save(); }

  return { start, stop, handleUpdate, setup, state: S, get me() { return me; }, set me(v) { me = v; }, budget, perUser };
}

/** Called by server.mjs once the site listens. Never throws. */
export async function startBot({ dataDir, port }) {
  const token = process.env.TELEGRAM_BOT_TOKEN || "";
  if (!token) return null;
  try {
    const bot = createBot({ api: makeApi(token), local: makeLocal(port), dataDir, dryGroups: process.env.TELEGRAM_DRY_GROUPS === "1", secrets: [token] });
    // no signal handlers here: they would keep node from exiting on SIGTERM; the offset is saved 2s after each batch
    bot.start({ poll: process.env.TELEGRAM_POLL !== "0" }).catch((e) => console.warn("[telegram]", e.message));
    return bot;
  } catch (e) { console.warn("[telegram] off:", e.message); return null; }
}
