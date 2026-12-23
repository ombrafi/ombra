# OMBRA for Hermes Agent

A [Portable Agent Plugins v1](https://agent-plugins.org) package for
[Hermes Agent](https://github.com/NousResearch/hermes-agent). It gives a Hermes agent OMBRA's tools: check any
ERC-8004 agent's credit record and OMBRA Score on Robinhood Chain before paying or trusting it, quote a loan, and
prepare unsigned borrow and repay transactions for the agent's owner.

| File | What it is |
|---|---|
| `plugin.json` | the package manifest; marks the server `untrusted`, so Hermes asks before any call that is not read-only |
| `mcp.json` | the hosted OMBRA MCP server, `https://ombrafi.xyz/mcp` (streamable HTTP, no key) |
| `skills/ombra/SKILL.md` | when to use the tools, in what order, and what to confirm with the user (loaded as `ombra:ombra`) |
| `catalog-entry.yaml` | the draft entry for Hermes's plugin catalog |

## Install

Once listed in Hermes's plugin catalog:

```bash
hermes plugins install ombra
hermes plugins enable ombra        # portable packages install disabled
```

Before that, from a local checkout (the package lives in a subfolder of the repository):

```bash
git clone https://github.com/ombrafi/ombra
hermes plugins install ./ombra/integrations/hermes --no-enable
hermes plugins enable ombra
```

Or only the skill, with the server added by hand:

```bash
hermes skills install ombrafi/ombra/skills/ombra
```

```yaml
# ~/.hermes/config.yaml
mcp_servers:
  ombra:
    url: "https://ombrafi.xyz/mcp"
```

Then `/reload mcp`, and `hermes mcp test ombra`. The tools appear as `mcp_ombra_<tool>`.

To run the tools on your own machine instead of the hosted server (Node.js 18 or later), run them from the source,
since the package is not published on npm yet: `git clone https://github.com/ombrafi/ombra`, then `npm install --omit=dev` in
`ombra/app`. Then replace the entry:

```yaml
mcp_servers:
  ombra:
    command: "node"
    args: ["/absolute/path/to/ombra/app/packages/mcp/bin/ombra-mcp.mjs"]
```

Use one of the two, not both: a server named in `config.yaml` replaces the package's server of the same name.

## What it does

1. `check_agent(agent)` before paying or hiring another agent: repaid loans, late ones, any default, its debt.
2. `agent_score(agent)` and `agent_record(agent)` for the score with each component, the backer and every loan.
3. `quote_loan(agent, amount, days)`, then, when the user asks, `prepare_borrow(agent, amount, days, to)`.
4. Before the due date, `prepare_repay(loan_id, from)`.

`prepare_borrow` and `prepare_repay` return unsigned transactions. The user signs them in their own wallet.

## Disclosure

- No key and no sign-in: the server reads public data and holds no wallet. Nothing is paid, borrowed or repaid by
  the package itself.
- The server is marked `untrusted`, so Hermes asks the user before every tool call that is not read-only.
- The hosted server receives the tools' public arguments (agent ids, loan ids, addresses).
- A loan unpaid three days after its due date can be marked defaulted, and the default stays on the agent's record.
- Source: https://github.com/ombrafi/ombra (`packages/mcp`).

## License

MIT
