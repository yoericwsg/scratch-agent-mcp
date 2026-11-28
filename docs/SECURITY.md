# Security model · v1.10.0-beta

> (c) reserved vortex studios

## Preserved guarantees

- stdio MCP only; HTTP is a private IPv4 loopback extension bridge, never a network MCP endpoint.
- Bearer authorization with timing-safe comparison; strict Host header; Chrome-extension-origin CORS only. CORS is not a substitute for authentication.
- No cookies/account credentials/remote project API reads, publishing, uploads, eval, remote executable scripts or model reasoning access.
- All mutation/playback/turbo/costume/physics/diagnostic/idle capabilities default off. Prototype settings must be explicitly re-enabled after migration.
- One-time approval is mandatory for destructive actions and diagnostics, regardless of session grants or general confirmation preference. Scalar/list permissions are independent.
- Session approvals are scoped to tab, target and tool, expire after a configurable 30–900 seconds, and clear on navigation/settings/disconnect.
- Payload/schema validation at both server and worker; no token enters the editor's MAIN world or approval content script.
- Bounded queues, TTLs, cancellation, mutation deduplication, image dimensions/byte limits and local-only diagnostics.

## Local files and credentials

Pairing config/token files live outside source control, written atomically with restrictive POSIX modes. On Windows, device-local directories inherit the user's profile ACLs; POSIX chmod is not a replacement for Windows ACL administration. Use a private user profile and do not install local state on shared/network folders.

Node's explicit setup command prints the token for the local pairing handoff; never save/publish that terminal output. Structured runtime logs redact credential fields, bearer strings, known token formats, payloads and media. Python never prints or persists GitHub access tokens. Redirected GitHub downloads drop Authorization off the API host. GitHub token permissions are controlled by your account; no hardcoded OAuth app/client secret is provided.

Client snippets contain only Node/server paths. `.gitignore`, archive allowlists and isolated acceptance profiles keep local config, browser profiles, diagnostics and generated client config out of releases. Treat downloaded extension source as executable software and trust only a repository/release you control. Hash validation is integrity checking, not independent publisher authentication.

## Diagnostic / watcher privacy

Diagnostics need both a capability and privacy toggle plus per-operation approval. Masking is on by default and covers the entire stage. Disabling it can reveal artwork; browser chrome and account UI are never captured. Result files are local and have no built-in uploader. A local MCP client with device access can still read local files through other tools; this extension cannot constrain unrelated tools.

The idle watcher hashes bounded non-cloud values locally to detect changes, but sends only booleans/counts, not values, names, project URLs or fingerprints. It never watches videos or captures screens in the background. Notifications stop on expiry/disconnect/disable.

## Boundaries / limitations

The editor VM/Blockly APIs are internal and may change. A malicious/compromised editor can falsify its results; closed-shadow approval improves isolation but cannot defeat a page that controls its entire UI. A cancelled request cannot undo a mutation that already began. Indeterminate operations are not automatically replayed: inspect/reload before retrying.

The extension requests only editor sites, local loopback, storage, scripting and alarms. The loopback host permission covers configurable ports; request validation still accepts only `http://127.0.0.1:1024–65535` with no credentials/path.

## Reporting and scans

Use the repository's private security advisory/contact route. Do not include tokens, config files, screenshots of private work, browser profiles or cookies. Report the version, platform, enabled capabilities, minimal blank-project reproduction and redacted error code.

Upgrade the development environment's pip first (`python -m pip install --upgrade pip`), then run `npm audit --audit-level=moderate` and `python -m pip_audit -r requirements-dev.txt`. `python -m pip_audit --local` additionally audits installed environment tooling. No suppressed advisories are configured. The runtime has no third-party dependency tree; developer tooling still must be audited. Scan results describe their execution date, not future absence of vulnerabilities.

(c) reserved vortex studios
