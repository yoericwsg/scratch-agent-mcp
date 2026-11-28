# Contributing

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
