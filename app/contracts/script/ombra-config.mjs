#!/usr/bin/env node
// Writes OUR Robinhood Chain (4663) deployment into every file the server, the site, the SDK and the bridge read, in one
// step. Block numbers come from the broadcast receipts (Robinhood Chain is Arbitrum Orbit: block.number inside a
// contract is the L1 block, never use it for log scans).
//
//   node contracts/script/ombra-config.mjs --clear                 before launch: no original addresses anywhere
//   node contracts/script/ombra-config.mjs                         after Phase A (and again after Phase B / the bridge)
//   node contracts/script/ombra-config.mjs --out /tmp/x --rpc http://127.0.0.1:8547 \
//        --a deployments/fork/ombra-a-4663.json --b deployments/fork/ombra-b-4663.json \
//        --broadcast-a deployments/fork/broadcast/OmbraA.s.sol/4663/run-latest.json \
//        --broadcast-b deployments/fork/broadcast/OmbraB.s.sol/4663/run-latest.json --bridge <bridge json>   (test)
//
// Inputs (paths relative to app/contracts; defaults are the mainnet outputs):
//   --a            deployments/ombra-a-4663.json (OmbraA.s.sol)          required unless --clear
//   --b            deployments/ombra-b-4663.json (OmbraB.s.sol)          used when the file exists
//   --broadcast-a  broadcast/OmbraA.s.sol/4663/run-latest.json           receipts → deploy blocks
//   --broadcast-b  broadcast/OmbraB.s.sol/4663/run-latest.json
//   --bridge       ../../sealed/config/bridge-4663.json (written by sealed/tools/deploy-bridge.mjs --go)
//   --rpc          https://robinhood-rpc.publicnode.com: every address must have code there (--no-check skips)
//   --out <dir>    write the files under <dir> (same relative paths) instead of in place
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, isAddress } from "ethers";

const CONTRACTS = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = resolve(CONTRACTS, "..");
const ROOT = resolve(APP, "..");
const args = process.argv.slice(2);
const flag = (k) => args.includes(`--${k}`);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const inC = (p) => resolve(CONTRACTS, p);
const CLEAR = flag("clear");
const OUT = opt("out") ? resolve(opt("out")) : null;
const RPC = opt("rpc", "https://robinhood-rpc.publicnode.com");
const CHECK = !flag("no-check") && !CLEAR;

const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const REPUTATION = "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63";
const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";
const OPERATOR = "0x349bD2b47C4B5Cf60c1810933687000e2F313b85";

const die = (m) => { console.error(`✗ ${m}`); process.exit(1); };
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const A = (x) => (typeof x === "string" && isAddress(x) && !/^0x0{40}$/i.test(x) ? getAddress(x) : "");
const target = (rel) => (OUT ? join(OUT, rel) : join(ROOT, rel));
const source = (rel) => join(ROOT, rel);
const written = [];
function put(rel, text) {
  const f = target(rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, text);
  written.push(rel);
}
// edit a file that exists in the repo: read from the repo (or from --out if this run already wrote it), write to target
const current = (rel) => readFileSync(existsSync(target(rel)) ? target(rel) : source(rel), "utf8");
function edit(rel, fn) {
  const before = current(rel);
  const after = fn(before);
  if (after === before && !OUT) return;
  put(rel, after);
}

// ── inputs
let a = {}, b = {}, bridge = null;
const blocks = {};
if (!CLEAR) {
  const aFile = inC(opt("a", "deployments/ombra-a-4663.json"));
  if (!existsSync(aFile)) die(`no Phase A output at ${aFile}`);
  a = readJson(aFile);
  const bFile = inC(opt("b", "deployments/ombra-b-4663.json"));
  if (existsSync(bFile)) b = readJson(bFile);
  else if (opt("b")) die(`no Phase B output at ${bFile}`);
  for (const [k, v] of Object.entries({ a, b })) if (Object.keys(v).length && Number(v.chainId) !== 4663) die(`Phase ${k.toUpperCase()} output is for chain ${v.chainId}, not 4663`);

  // receipts → the L2 block each contract was created in
  const receiptBlocks = (file, need) => {
    if (!existsSync(file)) die(`no broadcast at ${file} (the deploy blocks come from its receipts)`);
    const r = readJson(file);
    const byHash = new Map((r.receipts || []).map((x) => [String(x.transactionHash).toLowerCase(), Number(BigInt(x.blockNumber))]));
    const out = {};
    for (const t of r.transactions || []) {
      const blk = byHash.get(String(t.hash).toLowerCase());
      if (!blk) continue;
      // a CALL row names the contract it calls in contractAddress too: only creations count
      const made = /^CREATE/.test(t.transactionType || "") ? [t.contractAddress] : [];
      for (const c of [...made, ...(t.additionalContracts || []).map((x) => x.address)]) if (A(c)) out[A(c).toLowerCase()] ??= blk;
    }
    for (const x of r.receipts || []) {
      if (Number(BigInt(x.status ?? 1)) !== 1) die(`${file}: tx ${x.transactionHash} failed`);
      if (A(x.contractAddress)) out[A(x.contractAddress).toLowerCase()] ??= Number(BigInt(x.blockNumber));
    }
    for (const [k, addr] of Object.entries(need)) if (A(addr) && !out[A(addr).toLowerCase()]) die(`${file}: ${k} ${addr} was not created in this broadcast (wrong file?)`);
    return out;
  };
  const ra = receiptBlocks(inC(opt("broadcast-a", "broadcast/OmbraA.s.sol/4663/run-latest.json")), { pool: a.pool, stockVault3: a.stockVault3, timelock: a.timelock });
  const rb = b.token ? receiptBlocks(inC(opt("broadcast-b", "broadcast/OmbraB.s.sol/4663/run-latest.json")), { feeSplitter: b.feeSplitter, seatVault2: b.seatVault2 }) : {};
  const blk = (addr) => (A(addr) ? ra[A(addr).toLowerCase()] ?? rb[A(addr).toLowerCase()] ?? 0 : 0);
  for (const k of ["pool", "stockVault3", "stockFunder3", "ethosLane", "autoRepay", "computeDesk", "treasury"]) blocks[k] = blk(a[k]);
  for (const k of ["feeSplitter", "seatFunder", "seatVault2", "dailySplit", "buyAndBack", "revenueRouter"]) if (b[k]) blocks[k] = blk(b[k]);
  if (!blocks.pool) die("no block for the pool");

  const bf = resolve(CONTRACTS, opt("bridge", join(ROOT, "sealed/config/bridge-4663.json")));
  if (existsSync(bf)) {
    bridge = readJson(bf);
    if (Number(bridge.chainId) !== 4663 || !A(bridge.contract) || !Number(bridge.startBlock)) die(`${bf} is not a 4663 bridge config`);
    if (A(bridge.operator) !== getAddress(OPERATOR)) die(`${bf}: operator ${bridge.operator} is not ours (${OPERATOR})`);
  } else if (opt("bridge")) die(`no bridge config at ${bf}`);
}

// ── every address we will publish must be a contract on the chain the site reads
if (CHECK) {
  const list = Object.entries({ ...a, ...b, ...(bridge ? { bridge: bridge.contract } : {}) })
    .filter(([k, v]) => A(v) && !["deployer", "payout", "keeper", "guardian", "proposer", "inviteSigner", "attester", "providerPayout", "team", "gpuWallet"].includes(k));
  const body = list.map(([, v], id) => ({ jsonrpc: "2.0", id, method: "eth_getCode", params: [v, "latest"] }));
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch((e) => die(`${RPC}: ${e.message}`));
  const empty = (Array.isArray(res) ? res : []).filter((x) => !x.result || x.result === "0x").map((x) => list[x.id].join(" "));
  if (!Array.isArray(res) || res.length !== list.length) die(`${RPC} did not answer the code check (use another --rpc)`);
  if (empty.length) die(`no contract on ${RPC} at:\n  ${empty.join("\n  ")}\n(fork output against a mainnet RPC? use --rpc of the chain these came from)`);
  console.log(`✓ ${list.length} addresses have code on ${RPC}`);
}

// ── app/config/deployments.json: the server's address book (re-read every 3 s, no restart)
const ours = CLEAR ? {} : {
  registry: REGISTRY, usdg: USDG, multicall: MULTICALL, reputation: REPUTATION,
  pool: A(a.pool), lens: A(a.lens), inviteBond: A(a.inviteBond), treasury: A(a.treasury),
  // first-generation vaults never existed here: empty keys, so nothing original is shown in their place
  stockVault: "", stockVaultV1: "", seatVault: "", seatOracle: "", stockFunder: "", safe: "",
  fromBlock: blocks.pool,
  v2: {
    autoRepay: A(a.autoRepay), lineKey: A(a.lineKey), agentLease: A(a.agentLease), incomeRouter: A(a.incomeRouter), ethosLane: A(a.ethosLane),
    tokenSeatVault: "", poolSteward: "", revenueRouter: A(b.revenueRouter), buyAndBack: A(b.buyAndBack),
    dailySplit: A(b.dailySplit), dailyFeeder: A(b.dailyFeeder), timelock: "", fromBlock: blocks.autoRepay || blocks.pool,
  },
  computeDesk: A(a.computeDesk), feeSplitter: A(b.feeSplitter), seatFunder: A(b.seatFunder), poolPrice: A(b.poolPrice),
  timelock: A(a.timelock), guard: A(a.guard),
  seatVault2: A(b.seatVault2), seatMarket: A(b.seatMarket), seatSeller: A(b.seatSeller),
  stockVault3: A(a.stockVault3), stockFunder3: A(a.stockFunder3),
  buyPrice: A(b.buyPrice), buyRouter: A(b.buyRouter),
  vaultsV3Block: blocks.stockVault3 || blocks.pool,
  seatFundHold: false,
  deployer: A(a.deployer),
  token: A(b.token),
  blocks: Object.fromEntries(Object.entries(blocks).filter(([, v]) => v)),
  bridge: bridge ? { contract: A(bridge.contract), startBlock: Number(bridge.startBlock), owner: A(bridge.owner), operator: A(bridge.operator) } : undefined,
};
if (CLEAR) Object.assign(ours, {
  registry: REGISTRY, usdg: USDG, multicall: MULTICALL, reputation: REPUTATION,
  pool: "", lens: "", inviteBond: "", treasury: "", stockVault: "", stockVaultV1: "", seatVault: "", seatOracle: "", fromBlock: 0,
  v2: { autoRepay: "", lineKey: "", agentLease: "", incomeRouter: "", ethosLane: "", tokenSeatVault: "", poolSteward: "", revenueRouter: "", buyAndBack: "", dailySplit: "", dailyFeeder: "", timelock: "", fromBlock: 0 },
  computeDesk: "", feeSplitter: "", seatFunder: "", stockFunder: "", poolPrice: "", timelock: "", safe: "", guard: "",
  seatVault2: "", seatMarket: "", seatSeller: "", stockVault3: "", stockFunder3: "", vaultsV3Block: 0, seatFundHold: false, deployer: "", blocks: {},
});
{
  const rel = "app/config/deployments.json";
  const all = JSON.parse(current(rel));
  all["4663"] = ours;
  put(rel, JSON.stringify(all, null, 2) + "\n");
}

// ── app/config/site.json: the CA ("" until the token exists)
edit("app/config/site.json", (t) => { const s = JSON.parse(t); s.ca = CLEAR ? "" : A(b.token) || A(s.ca) || ""; return JSON.stringify(s, null, 2) + "\n"; });

// ── app/packages/sdk/index.mjs: DEPLOYMENTS[4663]
edit("app/packages/sdk/index.mjs", (t) => {
  const re = /( {2}4663: \{\n)([\s\S]*?)(\n {2}\},\n\}\);)/;
  if (!re.test(t)) die("sdk/index.mjs: DEPLOYMENTS[4663] block not found");
  const q = (v) => JSON.stringify(v ?? "");
  const body = [
    `    name: "Robinhood Chain",`, `    rpc: "https://rpc.mainnet.chain.robinhood.com",`, `    api: "https://ombrafi.xyz",`,
    `    fromBlock: ${ours.fromBlock || 0},`,
    `    registry: ${q(REGISTRY)},`, `    usdg: ${q(USDG)},`,
    `    pool: ${q(ours.pool)},`, `    lens: ${q(ours.lens)},`, `    inviteBond: ${q(ours.inviteBond)},`, `    treasury: ${q(ours.treasury)},`,
    `    stockVault: "",`, `    seatVault: "",`, `    seatVault2: ${q(ours.seatVault2)},`, `    stockVault3: ${q(ours.stockVault3)},`,
  ].join("\n");
  return t.replace(re, `$1${body}$3`);
});

// ── app/integrations/virtuals-acp/src/jobs.mjs and app/packages/x402/src/usdg.mjs: the pool and its first block
edit("app/integrations/virtuals-acp/src/jobs.mjs", (t) => t.replace(/(\n {2}pool: )"[^"]*"(,)/, `$1"${ours.pool || ""}"$2`));
edit("app/packages/x402/src/usdg.mjs", (t) => t.replace(/export const FROM_BLOCK = \d+;/, `export const FROM_BLOCK = ${ours.fromBlock || 0};`));

// ── app/README.md: the contracts table
edit("app/README.md", (t) => {
  const re = /(## Contracts \(Robinhood Chain mainnet, chain 4663\)\n\n)([\s\S]*?)(The contracts are experimental)/;
  if (!re.test(t)) die("README.md: Contracts section not found");
  if (CLEAR || !ours.pool) return t.replace(re, `$1Not deployed yet. The addresses appear here, and at [ombrafi.xyz/protocol](https://ombrafi.xyz/protocol#addresses), once the contracts are live.\n\nUSDG: \`${USDG}\`. ERC-8004 identity registry: \`${REGISTRY}\`.\n\n$3`);
  const row = (name, v) => `| ${name} | ${v ? "`" + v + "`" : "not deployed yet"} |`;
  const rows = [
    row("OmbraPool", ours.pool), row("OmbraLens", ours.lens), row("InviteBond", ours.inviteBond), row("TreasurySponsor", ours.treasury),
    row("SeatVault2 ($OMBRA lines)", ours.seatVault2), row("StockVault3 (stock token lines)", ours.stockVault3), row("EthosLane", ours.v2.ethosLane),
    row("ComputeDesk (prepaid GPU hours)", ours.computeDesk), row("RevenueRouter (fee engine)", ours.v2.revenueRouter), row("BuyAndBack (fee engine)", ours.v2.buyAndBack),
    row("OmbraFeeSplitter (creator fee)", ours.feeSplitter), row(`TimelockController (${Math.round(Number(a.delay || 172800) / 3600)} hours)`, ours.timelock), row("OmbraGuard", ours.guard),
    ...(ours.bridge ? [row("OmbraBridge (Robinhood Chain ⇄ OMBRA)", ours.bridge.contract)] : []),
  ];
  const text = `| Contract | Address |\n|---|---|\n${rows.join("\n")}\n\nThe full list is at [ombrafi.xyz/protocol](https://ombrafi.xyz/protocol#addresses).\n\n` +
    `The pool was deployed at block ${ours.fromBlock.toLocaleString("en-US")}. Source on [Sourcify](https://repo.sourcify.dev/4663/${ours.pool}).\n` +
    `USDG: \`${USDG}\`. ERC-8004 identity registry: \`${REGISTRY}\`.\n\n`;
  return t.replace(re, `$1${text}$3`);
});

// ── sealed: config/bridge-4663.json (deploy-bridge.mjs --go refuses to run while it exists) and the README line
{
  const rel = "sealed/config/bridge-4663.json";
  if (CLEAR) {
    if (OUT) put(rel + ".removed", "removed by ombra-config.mjs --clear\n");
    else if (existsSync(source(rel))) { rmSync(source(rel)); written.push(rel + " (removed)"); }
  } else if (bridge) {
    const same = !OUT && existsSync(source(rel)) && JSON.stringify(readJson(source(rel))) === JSON.stringify(bridge);
    if (!same) put(rel, JSON.stringify({ chainId: 4663, contract: A(bridge.contract), startBlock: Number(bridge.startBlock), owner: A(bridge.owner), operator: A(bridge.operator), tokens: (bridge.tokens || []).map(A) }, null, 1) + "\n");
  }
}
edit("sealed/README.md", (t) => {
  const re = /Deployed on Robinhood Chain at `0x[0-9a-fA-F]{40}` \(\[source verified on Blockscout\]\(https:\/\/robinhoodchain\.blockscout\.com\/address\/0x[0-9a-fA-F]{40}\?tab=contract\)\), paused until Mainnet Beta\.|Not deployed on Robinhood Chain yet\.|Deployed on Robinhood Chain at `0x[0-9a-fA-F]{40}` \(\[source on Blockscout\]\(https:\/\/robinhoodchain\.blockscout\.com\/address\/0x[0-9a-fA-F]{40}\?tab=contract\)\)\./;
  if (!re.test(t)) return t;
  const c = bridge && A(bridge.contract);
  return t.replace(re, c ? `Deployed on Robinhood Chain at \`${c}\` ([source on Blockscout](https://robinhoodchain.blockscout.com/address/${c}?tab=contract)).` : "Not deployed on Robinhood Chain yet.");
});

console.log(`${CLEAR ? "cleared" : "wrote"} (${OUT ? "into " + OUT : "in place"}):\n  ${written.join("\n  ") || "nothing changed"}`);
if (!CLEAR) console.log(`blocks: ${JSON.stringify(ours.blocks)}${ours.bridge ? ` · bridge ${ours.bridge.contract} from ${ours.bridge.startBlock}` : ""}`);
