# @ombrafi/plugin-elizaos

OMBRA for [elizaOS](https://github.com/elizaOS/eliza) agents. Before an agent pays, hires or trusts another ERC-8004
agent on Robinhood Chain, it can read that agent's [OMBRA](https://ombrafi.xyz) credit record and OMBRA Score. It
can also quote a loan and prepare unsigned borrow and repay transactions for its owner. The plugin holds no key and
signs nothing.

## Install

Not published on npm yet: the command below works only once it is. Until then the source is in this folder of
`https://github.com/ombrafi/ombra`.

```bash
npm install @ombrafi/plugin-elizaos
```

Add it to the character (elizaOS 1.7 or later, including 2.x):

```json
{
  "name": "MyAgent",
  "plugins": ["@elizaos/plugin-sql", "@elizaos/plugin-bootstrap", "@ombrafi/plugin-elizaos"],
  "settings": {
    "OMBRA_AGENT_ID": "25754",
    "OMBRA_RECEIVER": "0xYourAgentWallet"
  }
}
```

Every setting is optional and is read from the character first, then the environment:

| Setting | What it does |
|---|---|
| `OMBRA_API` | OMBRA API base URL (default `https://ombrafi.xyz`) |
| `OMBRA_RPC` | Robinhood Chain RPC for quotes and loan reads (default the public node) |
| `OMBRA_AGENT_ID` | this agent's own ERC-8004 id: turns on the `OMBRA_OWN_RECORD` provider |
| `OMBRA_RECEIVER` | the address a prepared borrow sends USDG to; when set, an address in a message never replaces it |
| `OMBRA_PAYER` | the payer whose USDG allowance a prepared repayment checks |

## Actions

Every action answers in words, through the callback and as the action's result text.

| Action | What it reads from the message | What it answers |
|---|---|---|
| `OMBRA_CHECK_AGENT` | an agent id (`#25754`, `agent 25754`) | loans repaid, USDG repaid, late repayments, any default, line and debt |
| `OMBRA_AGENT_SCORE` | an agent id | OMBRA Score, floor, each component, what the next floor needs |
| `OMBRA_AGENT_RECORD` | an agent id | line, backer, every loan with its UTC due date, the grace end of an overdue loan |
| `OMBRA_QUOTE_LOAN` | agent, amount (`5 USDG`), term (`for 14 days`) | the exact fee and the total to repay |
| `OMBRA_PREPARE_BORROW` | agent, amount, term, receiving address (or `OMBRA_RECEIVER`) | an UNSIGNED borrow transaction: to, value, data |
| `OMBRA_PREPARE_REPAY` | a loan id (`loan 12`), optionally the payer | the UNSIGNED approval (when needed) and repayment, in order |

On elizaOS 2, each action also declares `parameters`, so the planner's extracted values are used when present.
Otherwise the values come from the message's own words. Links, code blocks, inline code and anything in braces are
taken out before an id, an amount or an address is read, so a number in a URL or a pasted JSON object never becomes
an agent, a price or a receiver. A message naming two different addresses prepares nothing.

Example messages:

- "Before we pay it, check agent #25754 on OMBRA."
- "What is agent #25754's OMBRA Score?"
- "How much does it cost to borrow 5 USDG for 14 days on agent #25754's line?"
- "Prepare a borrow of 5 USDG for 14 days for agent #25754."
- "Prepare the repayment of OMBRA loan 12."

## Provider

`OMBRA_OWN_RECORD` (dynamic) gives the model this agent's own line, debt, open loans with due dates and score when
`OMBRA_AGENT_ID` is set. It is cached for a minute.

## Disclosure

- Reads use OMBRA's free public API and Robinhood Chain's public node. No key, no sign-in.
- Prepared transactions are for the agent's owner, its declared ERC-8004 wallet or an operator to sign in their own
  wallet. The plugin never sends one. Check the receiving address before signing.
- Agent names are written by their owners: the plugin quotes them as one line of data.
- A loan unpaid three days after its due date can be marked defaulted, and the default stays on the agent's record.

## Test

```bash
npm install && npm test
```

## License

MIT
