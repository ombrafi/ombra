// The sealed lane lives under ombrafi.xyz/sealed. Its pages are ours (public/src/sealed*.html); its data comes from the
// OMBRA sealed node, which listens on loopback only (OMBRA_SEALED_NODE, default http://127.0.0.1:9350) and is never
// exposed on its own. This module is the only way in:
//   /sealed/api/*   → <node>/api/*    every method, body and status passed through; /api/events streams (SSE)
//   /sealed/mcp     → <node>/mcp      the node's read-only agent tools (the site's own /mcp stays the credit tools)
//   /sealed/live    answered here: 200 { live, ... /api/status } so a page can ask "is the network up" without a 503
// When the node is down every proxied path answers 503 JSON. The node must run with TRUST_PROXY=1: it reads the
// visitor's address (faucet and rate limits) from the x-forwarded-for this proxy sets, never from the visitor.
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const NODE = new URL((process.env.OMBRA_SEALED_NODE || "http://127.0.0.1:9350").replace(/\/+$/, "") + "/");
const send = (http) => (NODE.protocol === "https:" ? httpsRequest : httpRequest)(http);
const MAX_BODY = 1_000_000;
// hop-by-hop headers never cross a proxy; host and the forwarding headers are set here
const DROP_REQ = new Set(["host", "connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "x-real-ip", "cookie", "authorization"]);
const DROP_RES = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "trailer", "proxy-connection"]);

const down = (res, why = "The sealed network is not live yet.") => {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(503, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "retry-after": "20" });
  res.end(JSON.stringify({ error: why, live: false }));
};
// the visitor: Cloudflare's header first (the tunnel sets it), then the first forwarded hop, then the socket
const visitor = (req) => String(req.headers["cf-connecting-ip"] || "").trim() || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "";

function forward(req, res, target, { stream = false } = {}) {
  return new Promise((done) => {
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!DROP_REQ.has(k.toLowerCase())) headers[k] = v;
    headers["x-forwarded-for"] = visitor(req);
    headers["x-forwarded-proto"] = "https";
    headers.host = NODE.host;
    const up = send({ protocol: NODE.protocol, hostname: NODE.hostname, port: NODE.port, method: req.method, path: target, headers, timeout: stream ? 0 : 30_000 });
    let finished = false;
    const end = () => { if (!finished) { finished = true; done(); } };
    up.on("response", (r) => {
      const out = {};
      for (const [k, v] of Object.entries(r.headers)) if (!DROP_RES.has(k.toLowerCase())) out[k] = v;
      // a redirect from the node names its own paths: keep the visitor under /sealed
      if (typeof out.location === "string" && out.location.startsWith("/") && !out.location.startsWith("//")) out.location = "/sealed" + out.location;
      const sse = /^text\/event-stream/i.test(String(r.headers["content-type"] || ""));
      if (sse) { out["cache-control"] = "no-store, no-transform"; out["x-accel-buffering"] = "no"; delete out["content-length"]; }
      res.writeHead(r.statusCode || 502, out);
      if (sse) { res.socket?.setNoDelay(true); res.flushHeaders?.(); }
      r.pipe(res);
      r.on("end", end);
      r.on("error", () => { res.destroy(); end(); });
    });
    up.on("timeout", () => up.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    up.on("error", (e) => { if (!res.headersSent) down(res, e.code === "ETIMEDOUT" ? "The sealed network did not answer in time." : undefined); else res.destroy(); end(); });
    // the visitor left (a closed tab ends its event stream): close the node's side too
    res.on("close", () => { if (!res.writableFinished) up.destroy(); end(); });
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") { up.end(); return; }
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { up.destroy(); if (!res.headersSent) { res.writeHead(413, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify({ error: "body too large" })); } req.destroy(); end(); return; }
      up.write(c);
    });
    req.on("end", () => up.end());
    req.on("error", () => { up.destroy(); end(); });
  });
}

// GET <node>/api/status (network, height, counts), kept for a few seconds: what /sealed/live answers
let liveAt = 0, liveVal = null, liveP = null;
function probe() {
  return new Promise((resolve) => {
    const r = send({ protocol: NODE.protocol, hostname: NODE.hostname, port: NODE.port, method: "GET", path: "/api/status", headers: { host: NODE.host, accept: "application/json" }, timeout: 2500 });
    r.on("response", (x) => {
      let b = "";
      x.setEncoding("utf8");
      x.on("data", (c) => { if (b.length < 20_000) b += c; });
      x.on("end", () => { try { resolve(x.statusCode === 200 ? { live: true, ...JSON.parse(b) } : { live: false }); } catch { resolve({ live: false }); } });
    });
    r.on("timeout", () => r.destroy());
    r.on("error", () => resolve({ live: false }));
    r.end();
  });
}
async function live() {
  if (liveVal && Date.now() - liveAt < 4000) return liveVal;
  liveP ||= probe().then((v) => { liveVal = v; liveAt = Date.now(); liveP = null; return v; });
  return liveP;
}

/** Handles /sealed/api/*, /sealed/mcp and /sealed/live; returns false for every other path. */
export async function handleSealed(req, res, url) {
  const p = url.pathname;
  if (p === "/sealed/live") {
    const v = await live();
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : JSON.stringify(v));
    return true;
  }
  let target = null;
  if (p.startsWith("/sealed/api/")) target = p.slice("/sealed".length);
  else if (p === "/sealed/mcp" || p === "/sealed/mcp/") target = "/mcp";
  if (!target) return false;
  if (!/^[A-Z]+$/.test(req.method) || !["GET", "HEAD", "POST", "OPTIONS"].includes(req.method)) {
    res.writeHead(405, { allow: "GET, HEAD, POST, OPTIONS", "content-type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: "method not allowed" }));
    return true;
  }
  await forward(req, res, target + url.search, { stream: target === "/api/events" });
  return true;
}
