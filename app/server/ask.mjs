// Ask Ombra, the app's side panel: POST /api/ask { question } → { answer }. Same brain and same hard-block gate as the
// Telegram bot (server/tgbot-ai.mjs), grounded in the site's own texts and live numbers. Per-visitor limits and a shared
// daily budget keep the cost tiny; when the model is unavailable it answers with the guide link.
import { config } from "./config.mjs";
import * as AI from "./tgbot-ai.mjs";
import { liveLines } from "./tgbot.mjs";

const PER_MIN = 4, PER_DAY = 30, DAILY_ANSWERS = Number(process.env.ASK_DAILY || 400), DAILY_USD = Number(process.env.ASK_DAILY_USD || 0.25);
const hits = new Map();   // ip → { min: [ts], day, count }
let day = "", spent = 0, answers = 0, pausedUntil = 0;
const cache = new Map();
const port = () => Number(process.env.PORT || 9330);

export function initAsk() {}

function today() { return new Date().toISOString().slice(0, 10); }
function take(ip) {
  const now = Date.now(), d = today();
  if (d !== day) { day = d; spent = 0; answers = 0; hits.clear(); }
  const h = hits.get(ip) || { min: [], count: 0 };
  h.min = h.min.filter((t) => now - t < 60_000);
  if (h.count >= PER_DAY) return { ok: false, retryAfter: 3600 };
  if (h.min.length >= PER_MIN) return { ok: false, retryAfter: Math.ceil((60_000 - (now - h.min[0])) / 1000) };
  h.min.push(now); h.count++; hits.set(ip, h);
  return { ok: true };
}

async function get(path, ttl = 30_000) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  let v = null;
  try {
    const r = await fetch(`http://127.0.0.1:${port()}${path}`, { headers: { accept: "application/json", "user-agent": "ombra-ask/1" }, signal: AbortSignal.timeout(8000) });
    v = r.status === 200 || r.status === 404 ? await r.json().catch(() => null) : null;
  } catch {}
  cache.set(path, { at: Date.now(), v });
  return v;
}

async function readBody(req, max = 4096) {
  let size = 0; const parts = [];
  for await (const c of req) { size += c.length; if (size > max) throw new Error("too large"); parts.push(c); }
  return JSON.parse(Buffer.concat(parts).toString("utf8") || "{}");
}

export async function handleAsk(req, res, url, send) {
  if (url.pathname !== "/api/ask") return false;
  if (req.method !== "POST") { send(res, 405, { error: "POST a question." }); return true; }
  let body;
  try { body = await readBody(req); } catch { send(res, 400, { error: "That question didn't come through. Try a shorter one." }); return true; }
  const q = String(body?.question || "").trim().slice(0, 800);
  if (!q) { send(res, 400, { error: "Ask a question first." }); return true; }
  const ip = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress || "?").trim();
  const t = take(ip);
  if (!t.ok) { send(res, 429, { error: "That's a lot of questions at once.", retryAfter: t.retryAfter }); return true; }
  const free = AI.probeKind(q) || AI.gateKind(q);
  if (!free && (answers >= DAILY_ANSWERS || spent >= DAILY_USD || Date.now() < pausedUntil)) { send(res, 200, { answer: AI.FALLBACK_TEXT }); return true; }
  const c = config();
  const allowed = new Set([c.ca, ...Object.values(c.contracts || {})].filter(Boolean).map((a) => String(a).toLowerCase()));
  let r;
  try {
    const [status, work, health, sealed] = await Promise.all([get("/api/status"), get("/api/work?show=open"), get("/x402/health", 60_000), get("/sealed/live")]);
    r = await AI.answer({ question: q, live: liveLines({ ca: c.ca, status, work, health, sealed }), allowed });
  } catch (e) {
    console.warn("[ask]", e.message);
    if (/402|401|credit|key/i.test(e.message)) pausedUntil = Date.now() + 3600_000;
    r = { text: AI.FALLBACK_TEXT, cost: 0 };
  }
  spent += Number(r?.cost || 0); if (!free) answers++;
  send(res, 200, { answer: String(r?.text || AI.FALLBACK_TEXT) });
  return true;
}
