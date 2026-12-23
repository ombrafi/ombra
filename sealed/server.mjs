// OMBRA sealed lane — node, API, MCP, miner and faucet in one program (pages: ombrafi.xyz/sealed, in app/).
//   npm start                → http://127.0.0.1:9350
//   PUBLIC=1                 → public rate limits (faucet, API)
//   MINER=0 | MINER_THREADS=2 | MINER_DUTY=0.5
//   PEER=<url of a public node>  → follow it and verify everything locally
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { Chain } from "./lib/chain.mjs";
import { powHash } from "./server/pow.mjs";
import { startMiner } from "./server/miner.mjs";
import { NodeWallet, loadSeed } from "./server/wallet.mjs";
import { createApi } from "./server/api.mjs";
import { startSync } from "./server/sync.mjs";
import { createMcpEndpoint } from "./server/mcp.mjs";
import { startBridge } from "./server/bridge.mjs";
import { siteConfig } from "./server/config.mjs";
import { PARAMS, useNetwork, applyGenesisParams } from "./lib/params.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const PORT = +(process.env.PORT || 9350);
const HOST = process.env.HOST || "127.0.0.1";
const PUBLIC = process.env.PUBLIC === "1";
const PEER = process.env.PEER || "";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// NETWORK=testnet (default, the public testnet) | beta (OMBRA + USDG). Each network keeps its own data folder.
useNetwork(process.env.NETWORK || "testnet");
const genesisFile = process.env.GENESIS_FILE || join(HERE, "config", `genesis-${PARAMS.profile}.json`);
const genesisJson = PARAMS.multiAsset && existsSync(genesisFile) ? JSON.parse(readFileSync(genesisFile, "utf8")) : null;
if (genesisJson?.params) applyGenesisParams({ network: genesisJson.network, ...genesisJson.params }); // time, note, mining fund
const genesis = genesisJson?.txs || [];
const chain = new Chain({ dataDir: process.env.DATA_DIR || join(HERE, PARAMS.profile === "testnet" ? "data" : `data-${PARAMS.profile}`), pow: powHash, log, genesis });
let faucet = null, miner = null, peer = null;
// the testnet runs a faucet unless FAUCET=0; a multi-asset network only with FAUCET=1 (never on Mainnet Beta)
const faucetOn = PARAMS.multiAsset ? process.env.FAUCET === "1" : process.env.FAUCET !== "0";
if (!PEER && faucetOn) {
  const seed = loadSeed(process.env.FAUCET_SEED_FILE || join(homedir(), ".config", "ombra", "faucet.seed"));
  faucet = new NodeWallet(chain, seed, { log });
}
const minerOn = process.env.MINER ? process.env.MINER !== "0" : !PEER;
if (minerOn) {
  const address = process.env.MINER_ADDRESS || faucet?.address;
  if (!address) log("[miner] off: set MINER_ADDRESS (no faucet wallet to pay)");
  if (address) miner = startMiner(chain, { address, threads: +(process.env.MINER_THREADS || 1), duty: +(process.env.MINER_DUTY || 1), log });
}
if (PEER) peer = startSync(chain, PEER, { log });
const api = createApi({ chain, miner, faucet, peer, trustProxy: process.env.TRUST_PROXY === "1", isPublic: PUBLIC, log });
// /mcp: read-only tools for AI agents, answered from this node's own API
const mcp = createMcpEndpoint({ base: `http://127.0.0.1:${PORT}`, trustProxy: process.env.TRUST_PROXY === "1" });
// BRIDGE=1 (multi-asset networks): the Robinhood Chain bridge, see server/bridge.mjs
let bridge = null;
if (process.env.BRIDGE === "1") {
  const env = process.env, cfg = join(homedir(), ".config", "ombra");
  bridge = await startBridge({
    chain, log, dataDir: env.DATA_DIR || join(HERE, `data-${PARAMS.profile}`),
    rpc: env.BRIDGE_RPC || "https://robinhood-rpc.publicnode.com", publicRpc: env.BRIDGE_PUBLIC_RPC,
    contract: env.BRIDGE_CONTRACT, startBlock: +(env.BRIDGE_START_BLOCK || 0),
    operatorKey: readFileSync(env.BRIDGE_OPERATOR_KEY_FILE || join(cfg, "bridge-operator.key"), "utf8").trim(),
    seedFile: env.BRIDGE_SEED_FILE || join(cfg, "bridge.seed"),
    tokens: (env.BRIDGE_TOKENS || "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168").split(",").map((s) => s.trim()).filter(Boolean),
    rhConfirmations: +(env.BRIDGE_RH_CONFIRMATIONS || 3), pollMs: +(env.BRIDGE_POLL_MS || 4000),
  });
}

// The node serves no pages. Its browser side lives in the OMBRA app at ombrafi.xyz/sealed, which proxies
// /sealed/api/* and /sealed/mcp here; this process listens on 127.0.0.1 and is never exposed on its own.
const SECURITY = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "content-security-policy": "default-src 'none'; frame-ancestors 'none'" };
const json = (req, res, status, body) => {
  const data = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-cache", ...SECURITY });
  res.end(req.method === "HEAD" ? undefined : data);
};

async function serve(req, res) {
  const url = new URL(req.url, "http://x");
  if (bridge && (await bridge.handle(req, res, url))) return;
  if (await api(req, res, url)) return;
  if (await mcp(req, res, url)) return;
  if (url.pathname === "/config.js") {
    const body = `window.SITE=${JSON.stringify(siteConfig(!PUBLIC))};`;
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache", ...SECURITY });
    return res.end(req.method === "HEAD" ? undefined : body);
  }
  if (url.pathname === "/") return json(req, res, 200, { node: "ombra-sealed", network: PARAMS.network, api: "/api/status", mcp: "/mcp", site: "https://ombrafi.xyz/sealed" });
  return json(req, res, 404, { error: "not found" });
}

createServer((req, res) => {
  serve(req, res).catch((e) => {
    log("[serve]", e);
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "internal" }));
  });
}).listen(PORT, HOST, () => log(`OMBRA node → http://${HOST}:${PORT}${PUBLIC ? " (public)" : ""} · height ${chain.tip().height}`));
