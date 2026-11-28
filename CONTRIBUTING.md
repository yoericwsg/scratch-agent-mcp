# Contributing

> v1.10.0-beta · (c) reserved vortex studios

Thanks for helping improve Scratch Agent MCP. Keep contributions local-first,
explicit, and easy to verify.

## Before opening a pull request

```powershell
npm test
node --check .\src\server.mjs
node --check .\src\core.mjs
node --check .\scripts\setup.mjs
node --check .\scripts\master-setup.mjs
node --check .\extension\service-worker.js
node --check .\extension\content.js
node --check .\extension\options.js
node --check .\extension\popup.js
```

Do not commit `%LOCALAPPDATA%\ScratchAgentMCP\config.json`,
`pairing-token.txt`, screenshots containing a token, browser profiles, or
generated machine-specific MCP config.

## Adding a new capability

Run `npm run build`, `npm run lint`, `python -m pytest` (after installing `requirements-dev.txt`), and `npm run test:ui` as well. `npm run test:live` is opt-in against real blank editor projects in an isolated browser profile. New catalog/validation edits belong in `src/`; generated `extension/shared/` files must be rebuilt, never hand-maintained. Keep the original regression tests and extend coverage.

1. Add validation and normalization in `src/core.mjs`.
2. Add the MCP tool definition and page action in `src/server.mjs`.
3. Add the matching permission check and allowlisted implementation in
   `extension/service-worker.js`.
4. Keep user approval for workspace edits unless the capability is read-only.
5. Add unit and integration coverage under `test/`.
6. Update the README capability table and the extension settings copy.

Avoid broad DOM automation, cloud API access, credential access, project
publishing, project deletion, or hidden background edits.

## Pull requests

Explain what changed, how it was tested, which editor versions you tried, and
whether the change affects Scratch, TurboWarp, or both. Small focused pull
requests are easier to review.

(c) reserved vortex studios
