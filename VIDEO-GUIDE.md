# Video and demo guide

This file is a ready-to-record plan for explaining Scratch Agent MCP to new
users. It is intentionally written as a storyboard rather than shipping a
large binary video in the repository. Recordings can be uploaded to YouTube,
GitHub Releases, or the project website and linked from this file later.

## Recording rules

- Use a fresh Scratch or TurboWarp test project, not a project containing
  private account information.
- Never show the pairing token on screen. Blur the terminal after setup or use
  a temporary recording-only token and rotate it afterward.
- Keep **Build scripts**, **Control playback**, and **TurboWarp mode** off until
  the video reaches the safety-settings section.
- Show the approval prompt before demonstrating an edit.
- Say clearly that Scratch/TurboWarp editor internals can change and that this
  is an early prototype.
- Do not imply that the tool saves, publishes, downloads, or shares a project.

## Video 1: 60-second overview

**Title:** `Scratch + TurboWarp MCP: a local AI bridge in 60 seconds`

| Time | Screen | Narration/on-screen text |
| --- | --- | --- |
| 0:00–0:08 | Scratch Agent Link logo and architecture diagram | “This connects an MCP-compatible AI client to the Scratch or TurboWarp tab you choose.” |
| 0:08–0:18 | Show `master-setup.bat` warning | “The setup is local-first and asks before changing configuration. The master command is advanced and risky, so review every prompt.” |
| 0:18–0:28 | Chrome Extensions → Load unpacked → `extension/` | “Browser security requires loading the unpacked extension manually.” |
| 0:28–0:38 | Settings page with read-only permissions enabled | “Read access is separate from edits, playback, and TurboWarp mode.” |
| 0:38–0:50 | Scratch project on Scripts/Code tab, then `scratch_status` result | “The agent can inspect the selected editor tab without receiving your Scratch password or cookies.” |
| 0:50–1:00 | Approval prompt, then final blocks | “Edits are allowlisted and can ask for approval. Review the project and use Scratch’s own save controls.” |

## Video 2: first-time setup

**Title:** `Install Scratch Agent MCP with Codex, OpenCode, Claude, Cursor, or another client`

### Shot list

1. Show the repository root and explain that Node.js 20+ is required.
2. Run `master-setup.bat --dry-run` first. Point out that only detected clients
   are listed.
3. Run `master-setup.bat` and pause on the **ADVANCED / RISKY** warning.
4. Select one client only for the first run. Do not select every option just
   because it is available.
5. Show the local pairing setup output without exposing the token in the final
   upload.
6. Open Chrome or Edge extensions, enable Developer mode, and load `extension/`.
7. Open the extension Settings page and paste the token locally.
8. Open a Scratch project or TurboWarp editor, select Scripts/Code, and refresh
   the extension status.
9. Restart the AI client after its MCP configuration changes.
10. Run `scratch_status` and show the returned editor/project summary.

### Suggested narration

> “The MCP server is a local stdio process. The browser extension is a separate
> local bridge to the editor tab. The token stays on this device. Chrome and
> Edge do not allow a script to silently install an unpacked extension, so that
> click remains manual.”

## Video 3: safe build demo

**Title:** `Build a tiny Scratch script with explicit approval`

Use a new blank project and this sequence:

1. `scratch_status`
2. `scratch_inspect_workspace` with `maxBlocks: 80`
3. Enable **Build scripts** in Settings.
4. Ask the AI to create a short green-flag script using only a move and say
   block.
5. Show the Allow/Deny approval dialog.
6. Choose Allow once.
7. Inspect the workspace again.
8. Use Scratch’s green flag manually; do not enable playback control for the
   first demonstration.

### Safe sample request

```text
Inspect the current Scratch workspace. If it is ready, propose a short script
for the selected sprite that says “Hello MCP” and moves 20 steps. Do not make
the edit until I approve it.
```

## Video 4: troubleshooting

Record a short FAQ with these visible fixes:

- **MCP server is offline:** restart the AI client or run the server manually.
- **Extension is not connected:** check the token in Settings and make sure a
  Scratch/TurboWarp editor tab is open.
- **Workspace not ready:** select Scripts/Code and wait for blocks to appear.
- **No tools appear:** restart the AI client after editing MCP configuration.
- **Token may be exposed:** run `node ./scripts/setup.mjs --rotate`, then pair
  the extension again.

## Upload checklist

- [ ] Token and account/project URLs are blurred.
- [ ] The description links to the repository README.
- [ ] The description says the project is an early prototype.
- [ ] The description explains that browser extension installation is manual.
- [ ] The demo uses a disposable test project.
- [ ] Any AI-generated code is visibly reviewed before it is allowed.
