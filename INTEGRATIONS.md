# MCP client integrations

> v1.10.0-beta · (c) reserved vortex studios

Recommended: `python setup.py --client codex,opencode,claude,cursor`. This writes reviewable non-secret snippets below the device-local `integrations/` directory, never overwrites actual client settings, and prints the installed extension path plus stable client ID. Both installers generate the OpenCode V2 `mcp.servers.scratch-agent` format, omit deprecated `enabled`, and select `protocol: "legacy"` because this server speaks classic MCP. See [advanced setup](ADVANCED-SETUP.md) for Python installation and connector repair. Preserve unrelated client settings when merging.

All clients launch the same local stdio server:

```text
node C:\path\to\scratch-agent-mcp\src\server.mjs
```

The server reads its pairing token from the device-local setup directory. Keep
the token out of `opencode.json`, editor settings, source control, and chat.

## Client paths

| Client | What the master setup does |
| --- | --- |
| Codex CLI | Writes a TOML snippet and optionally runs `codex mcp add`. |
| OpenCode | Merges `scratch-agent` into the repo's `opencode.json`. |
| Claude Code | Writes a reviewable command and optionally runs `claude mcp add`. |
| Claude Desktop | Merges `scratch-agent` into its local `claude_desktop_config.json`. |
| Cursor | Merges a project `.cursor/mcp.json`. |
| Antigravity IDE | Writes a generic JSON snippet; finish in the IDE's MCP UI. |
| Other clients | Writes a generic `mcpServers` JSON snippet to the local integration folder. |

Restart an AI client after changing its MCP configuration. A client may cache
the tool list until it restarts.

## Browser extension path

The browser extension is separate from the MCP client process:

```text
AI client -> src/server.mjs (stdio MCP) -> local HTTP bridge -> extension -> Scratch/TurboWarp tab
```

Load the installer-printed extension path (or development `extension/`) as an unpacked MV3 extension in Chrome or Edge. Open its
Settings page, paste the token printed by `node scripts/setup.mjs`, and choose
the Scratch/TurboWarp project tab. Browser policy makes this manual step
intentional; no installer should ask for administrator access just to load it.

The extension does not add a Scratch extension block, read your login cookies,
or publish/download projects. It runs only its allowlisted operations and keeps
edit/playback permissions separate.

(c) reserved vortex studios
