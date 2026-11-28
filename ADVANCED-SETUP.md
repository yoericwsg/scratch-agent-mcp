# Advanced setup: one command

> **ADVANCED / RISKY terminal command.** The master setup can create a local
> pairing token, write selected MCP client configuration, open the unpacked
> browser extension folder, and start a background server. Review every prompt.
> Never run an untrusted copy as administrator, and never commit the local
> token or machine-specific config.

## Run it

On Windows, from the extracted repository folder:

```cmd
master-setup.bat
```

Preview detection and planned actions without changing files or starting a
process:

```cmd
master-setup.bat --dry-run
```

The wizard only lists integrations it detects through PATH or common install
locations. It can configure or generate reviewable setup for:

- Codex CLI
- OpenCode
- Claude Code
- Claude Desktop and compatible `mcpServers` clients
- Cursor
- Antigravity IDE (manual settings because builds differ)
- Any other MCP client through a generic config snippet
- Chrome/Edge Scratch Agent Link extension (manual load)

## Important browser limitation

Chrome and Edge do not allow a local script to silently install an unpacked
extension. The wizard can open the extension folder and `chrome://extensions`,
but you must click **Developer mode → Load unpacked** yourself.

## Safety behavior

- The wizard asks before it continues, changes client configuration, runs
  Codex/Claude registration commands, opens folders/pages, and starts a bridge.
- Existing JSON config is backed up under the local
  `%LOCALAPPDATA%\ScratchAgentMCP\backups` directory before replacement.
- Client configurations contain the local Node/server path, not the pairing
  token. The server reads the token from the local pairing config at runtime.
- The bridge and extension remain loopback-only; the browser extension keeps
  its permission switches and one-time edit approval.
- `--dry-run` does not write, launch, or open anything.

The master command uses `node src/server.mjs --standalone` when you approve a
background launch. Normal AI clients must use `node src/server.mjs` without
that flag so the MCP process follows the client's stdin lifecycle.
