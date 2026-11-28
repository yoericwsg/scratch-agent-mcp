# Security policy

> v1.10.0-beta · (c) reserved vortex studios

The complete current threat model, diagnostics/privacy boundaries, archive policy, scans and crash/cancellation limitations are in [`docs/SECURITY.md`](docs/SECURITY.md). All mutation capabilities now default off; destructive and diagnostic actions always require one-time approval.

Scratch Agent MCP is designed to stay on the local machine:

- The HTTP bridge binds to `127.0.0.1` only.
- Requests require the device-local pairing token.
- CORS is restricted to the extension origin format.
- The extension enforces separate read, edit, playback, and TurboWarp
  permissions.
- Workspace edits can require a one-time browser approval.

## Do not report secrets publicly

Never include a pairing token, `config.json`, `pairing-token.txt`, browser
profile data, cookies, or private project contents in a GitHub issue or video.
If a token may have been exposed, rotate it immediately:

```powershell
node .\scripts\setup.mjs --rotate
```

Then reconnect the extension and restart the MCP client.

## Reporting a vulnerability

For a security issue, use GitHub's private security advisory flow if it is
available for the repository. Otherwise contact the repository maintainer
privately before opening a public issue. Include a minimal reproduction,
affected version, operating system, Node.js version, and whether the issue
requires the user to have already enabled an extension permission.

(c) reserved vortex studios
