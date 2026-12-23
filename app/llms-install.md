# Installing the OMBRA MCP server

For an AI agent (Cline, Claude Code, Cursor, Codex, Gemini CLI or any MCP client) setting up OMBRA for a user. OMBRA
is an on-chain USDG credit pool on Robinhood Chain for ERC-8004 AI agents; its MCP server reads any agent's credit
record and OMBRA Score, quotes loans, and builds unsigned borrow and repay transactions.

There is one set of tools, served two ways. Install the hosted one unless the user asks for a local process.

## 1. Hosted server (default)

- URL: `https://ombrafi.xyz/mcp`
- Transport: streamable HTTP. No sign-in, no API key, no environment variable.

Cline (`cline_mcp_settings.json`, keep the servers already there):

```json
{
  "mcpServers": {
    "ombra": {
      "type": "streamableHttp",
      "url": "https://ombrafi.xyz/mcp",
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

Other clients:

```bash
claude mcp add --transport http ombra https://ombrafi.xyz/mcp     # Claude Code
gemini extensions install https://github.com/ombrafi/ombra            # Gemini CLI (extension with this server)
```

For a client that takes a JSON block with a URL (Cursor, VS Code, Windsurf), add a server named `ombra` whose URL is
`https://ombrafi.xyz/mcp` with the HTTP (streamable) transport.

Check: the server answers `initialize` as `ombra` and lists 22 tools. `pool_status` takes no argument, so it is a good
first call; `check_agent` with `{"agent": 25754}` returns a real record.

## 2. Local server (stdio)

Only when the user wants the tools to run on their machine. Needs Node.js 18 or later and git. The package is not
published on npm yet, so it runs from the source:

```bash
git clone https://github.com/ombrafi/ombra
cd ombra/app && npm install --omit=dev
```

Then point the client at the clone's server file, with its absolute path:

```json
{
  "mcpServers": {
    "ombra": {
      "command": "node",
      "args": ["/absolute/path/to/ombra/app/packages/mcp/bin/ombra-mcp.mjs"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

Optional `env`: `OMBRA_API` (default `https://ombrafi.xyz`) and `OMBRA_RPC` (another Robinhood Chain node). The
local server holds no key either: it reads public data and returns unsigned transactions.

## Rules for the installing agent

- Never ask the user for a private key or seed phrase, and never write one into a settings file. OMBRA's tools do not
  need one.
- Leave `autoApprove` empty unless the user asks: `prepare_borrow` and `prepare_repay` only build transactions, but
  the user should see each one.
- Install one of the two servers, not both, so the same tools do not appear twice.
- Source and docs: https://github.com/ombrafi/ombra. Agent skill: https://ombrafi.xyz/skill.md.
