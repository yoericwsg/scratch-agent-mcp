# Scratch Agent Link extension

> v1.10.0-beta · (c) reserved vortex studios

This is a Chrome/Edge Manifest V3 extension that pairs with the local MCP
server in `../src/server.mjs`.

## Manual install

1. Run `node ../scripts/setup.mjs` or `master-setup.bat`.
2. Open `chrome://extensions` or `edge://extensions`.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select this `extension` folder.
5. Open **Scratch Agent Link → Settings** and paste the local pairing token.
6. Open a Scratch or TurboWarp project and select **Scripts/Code**.

The extension cannot be silently installed by the master command because
Chrome and Edge intentionally require a user action for unpacked extensions.

## Permissions

Read workspace is enabled by default. **Every mutation capability is off by default**, including variables and lists. Creating variables, building scripts,
controlling playback, and TurboWarp mode have separate switches. Workspace edits
also use a one-time Allow/Deny prompt unless the user turns that confirmation
off in Settings.

The service worker polls the loopback bridge only after a token is stored. The
page content script is used only for edit approval; editor operations run from
the extension's permission-checked service worker.

The installed distribution path comes from `python ../setup.py`; the development mirror can still be loaded directly. Bridge URL/port, capabilities, privacy, timeouts and themes are configurable in Settings. After editing source, run `node ../scripts/build-extension.mjs` and reload the extension. Generated contracts in `shared/` must match `src/`.

(c) reserved vortex studios
