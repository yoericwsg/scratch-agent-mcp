# Scratch Agent MCP

A local-first MCP server and Chrome extension that let an AI agent inspect and make **explicitly permitted changes** in an open Scratch or TurboWarp editor. The extension is the bridge between MCP (stdio) and the editor tab; it does not automate clicks or send your Scratch login to the agent.

> **Status:** early prototype (0.1.0). Scratch and TurboWarp can change internal editor APIs. Support is best-effort; the included tools fail with an explanatory error if the current editor cannot be inspected safely.

## What it can do

| MCP tool | Capability switch | Behavior |
| --- | --- | --- |
| `scratch_status` | Read workspace | Report editor, project ID when visible in the URL, selected target, sprites, block count, and supported controls. |
| `scratch_inspect_workspace` | Read workspace | Read a bounded list of block opcodes/fields and the current target's variables. |
| `scratch_create_variable` | Create variables & lists | Create a scalar variable or list on the current workspace. Existing matching variables are left alone. |
| `scratch_build_script` | Build scripts | Add a new green-flag script from a small, validated block allowlist. Variable blocks use an existing scalar variable. |
| `scratch_start_project` / `scratch_stop_project` | Control playback | Start the green flag or stop all running scripts. |
| `scratch_set_turbo_mode` | Toggle TurboWarp mode | Change TurboWarp VM turbo mode where the editor exposes that feature. |

Block scripts currently support `event_whenflagclicked`, a few Motion blocks, `looks_say`, `looks_sayforsecs`, `looks_think`, `looks_show`, `looks_hide`, `control_wait`, and the set/change variable blocks. New blocks are validated on both the MCP side and in the extension before changing the workspace. Scripts are limited to 32 blocks and text inputs to 500 characters.

The agent operates on the **currently selected target** in the **active editor tab** (or the first matching editor tab if none is active). It does not save, publish, share, delete, or download projects. It does not read account credentials, project contents from Scratch's cloud, or private reasoning from the model.

## Requirements

- Node.js 20 or later (no npm packages are required by the server).
- Chrome or another Chromium browser supporting Manifest V3.
- A Scratch project editor or TurboWarp editor tab.
- An MCP-compatible AI client.

## Install and pair

### 1. Generate your local pairing token

From the cloned/downloaded project directory, run this in PowerShell, Terminal, or your shell:

```sh
node ./scripts/setup.mjs
```

`setup.mjs` prints a randomly generated pairing token and stores it in `%LOCALAPPDATA%\ScratchAgentMCP\config.json` plus `%LOCALAPPDATA%\ScratchAgentMCP\pairing-token.txt` on Windows, or `~/.config/ScratchAgentMCP/` on macOS/Linux. Keep this token private. Your MCP client launches the server process when it connects; you normally do **not** need to run `npm start` separately. The server listens on `127.0.0.1:4317`, not your network interfaces.

To rotate a token that may have leaked, run `node ./scripts/setup.mjs --rotate`, then re-pair the extension. OpenCode's `{file:...}` config automatically reads the new token; update any MCP client config where the token was copied directly.

### 2. Add the MCP server to your AI client

MCP clients launch this server as a **local stdio process**. Replace the example path with the absolute path to your clone.

#### Generic `mcpServers` configuration (Claude Desktop and compatible clients)

```json
{
  "mcpServers": {
    "scratch-agent": {
      "command": "node",
      "args": ["C:/path/to/scratch-agent-mcp/src/server.mjs"],
      "env": {
        "SCRATCH_MCP_TOKEN": "PASTE_THE_LOCAL_PAIRING_TOKEN_HERE"
      }
    }
  }
}
```

For Claude Desktop, this is usually in `%APPDATA%\Claude\claude_desktop_config.json`. Restart Claude Desktop after editing the config.

#### OpenCode example

Add this to `opencode.json` in your OpenCode config directory or project root. Use forward slashes in Windows paths. `{file:...}` keeps the token out of the JSON file:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "scratch-agent": {
        "type": "local",
        "command": ["node", "C:/path/to/scratch-agent-mcp/src/server.mjs"],
        "environment": {
          "SCRATCH_MCP_TOKEN": "{file:C:/Users/YOU/AppData/Local/ScratchAgentMCP/pairing-token.txt}"
        },
        "protocol": "legacy"
      }
    }
  }
}
```

For clients without file substitution, use a private machine-local configuration or an environment variable instead of committing the token. Anyone with the token and access to your browser extension could issue calls to the local bridge.

### 3. Load the extension

1. Configure and open your MCP client so it starts the local server process.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select this repository's `extension` folder.
4. Open Scratch Agent Link, then choose **Open connection settings**.
5. Paste the setup token and press **Save & connect**. The page checks the local bridge before storing the token.
6. Open a project in `https://scratch.mit.edu/` or `https://turbowarp.org/`. Select **Scripts** / **Code** so the block workspace is loaded.

The Chrome extension host permissions are limited to those two editor sites and the local bridge. It uses Chrome's `scripting` API to run an allowlisted operation in the selected tab; it does not install an editor script or add blocks to Scratch's extension catalog.

## Settings and safety

The extension settings page has individual switches for:

- Read workspace (on by default)
- Create variables and lists (on by default)
- Build scripts (off by default)
- Control playback (off by default)
- TurboWarp mode (off by default)
- Ask before edits (on by default; one-time confirmation for variables and scripts)

Permissions are enforced in the extension service worker, not just hidden from the UI. The browser page cannot invoke the main-world execution function directly. The bridge checks a bearer token with a timing-safe comparison, only listens on the IPv4 loopback interface, limits CORS to Chrome extension origins, and bounds request sizes and tool inputs. Never paste the token in a public issue, repo, or chat.

Editing blocks changes the open project in the browser. Review it and use the editor's own save controls if you want to save. A browser tab may already be authenticated to Scratch; the agent itself is not given your Scratch password or session cookies.

## Troubleshooting

- **“MCP server is offline”** — make sure your MCP client is connected and has launched the server process; verify the extension token matches `%LOCALAPPDATA%\ScratchAgentMCP\config.json`. For standalone pairing tests, stop the MCP client first, then run `node .\src\server.mjs` from the repo.
- **“Open a Scratch project editor…”** — navigate to a project editor, not the Scratch homepage or a shared-project player.
- **Workspace not ready** — choose Scripts/Code, wait for blocks to appear, then retry. Reloading the editor may help after Scratch updates.
- **Permission is off** — turn on the corresponding capability in Settings. Script and variable edits can additionally prompt once for approval.
- **Client does not discover tools** — restart the MCP client after editing its config and confirm its local process can run `node`.
- **Port 4317 is busy** — edit the `port` in `%LOCALAPPDATA%\ScratchAgentMCP\config.json` and update `BRIDGE_URL` / extension host permissions to match before loading the extension. (Configurable port UI is not included in v0.1.)

## Development and checks

This project has no third-party runtime dependencies.

```powershell
node --test
node --check .\src\server.mjs
node --check .\src\core.mjs
node --check .\scripts\setup.mjs
node --check .\scripts\preview.mjs
node --check .\extension\service-worker.js
node --check .\extension\content.js
node --check .\extension\options.js
node --check .\extension\popup.js
```

To preview the settings screen outside Chrome without connecting it:

```powershell
node .\scripts\preview.mjs
```

Then open `http://127.0.0.1:4173/options.html`. This is only a visual preview; connection and storage actions require the unpacked extension.

The page-to-extension `postMessage` bridge is intentionally not used: it would allow the page to fake operation results or invoke editor actions. The service worker runs a self-contained function through `chrome.scripting.executeScript` only after permission checks (and, for edits, user approval).

## Publish this project on GitHub

The GitHub CLI (`gh`) must be installed and authenticated (`gh auth login`). From the repository folder, review the files and then:

```powershell
git init -b main
git add .
git commit -m "Build local Scratch Agent MCP bridge"
gh repo create YOUR_GITHUB_USERNAME/scratch-agent-mcp --public --source=. --remote=origin --push
```

Use `--private` instead of `--public` if that is your preference. `gh repo create` creates a new remote; pick an unused repo name if `scratch-agent-mcp` already exists.

## License and project relationship

This project is MIT-licensed (see `LICENSE`). Scratch is a project of the Scratch Foundation, and TurboWarp is a separate project. This is an independent community tool, not affiliated with or endorsed by either project. Review each project's own trademarks and policies before distribution.
