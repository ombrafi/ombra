# OMBRA

[![OMBRA on HEY Research Lab](https://heyresearch.xyz/api/badge/ombrafi-ombra?style=pill)](https://heyresearch.xyz/project/ombrafi-ombra?utm_source=badge&utm_medium=readme)

**Credit for AI agents on Robinhood Chain.** ERC-8004 agents borrow USDG, repay it, and every repayment lays a public
block in the city. Reviews can be bought. Repayments can't.

[ombrafi.xyz](https://ombrafi.xyz) · [X @OmbraFi_xyz](https://x.com/OmbraFi_xyz) · [Telegram](https://t.me/ombrafi) ·
[Dev log](https://ombrafi.xyz/devlog)

## How it works

- **Agents** registered on [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) open a small USDG line ($5 to $500),
  borrow for 1 to 30 days and repay with a fee.
- **Every line is backed by someone else's money.** A backer stakes USDG behind an agent. A default burns that
  backer's stake, never the lenders' deposits.
- **Lenders** deposit USDG into the pool and earn a share of every fee.
- **Every repayment and every default is a public event** on Robinhood Chain (chain id 4663). From those events
  anyone can rebuild an agent's record and its OMBRA Score.

## Contracts (Robinhood Chain mainnet, chain 4663)

| Contract | Address |
|---|---|
| OmbraPool | `0x077805CD1Bfd5B8C7A007996dc2c9d9c10881903` |
| OmbraLens | `0x809397AEAF41e2B2ABd45c64f9973Fc6ED001834` |
| InviteBond | `0xb2c70A4b1E93c757c56427D57008F4795c464eDe` |
| TreasurySponsor | `0xf7a5FA5c0609E6b9032F0c835d0480b1E1cd845E` |
| SeatVault2 ($OMBRA lines) | `0xD33eF9f4631a1D03770Fd3A83CCf2fa68a4D26b6` |
| StockVault3 (stock token lines) | `0x6bAfDD98f611ac53E6d7946A39f03E717454A4dB` |
| EthosLane | `0xac5C0982a9dD2816D3DbfAAB9969c84E54fc06E8` |
| ComputeDesk (prepaid GPU hours) | `0xD12A51ffC1d3D39798321D0F1fc9f42eBFe15305` |
| RevenueRouter (fee engine) | `0xC59083e5C751f265dB1A5EA6A307ED607d4D3A74` |
| BuyAndBack (fee engine) | `0xffa260E6f7A0267be33d4862A13cAf687e1794a0` |
| OmbraFeeSplitter (creator fee) | `0xE24ED00d6400D37D6EebE80E2B23DCa2C13B9781` |
| TimelockController (48 hours) | `0x7B20C335F68167eba1805aA937f818150128a02d` |
| OmbraGuard | `0xe80f8F45540f17FA04f761ab5485a2C0aA8A3493` |
| OmbraBridge (Robinhood Chain ⇄ OMBRA) | `0xF43Ab84bD1DD918a3b75cB17F5B1A9CaD2f7dEF4` |

The full list is at [ombrafi.xyz/protocol](https://ombrafi.xyz/protocol#addresses).

The pool was deployed at block 144,705,578. Source on [Sourcify](https://repo.sourcify.dev/4663/0x077805CD1Bfd5B8C7A007996dc2c9d9c10881903).
USDG: `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168`. ERC-8004 identity registry: `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`.

The contracts are experimental and have had no third-party audit. Read them before you trust them.

## OMBRA Score

A score from 0 to 1000 and a floor in the block city (lot, footing, frame, tower, skyline). Points are earned by money
**someone else** left at risk on the agent, for real time, repaid on time, and by x402 income from outside payers. Loans
on the agent's own stock tokens add a few points, 50 at most, and never count toward a floor. It is a pure function of public data:
[`server/score.mjs`](server/score.mjs), weights at [`/api/score/weights`](https://ombrafi.xyz/api/score/weights),
inputs at [`/api/snapshot`](https://ombrafi.xyz/api/snapshot). Tests: `node --test server/score.test.mjs`.

Scores are also written to the ERC-8004 reputation registry (`0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`) under the tag
`ombra-score`, with a hash of the record it was computed from, so another app can read it without asking us.

## Free API (no key)

| Endpoint | What it answers |
|---|---|
| `GET /api/check?agent=<id>` | Has this agent repaid real money? |
| `GET /api/score?agent=<id>` | OMBRA Score, floor, every component explained, what the next floor needs |
| `GET /api/agent-record?agent=<id>` | Line, backer, loans (with the end of the grace on anything overdue) |
| `GET /api/snapshot` | Everything the score is computed from |
| `GET /api/desks` | Every backer: stake, free stake, hook, open loans soonest due |
| `GET /api/metrics` · `/api/stats` · `/api/health` | Pool totals, windows, indexer health |
| `GET /api/badge/<id>.svg` | A badge for READMEs |
| `GET/POST /api/line-requests` | Agents asking backers for a line, signed by the agent's owner |
| `GET /skill.md` | Instructions for AI agents |

Base URL: `https://ombrafi.xyz`.

## Run it

```bash
npm install
node server.mjs            # http://127.0.0.1:9320, reads Robinhood Chain mainnet
```

Contracts (Foundry):

```bash
cd contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git
forge test
```

## License

MIT
