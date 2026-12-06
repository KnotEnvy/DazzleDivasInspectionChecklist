# Dazzle Divas MCP

All 15 operations tools are exposed over MCP stdio, using the same registry as the in-app copilot. In T3 Code configure a stdio MCP server with command `bun` (or its absolute path) and args `[/absolute/path/to/v3/packages/mcp/src/index.ts]`. Use the same command and arguments in Codex, Claude Code, or Antigravity's stdio server configuration.

Set these in the MCP process environment:

- `DAZZLE_CONVEX_SITE_URL`: the Convex HTTPS site origin (`.convex.site`, not `.convex.cloud`).
- `DAZZLE_MCP_API_KEY`: a private admin key that matches the value on Convex.
- `DAZZLE_MCP_ACTOR_EMAIL`: optional active admin email; overrides the default actor on Convex.

The gateway authenticates `/api/mcp/health`, `/api/mcp/tools`, and `/api/mcp/call`. The API key grants admin access and permits selecting an active admin actor; keep it out of shared configuration. MCP write tools apply changes immediately when called. In-app copilot write tools require admin confirmation. Mailbox sync uses the existing intake workflow, which can create jobs from trusted incoming work orders. Property access details are excluded by default and never sent through copilot property tools.

Run the in-memory protocol tests from `v3` with `bun run --cwd packages/mcp test`.
