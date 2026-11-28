# Advanced setup: one command

> v1.10.0-beta · (c) reserved vortex studios

For cross-platform private-extension setup, prefer `python setup.py --dry-run` then `python setup.py`. The Python installer writes snippets only; the original advanced Node wizard below still offers explicitly approved client config changes and process launch. Do not use both to start a server on the same port.

## Repository and Python bootstrap (v1.10)

- Public server, installer and docs: https://github.com/yoericwsg/scratch-agent-mcp
- Python entry point: [`setup.py`](setup.py). Run it from a reviewed local checkout; it is an installer, not a `pip install` package.
- Private extension distribution: https://github.com/yoericwsg/scratch-agent-extension-private (authorized collaborators only).
- Python manager: [astral-sh/uv](https://github.com/astral-sh/uv).
- Standalone Python build repository used by uv: [astral-sh/python-build-standalone](https://github.com/astral-sh/python-build-standalone).
- Upstream installation instructions: https://docs.astral.sh/uv/getting-started/installation/ and https://docs.astral.sh/uv/guides/install-python/.

If Python 3.11+ is already installed, skip uv and use `python setup.py` directly. Otherwise install uv using its upstream instructions (review any downloaded installation script before running it), then:

```sh
git clone --branch release/v1.10.0-beta https://github.com/yoericwsg/scratch-agent-mcp.git
cd scratch-agent-mcp
uv python install 3.12
uv run --no-project --python 3.12 python setup.py --dry-run --client opencode
uv run --no-project --python 3.12 python setup.py --tag v1.10.0-beta --private-repo yoericwsg/scratch-agent-extension-private --client opencode
```

The setup dry-run itself never writes or makes network calls. **The preceding uv commands can download/install Python**, even when the Python setup command uses `--dry-run`. No administrator rights or system-wide Python replacement are required by this workflow. This release defaults to `--tag v1.10.0-beta`; an unrelated future release is never selected silently.

GitHub authentication is only needed for the private download. Supply `GITHUB_TOKEN` in your shell environment or use the owned OAuth-app device-flow option described in [README.md](README.md). Never put a GitHub token in a URL, command argument, repository file or MCP config. Private download requires read access to that repo; creating a missing repo additionally requires repository-creation/Administration write permission. Release publishing is a separate maintainer operation, not an installer requirement.

Without private-repo access, use the public bundled development extension explicitly:

```sh
uv run --no-project --python 3.12 python setup.py --skip-github --client opencode
```

Review the generated `integrations/opencode-mcp.json` snippet and merge **only** its `mcp.servers.scratch-agent` entry into your OpenCode V2 configuration. The entry pins `protocol: "legacy"` for this MCP server and contains no pairing-token environment override. Keep unrelated servers/settings. OpenCode watches configuration changes; use `/reload` if a forced refresh is needed.

## Repair an existing connector

1. Run setup without `--rotate-token` to preserve the paired token and stable client ID.
2. Disconnect the old Scratch connector in `/mcps` before reconnecting so the old prototype process releases port 4317. Do not kill unrelated Node processes.
3. Merge the new V2 snippet; remove any old `SCRATCH_MCP_TOKEN` override from **this server entry only**. The server reads its device-local config itself. The V2 shape is `mcp.servers`, not a server directly under `mcp`; do not use the deprecated `enabled` property.
4. Reload the unpacked extension from the stable path printed by setup (`%LOCALAPPDATA%\ScratchAgentMCP\extension` on Windows), then open its Settings and **Test & connect**. Loading an extension remains a manual browser action.
5. Reconnect in `/mcps`. The connector should expose **23 tools**; authenticated `/v1/health` should report **1.10.0-beta**. Seven tools or a missing health route means a prototype process is still running.
6. Open Scratch/TurboWarp's Code/Scripts editor and call `scratch_status`. MCP connected, extension paired and editor ready are separate states; do not treat MCP startup alone as an editor connection.

Run only one stdio/standalone bridge for the same pairing port at a time. OpenCode V2 does not pool legacy-protocol processes across directories; avoid opening another active Scratch connector on the same port in a different project. A second device-local configuration/port requires a separately paired browser profile.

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

(c) reserved vortex studios
