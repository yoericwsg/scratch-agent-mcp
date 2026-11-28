# Architecture · v1.10.0-beta

> (c) reserved vortex studios

```text
MCP client --stdio JSON-RPC--> src/server.mjs
  --127.0.0.1 + bearer--> MV3 service worker (long polling)
    --capability / validation / approval--> chrome.scripting.executeScript (MAIN)
      --> local Scratch/TurboWarp VM + Blockly workspace
```

## Ownership and trust

`src/config.mjs` owns persistent device identity; `src/logging.mjs` owns bounded redacted stderr logs; `src/protocol.mjs` defines strict tool schemas, protocol version and shared input checks. `src/catalog.mjs` and `src/core.mjs` own canonical blocks, structural limits, image validation and finite physics composition. The extension's generated copies are produced by `scripts/build-extension.mjs`, not independently maintained catalogs.

`extension/service-worker.js` is the permission authority. Extension UI messages must originate from this extension URL; a full-tab options page may legitimately have `sender.tab`. Content scripts cannot send arbitrary commands. There is no page `postMessage` execution listener. `runEditorCommand` in `editor.js` is a self-contained serializable function with structured results and no external closures/eval.

The editor itself is an untrusted execution environment: a compromised Scratch/TurboWarp page can falsify VM data. Pairing protects the local bridge, not the integrity of third-party editor internals. No token is passed to MAIN world or content scripts.

## Connection and queue lifecycle

The worker supervisor increments a generation and aborts the previous generation on settings changes. The old loop drains before the next starts. All waits/fetches are bounded and check generation. Service-worker alarms recover offline sessions; suspension stops the watcher. Only one long poll can be active on the server. Use one paired browser profile per bridge.

The UI reports pairing → connecting → connected, or degraded/error/disconnected. Editor discovery prefers an active valid editor tab, then the last valid tab. VM/workspace references are cached only with the current page URL and live workspace; navigation invalidates tab state and session approvals. Loading retries are bounded at 0, 0.5, 1, 2 and 4 seconds.

The server queues initial requests while the worker connects. Pending operations expire after 60 seconds by default, are removed on cancellation/stdin EOF and cannot be retrieved after expiry. Re-delivery retains the command ID; a worker-session cache prevents duplicate execution. At most 64 commands and 256 idempotency records are held. Cached keys expire after 5 minutes. Reusing a key with different arguments fails closed.

Before mutation, worker validates permission, approved target identity, current settings, command deadline and server liveness. A persisted execution marker precedes the edit. If suspension interrupts it, subsequent delivery is reported indeterminate rather than retried. An editor timeout blocks further mutations in that tab until navigation/reload; it cannot roll back an already running operation. Blockly grouped edits are undoable in the editor; partial XML import rolls back newly created stacks only.

## Editor operations

Scripts use native Blockly XML with nested `<value>`, `<statement>` and `<next>` nodes. Import preflights catalog entries, loaded extension blocks and referenced non-cloud variables/lists/broadcasts. Stack moves check for cycles, empty destinations and compatible connections; duplicates regenerate block IDs while keeping variable references. Deletion never removes the last costume.

Costumes use local VM storage/createAsset/addCostume, passing a supplied in-memory asset, never remote URLs. Diagnostics capture only a stage canvas, mask it completely by default, then save a PNG and minimal metadata below the device-local diagnostics directory. No raw screenshot is sent as MCP content.

Idle watching is separate from polling, bounded to 5 minutes, skipped during commands and serialized through the VM lane. Only block count and change booleans are emitted as `notifications/message`; fingerprints and values are not forwarded. Runtime reads are bounded/truncated, exclude cloud variables, and never call remote Scratch APIs.

## Build and distribution

Node/Python have no runtime packages. Playwright and pytest are development dependencies. Public source includes server, contracts, tests, docs and the prototype-derived extension development mirror. The private companion is a distinct distribution destination; exporting it does not make public history private. Archives are allowlisted, reproducible in entry timestamps and shipped with SHA-256 hashes.

The Python bootstrap checks prerequisites, optionally provisions/verifies a private repository, installs a release to a stable path, rotates local credentials only when requested, and generates non-secret client snippets. Zip extraction rejects traversal, absolute/drive paths, symlinks, `.git` entries, excessive counts and decompressed sizes. Existing cache survives failed extraction.

(c) reserved vortex studios
