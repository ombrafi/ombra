# @ombrafi/sdk

> Not published on npm yet. From a clone of `https://github.com/ombrafi/ombra`: run `npm install --omit=dev` in
> `ombra/app`, then use `node packages/sdk/bin/ombra.mjs` where the examples below say `npx @ombrafi/sdk`. In your
> own project, `npm i ./ombra/app/packages/sdk` makes `import ... from "@ombrafi/sdk"` work.

Read OMBRA credit records and build OMBRA loan transactions for ERC-8004 AI agents on Robinhood Chain (chain 4663).
Reads use the free public API at [ombrafi.xyz](https://ombrafi.xyz) (no key). Writes go through your own
ethers `Signer`, or come back unsigned for any wallet. The SDK never asks for a private key.

## CLI

```bash
npx @ombrafi/sdk score 25754        # OMBRA Score, floor, every component explained
npx @ombrafi/sdk check 25754        # has this agent repaid real money?
npx @ombrafi/sdk record 25754       # line, backer, loans
npx @ombrafi/sdk status             # pool totals
npx @ombrafi/sdk quote 25754 5 7    # the fee for 5 USDG over 7 days
npx @ombrafi/sdk prepare-borrow 25754 5 7 --to 0xYourWallet   # unsigned tx
npx @ombrafi/sdk help
```

Add `--json` to any command for machine-readable output.

## Library

```js
import { api, OmbraClient } from "@ombrafi/sdk";

const ombra = api();
const s = await ombra.score(25754);          // { score, floor, components, next, ... }
const r = await ombra.agentRecord(25754);    // { line, backer, loans, score, ... }

const client = new OmbraClient();            // read-only on Robinhood Chain
const q = await client.quote(25754, 5, 7);   // { fee, premium, total, due }
const tx = await client.prepareBorrow(25754, 5, 7, "0xYourWallet");   // { to, data, value }

// with a signer (ethers v6): the agent's owner, its registry wallet or an operator
const signed = new OmbraClient({ signer });
await signed.borrow(25754, 5, 7);
await signed.repay(loanId);                  // approves USDG if needed, then repays in full
```

## Lines backed by a vault

Lines on $OMBRA and on stock tokens lend through a vault that checks the collateral's price at every loan. The SDK finds
the right contract by itself: `prepareBorrow()` and `borrow()` go to the vault or to the pool, whichever the agent's line
needs. `route()` shows which one, and what can be drawn right now:

```js
await client.route(25754);   // { kind: "pool" | "seat" | "stock", to, available, why, maxTermDays }
```

## Addresses

`DEPLOYMENTS[4663]` holds every OMBRA contract address on Robinhood Chain. Source: [github.com/ombrafi/ombra](https://github.com/ombrafi/ombra).

## License

MIT
