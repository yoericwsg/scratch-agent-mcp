# Scratch Agent MCP · v1.10.0-beta

> Local-first Scratch / TurboWarp editing. **(c) reserved vortex studios**

An MCP stdio server and Manifest V3 extension for explicitly permitted operations in an open editor. No Scratch credentials, cookies, project publishing, cloud project downloads, telemetry uploads, remote code, or model reasoning collection.

**Release status:** implemented beta candidate; see `docs/RELEASE.md` for observed tests and remaining distribution/CI gates. “Day 1–10” in `CHANGELOG.md` groups the requested workstreams, not a fabricated calendar history. No claim of universal bug-free editor compatibility is made.

## Requirements

- Windows, macOS or Linux; Node.js 20+; Python 3.11+ and Git for bootstrap.
- Chrome / Edge supporting MV3, version 120+; an MCP-compatible local client.
- Scratch or TurboWarp editor with **Code / Scripts** selected. Pen/Music blocks require those extensions to be added in the editor first.
- GitHub access for private distribution, or a cached/bundled development extension.

## Install

```sh
git clone --branch release/v1.10.0-beta https://github.com/yoericwsg/scratch-agent-mcp.git
cd scratch-agent-mcp
python setup.py --dry-run
python setup.py --tag v1.10.0-beta --private-repo yoericwsg/scratch-agent-extension-private --client codex,opencode,cursor
```

The installer checks prerequisites, verifies or provisions a **private** companion repo, downloads the pinned **v1.10.0-beta** release (or its tagged source), and falls back visibly to a valid local cache/bundled source on GitHub failure. Use `--tag` to choose another release explicitly. A newly created empty repo still needs its first extension release/tag. Existing public repositories are rejected, never silently converted or overwritten. Need to install Python first? See [advanced setup](ADVANCED-SETUP.md#repository-and-python-bootstrap-v110) for the uv / python-build-standalone repositories and commands.

GitHub authentication comes only from `GITHUB_TOKEN`, or an interactive device flow using an **owned, device-flow-enabled OAuth app** specified by `GITHUB_CLIENT_ID` / `--github-client-id`. There is no bundled OAuth client secret. Tokens remain in memory and are never written to snippets or source control. Installer errors never print HTTP response bodies or authorization headers.

```sh
python setup.py --skip-github                 # cached/bundled source, explicitly reported
python setup.py --rotate-token                # preserve client ID, replace pairing token
python setup.py --extension-dir /local/path   # outside this repository
python setup.py --tag v1.10.0-beta --private-repo OWNER/REPO
```

Default local data directory:

- Windows: `%LOCALAPPDATA%\ScratchAgentMCP`
- macOS/Linux: `~/.config/ScratchAgentMCP`
- Tests/isolated installations: `SCRATCH_AGENT_CONFIG_DIR` overrides both Node and Python.

`config.json` stores token, port and persistent `clientId`; `pairing-token.txt` is the local pairing handoff. `extension/` contains the installed extension. Non-secret client snippets go to `integrations/`; review/merge them rather than overwriting an existing client config. Python setup does **not** silently change client settings or install a browser extension.

### Manual Chrome / Edge steps

1. Add the generated snippet to your MCP client and refresh its MCP connection. OpenCode V2 watches config changes (use `/reload` to force a refresh); other clients may require restarting. It launches `node /absolute/path/src/server.mjs` as **stdio**, not standalone.
2. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, click **Load unpacked**, and select the extension load path printed by setup.
3. Open Scratch Agent Link → Settings. Enter the loopback URL/port and paste the token from the local token file. Click **Test & connect**.
4. Confirm the displayed client ID matches setup. Open a Scratch/TurboWarp editor and select Code / Scripts. Connection becomes **Connected successfully** when the workspace is ready.
5. Ask for `scratch_status`. Explicitly enable desired mutation capabilities, save, and review the in-editor approval before editing.

Token rotation requires restarting the server and re-pairing the extension. All mutation capabilities are off by default, including upgrades from prototype defaults. Read access can also be turned off. The UI never contains dead “connected” demonstrations: a web preview is clearly labeled non-functional for pairing/storage.

### Node-only setup

```sh
node scripts/setup.mjs --dry-run
node scripts/setup.mjs
node scripts/setup.mjs --rotate-token
```

This preserves the original local token handoff (prints the token to your terminal, not structured logs). Never capture that terminal in a bug report. For isolated bridge testing only, stop the MCP client and use `node src/server.mjs --standalone`; normal clients must omit that flag. Only one server can own a given port.

## Tools and safety boundaries

All 23 schemas reject unknown properties. The shared catalog contains 102 canonical opcodes. See `src/protocol.mjs` for exact schemas and annotations. Every edit is gated in the service worker; changing the UI alone cannot grant permission. The Scratch-blue/orange options page shows four everyday permissions first; extra permissions and advanced limits/privacy are collapsed until needed.

| Tools | Capability | Notes |
| --- | --- | --- |
| `scratch_status`, `scratch_inspect_workspace` | Read workspace | Stable client/session IDs, editor/target, blocks/trees/selection, variables/lists, costume/backdrop/sound metadata, clones. |
| `scratch_create_variable`, `scratch_create_list` | Separate variables / lists | Non-cloud data only. Legacy `create_variable(type="list")` enforces **list** permission. |
| `scratch_build_script`, `scratch_duplicate_blocks` | Scripts | Strict canonical opcode catalog, nested reporters/conditions/substacks, fresh duplicate IDs. |
| `scratch_move_blocks`, `scratch_delete_blocks` | Move/delete | Move, detach or attach to an **empty compatible** connection; cycle guards. Deletes require `confirm: true` and one-time browser approval. |
| `scratch_start_project`, `scratch_stop_project`, `scratch_reset_runtime` | Playback | Reset stops scripts/clones, resets timer, disables turbo; does not restore project variables/transforms. Reset needs confirmation. |
| `scratch_set_turbo_mode` | Turbo | Separate explicit switch. |
| `scratch_list_costumes` | Read | Metadata only; `stage: true` lists backdrops. |
| `scratch_create_costume`, `scratch_set_costume`, `scratch_rename_costume`, `scratch_delete_costume` | Costumes | Zero-based indices. Last costume cannot be deleted. Destructive approval cannot be skipped. |
| `scratch_add_backdrop`, `scratch_set_backdrop` | Costumes | Explicit stage destination. |
| `scratch_get_runtime_state` | Read | Bounded sprite transforms and non-cloud values; response includes truncation limits. |
| `scratch_build_physics_script` | Physics + variables + scripts | Finite gravity/jump/ground-collision/edge-bounce helper. Regular Scratch blocks, **not** a physics engine. Never runs automatically. |
| `scratch_watch_idle` | Idle watcher + read | Start/stop immediately; default 5 seconds, maximum 5 minutes; skips active operations. Changes emit redacted MCP logging notifications. |
| `scratch_capture_diagnostic` | Diagnostics + privacy toggle | Always explicit approval; only stage canvas, fully masked by default. Saved locally under `diagnostics/`; no image bytes returned to the model. |

### Nested script example

```json
{
  "blocks": [
    {"opcode": "event_whenflagclicked"},
    {"opcode": "control_repeat", "values": {"TIMES": 10}, "substack": [
      {"opcode": "motion_movesteps", "values": {"STEPS": 5}},
      {"opcode": "control_wait", "values": {"DURATION": 0.1}}
    ]}
  ],
  "idempotencyKey": "your-unique-operation-id"
}
```

Dropdowns use `fields` (e.g. `motion_setrotationstyle` → `fields.STYLE`); reporter inputs use a nested block object. Scalar/list blocks use `variableName` / `listName`. Existing non-cloud variables and broadcasts must exist before references are imported. The catalog uses real Scratch opcodes (`control_if_else`, `control_wait_until`, `event_whenbackdropswitchesto`, etc.), not English aliases. `src/catalog.mjs` is the source; generated extension contracts are checked byte-for-byte.

Default limits: 200 total nodes/script, nesting depth 12, text 500 characters, image decoded size 5 MB and dimensions 4096×4096. Media accepts base64 PNG/SVG data URLs only; no remote or file URL fetches. SVG must be static/self-contained with explicit dimensions; active content, styles and external references are rejected. Blank costumes are 1×1 transparent SVGs. Rotation centers are `centerX` / `centerY` in pixels (within image dimensions).

## Reliability

- Generation-based supervisor aborts stale fetch/backoff generations and drains them before starting another poll; bounded backoff 1–30 seconds and MV3 alarm recovery.
- Distinct pairing, connecting, connected, degraded, disconnected and error states; five discovery attempts across 7.5 seconds.
- The first tool call queues while the extension connects rather than demanding a manual retry. Commands have deadlines, cancellation checks after approval, and bounded queues.
- Re-delivery uses the same command ID. Explicit idempotency keys replay prior results for 5 minutes; conflicting arguments are rejected. Worker-session execution markers prevent replay of an operation interrupted mid-edit.
- A VM timeout is **indeterminate**, not permission to retry a mutation. Inspect/reload that tab first. Cancellation cannot undo an operation that already began executing.
- A single VM execution lane prevents idle inspection from overlapping mutations. Idle watching stops on disconnect, permission change, navigation, worker shutdown or expiry; it does not auto-resume.

## Private companion distribution

The prototype extension was already public. Keeping its development source here does not make old or new public history private. The companion is a separate **private distribution** repository, not a claim that public source can be retracted.

```sh
npm run build
python scripts/package_extension.py --companion-dir ../scratch-agent-extension-private
```

The packager exports allowlisted extension source plus licensing/release notes and writes `dist/scratch-agent-extension-1.10.0-beta.zip` with SHA-256 sidecar. It refuses to overwrite differing companion source. Provision the remote with authenticated bootstrap, then review and push the companion using your Git/GitHub account. Upload the archive to a private prerelease tagged `v1.10.0-beta`; the bootstrap will discover it. No GitHub secrets belong in either repository.

## Development and acceptance

```sh
npm ci
npm run build
npm run lint
node --test
python -m venv .venv
# Activate .venv for your shell before these Python commands.
python -m pip install --upgrade pip
python -m pip install -r requirements-dev.txt
python -m pytest
python setup.py --dry-run
npx playwright install chromium
npm run test:ui
npm run test:live        # OPT-IN: new isolated browser profile; real unsaved blank projects
python scripts/package_extension.py
npm audit --audit-level=moderate
python -m pip_audit -r requirements-dev.txt
```

`npm run lint` checks **every** relevant JS file individually. `node --check src/server.mjs src/core.mjs scripts/*.mjs` is not a reliable multi-file syntax check: Node's CLI accepts a single script target. CI runs the complete file-by-file checker, Node 20/22 and Python 3.11/3.12 across Windows/macOS/Linux, plus browser UI tests. Hosted CI is only verified after a push/run; local test success is not a hosted CI result.

`npm run preview` serves extension pages at `http://127.0.0.1:4173/` for visual/UI testing. No runtime dependencies are required by the Node server or Python installer; Playwright/pytest/auditing tools are development-only.

## Troubleshooting

- **Pairing rejected:** read the device-local token file, check selected port, rotate only if necessary, restart server and re-pair.
- **No editor / still loading / workspace not ready:** these are separate error codes. Open Code / Scripts; discovery retries automatically. Never use a shared-project player as the editor.
- **Port busy:** stop the other MCP/standalone bridge or change `config.json`'s port and the extension bridge URL; no source edit is needed.
- **Indeterminate result:** do not issue a new idempotency key blindly. Inspect the workspace, reload, then decide whether an operation still needs doing.
- **GitHub unavailable:** inspect the explicit warning and cache source. A fallback setup is not proof private repo provisioning succeeded.
- **Permission denied:** enable only the named capability and save. Diagnostics and physics have additional prerequisites.

See `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/RELEASE.md`, `INTEGRATIONS.md`, and `CHANGELOG.md`. MIT license retained. Independent of the Scratch Foundation and TurboWarp; no endorsement is implied.

(c) reserved vortex studios
