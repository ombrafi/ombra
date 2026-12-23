<p align="center"><img src="assets/banner.jpg" alt="OMBRA, private proof-of-work chain" width="100%"></p>

# OMBRA

**A private chain whose payments stay sealed even after quantum computers arrive.**

[Website](https://ombrafi.xyz/sealed) · [X](https://x.com/OmbraFi_xyz) · [Telegram](https://t.me/ombrafi) · Testnet

Every transfer hides the sender (ring of 16, MLSAG), the receiver (one-time keys; ML-KEM-768 capsules on `ombq1`
addresses) and the amount (Pedersen commitments + 48-bit range proofs). Argon2id proof of work, no trusted setup, no
block signers.

Receivers on quantum addresses and amounts are built to stay sealed after Q-day. Senders are not yet: the ring still
rests on elliptic curves, so a future quantum computer could point out which ring member was really spent.

One Node.js program is the node, its API, the MCP endpoint, the faucet and the miner. It serves no pages: the browser
side (wallet, explorer, miner, bridge, Q-Day drill, verify, agents, docs) lives in the OMBRA app at
https://ombrafi.xyz/sealed, which proxies `/sealed/api/*` and `/sealed/mcp` to this node. `npm run build` writes the
browser bundles to `../app/public/js/sealed/vendor/`.

```
npm install
npm start                                  # http://127.0.0.1:9350/api/status — own chain + built-in miner + faucet
PEER=<node url> npm start                  # follow another node, verify every block locally
node tools/miner.mjs --node <url> --address <ombq1… address> --threads 4
```

| Path | What |
|---|---|
| `lib/crypto.mjs` | ristretto255, keys/addresses, one-time outputs, ML-KEM-768, MLSAG, range proofs |
| `lib/tx.mjs` | wire format, canonical encoding, build + verify transfers, block headers |
| `lib/chain.mjs` | SQLite chain state, consensus rules, LWMA difficulty, mempool, rollback |
| `lib/params.mjs` | network profiles (testnet, beta), assets, emission, amount formatting |
| `lib/qday.mjs` | the Q-Day drill: what elliptic-curve secrets open, and what stays sealed |
| `agent/` | the agent wallet: an MCP server with spending limits, and its command line |
| `server/` | HTTP API, built-in miner, node wallets (faucet, bridge), bridge service, peer sync |
| `contracts/` | `OmbraBridge.sol` (Robinhood Chain side of the bridge) and its Foundry tests |
| `tools/` | `build.mjs` (browser bundle), `genesis.mjs` (multi-asset reserve), `miner.mjs`, `deploy-bridge.mjs`, tests below |

## Networks

| Profile | Network id | Coin | Address prefixes |
|---|---|---|---|
| `NETWORK=testnet` (default) | `ombra-testnet-1` | tOMBRA, 8 decimals, no value | `omb1…` (classic), `ombq1…` (quantum) |
| `NETWORK=beta` | `ombra-beta-1` | OMBRA (5 decimals) + USDG (6 decimals) | same |

The testnet genesis is 4 December 2026, 00:00 UTC. A node refuses a data folder from another genesis.

`NETWORK=beta` adds bridged assets next to OMBRA (today: USDG). Every output names its asset in the clear while its
amount and receiver stay sealed. A transfer moves one asset: its ring members, outputs and fee are all of that asset,
and decoys are drawn from that asset's own outputs. The coinbase pays one output per asset it collected fees in. The
reserves a bridge releases from sit in the genesis block with public amounts.

```
node tools/genesis.mjs beta --to faucet --sanc 1000000 --usdg 1000000 --split 64   # writes config/genesis-beta.json
NETWORK=beta PORT=9351 npm start                                                    # keeps its chain in data-beta/
```

## Bridge (Robinhood Chain ⇄ OMBRA)

Deployed on Robinhood Chain at `0xF43Ab84bD1DD918a3b75cB17F5B1A9CaD2f7dEF4` ([source on Blockscout](https://robinhoodchain.blockscout.com/address/0xF43Ab84bD1DD918a3b75cB17F5B1A9CaD2f7dEF4?tab=contract)). `contracts/src/OmbraBridge.sol` holds what is locked on Robinhood Chain. `lock(token, amount, dest)`
takes the tokens (`dest` = sha256 of the receiving OMBRA address); the node's bridge service (`server/bridge.mjs`,
run with `NETWORK=beta BRIDGE=1`) pays the same amount out of the reserve as a sealed output on OMBRA. Coins come
back by sending them to the bridge's OMBRA address with a sealed memo naming the Robinhood address; after the
OMBRA confirmations the operator calls `release`, which the contract allows once per OMBRA reference, never above
what is locked, and within a per-token daily limit. The owner can pause, set limits and name the operator; it has no
function that takes locked funds. [/sealed/bridge](https://ombrafi.xyz/sealed/bridge) is the page.

```
(cd contracts && forge install foundry-rs/forge-std --no-git)                  # once
(cd contracts && forge test)                                                   # 17 unit + fuzz tests
(cd contracts && forge test --match-contract Fork --fork-url https://robinhood-rpc.publicnode.com)   # real USDG
node tools/bridge-e2e.mjs                                                      # anvil + node, both directions, restart
```

Bridge environment: `BRIDGE_RPC`, `BRIDGE_CONTRACT`, `BRIDGE_START_BLOCK`, `BRIDGE_TOKENS` (comma list),
`BRIDGE_OPERATOR_KEY_FILE`, `BRIDGE_SEED_FILE`, `BRIDGE_RH_CONFIRMATIONS`, `BRIDGE_POLL_MS`, `GENESIS_FILE`.
Keys default to `~/.config/ombra/`.

## Agents

An AI agent that pays on a public chain publishes every supplier and every price. The agent wallet pays with sealed
transfers instead, from any MCP client, within limits only its person can change.

```
node agent/cli.mjs init                                   # a new wallet in ~/.ombra-agent, shows its 24 words once
node agent/cli.mjs limits --per-payment 1 --per-day 5     # sending is off until limits are set
claude mcp add ombra-wallet -- node "$PWD/agent/stdio.mjs"
```

Tools: `pay` (checked against the limits, `dry_run`, `payment_key` so a retry never pays twice), `request_payment` (a
fresh `ombq1` address per payer), `payment_status`, `balance`, `limits`, `history`, `my_address`, `get_test_coins`,
plus the read-only ones. No tool returns the seed or changes a limit. The seed file has no password: keep small amounts
in it, and run it as another user if the agent can run commands as you.

Reading the chain needs no wallet: `claude mcp add --transport http ombra-sealed https://ombrafi.xyz/sealed/mcp`.
Environment: `OMBRA_NODE`, `OMBRA_AGENT_DIR`. Page: [/sealed/agents](https://ombrafi.xyz/sealed/agents).

## Q-Day drill

[/sealed/qday](https://ombrafi.xyz/sealed/qday) makes sixteen payments in the browser, gives away every elliptic-curve secret
of the receiving wallet and shows which ones open: all of those to the classic address, none of those to the quantum
one. The sender is not part of it: the ring rests on elliptic curves. Code: `lib/qday.mjs`.

## Tests

`npm test` (crypto, transfers, multi-asset rules, connected wallets, the Q-Day drill, the agent wallet) · `node tools/faucet-test.mjs` (end-to-end on a
running node).

Environment: `NETWORK`, `PORT`, `DATA_DIR`, `PUBLIC=1` (no loopback exemption from the faucet limits), `TRUST_PROXY=1` (behind a proxy), `MINER=0`,
`MINER_THREADS`, `MINER_DUTY`, `MINER_ADDRESS`, `FAUCET=0`, `FAUCET_SEED_FILE` (default `~/.config/ombra/faucet.seed`),
`PEER`.

Testnet. tOMBRA has no value. No outside audit yet. BSD-3-Clause, see `LICENSE`.
