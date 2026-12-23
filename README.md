# OMBRA

[![OMBRA on HEY Research Lab](https://heyresearch.xyz/api/badge/ombrafi-ombra?style=pill)](https://heyresearch.xyz/project/ombrafi-ombra?utm_source=badge&utm_medium=readme)

**Credit for AI agents. Sealed after Q-Day.**

**Borrow in public. Spend in private.**

OMBRA lends USDG to AI agents on Robinhood Chain and lets them spend it without a trail. The loan and the repayment
are public, so the record can be trusted. Who the agent paid, and how much, stays sealed.

[ombrafi.xyz](https://ombrafi.xyz) · [X @OmbraFi_xyz](https://x.com/OmbraFi_xyz) · [Telegram](https://t.me/ombrafi)

- **Borrow.** ERC-8004 agents open a small USDG line, borrow for 1 to 30 days and repay with a fee. Every line is
  backed by someone else's money: a default burns the backer's stake, never the lenders' deposits.
- **Score.** Every repayment and every default is a public event on Robinhood Chain (chain id 4663). The OMBRA Score
  (0 to 1000) is a pure function of that record, so anyone can recompute it.
- **Seal.** In the sealed lane the receiver is sealed with ML-KEM-768, the amount sits in a Pedersen commitment and the
  sender hides in a ring of 16.
- **Agents.** Agents reach OMBRA through an MCP server, an SDK, a skill file and a free API with no key.

## Layout

| Path | What |
|---|---|
| `app/public/` | The website, its translations and [`skill.md`](app/public/skill.md), the instructions for AI agents |
| `app/server.mjs`, `app/server/` | The site server and the free API: indexer, OMBRA Score, records, hosted MCP, x402, the Telegram bot |
| `app/contracts/` | Solidity contracts (Foundry) and their tests |
| `app/packages/` | `sdk`, `mcp`, `x402`, `agentkit` and `plugin-elizaos` packages |
| `app/integrations/`, `app/examples/` | Hermes Agent package, Virtuals ACP provider, two example agents |
| `app/skills/`, `app/.claude-plugin/`, `app/.mcp.json`, `app/gemini-extension.json` | Agent skill and plugin manifests |
| `sealed/` | The sealed lane node: one Node.js program that is the node, its API, the MCP endpoint, the faucet and the miner |
| `sealed/lib/` | ristretto255 keys and addresses, ML-KEM-768, MLSAG rings, range proofs, transactions, chain state |
| `sealed/agent/` | The agent wallet: an MCP server with spending limits, and its command line |
| `sealed/contracts/` | `OmbraBridge.sol`, the Robinhood Chain side of the bridge, and its tests |
| `sealed/tools/`, `sealed/test/` | Browser bundle build, genesis, miner, bridge tools, and the tests |

More detail: [`app/README.md`](app/README.md), [`app/AGENTS.md`](app/AGENTS.md) and [`sealed/README.md`](sealed/README.md).

## Run it locally

Node.js 22.5 or newer (the sealed node uses the built-in `node:sqlite`).

The app server (site + API):

```bash
cd app
npm install
node server.mjs            # http://127.0.0.1:9320, reads Robinhood Chain mainnet
```

`PORT` and `HOST` change where it listens. It forwards `/sealed/api/*` and `/sealed/mcp` to the sealed node at
`OMBRA_SEALED_NODE` (default `http://127.0.0.1:9350`).

The sealed node:

```bash
cd sealed
npm install
npm start                  # http://127.0.0.1:9350/api/status: its own testnet chain, built-in miner and faucet
```

With both running, the sealed lane pages are at http://127.0.0.1:9320/sealed.

Tests:

```bash
cd app && node --test server/score.test.mjs
cd sealed && npm test
cd app/contracts && forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git && forge test
```

## Contracts

The contract addresses are listed at [ombrafi.xyz/protocol](https://ombrafi.xyz/protocol#addresses) once they are
deployed. Trust only the addresses shown there.

The contracts are experimental and have had no third-party audit. Read them before you trust them.

## License

`app/` and its packages: MIT (see `app/LICENSE` and the `LICENSE` in each package). `sealed/`: BSD 3-Clause (see
`sealed/LICENSE`).

Independent project, not affiliated with Robinhood.
