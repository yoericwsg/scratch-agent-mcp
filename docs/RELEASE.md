# Release candidate · v1.10.0-beta

> (c) reserved vortex studios

Prepared and locally verified on **November 28, 2026**. The private companion prerelease is published; public release approval and hosted CI remain separate gates. The ten workstreams are not a claim of ten elapsed days of development.

## Included

23 MCP tools; 102 shared canonical blocks and strict schemas; persistent client IDs; cancellable bounded command queues and idempotency; generation supervisor and discovery retries; simpler Scratch-themed native HTML/CSS popup/options with collapsed advanced controls and closed-shadow approval; opt-in media/physics/idle/diagnostics; zero-runtime-dependency Python bootstrap; secret-free archive export; regression/UI/live checks; multi-platform CI definition; ten-workstream Added/Changed/Fixed/Security changelog.

## Observed checks

The release report in the task response records the final command results. Baseline: 11 Node tests passed before changes. Local development initially used Node 26.12.0 and Python 3.14.6 on Windows; target runtimes are additionally exercised where available and in the committed CI matrix. Do not infer hosted CI results from this file.

Observed target-runtime results on Windows: **31/31 Node tests on Node 20.19.0 and 22.14.0**, **27/27 installer tests on Python 3.11.17 and 3.12.15** (including tagged-source downloads, old-cache upgrades, reproducible packaging and fail-closed export), and **12/12 Playwright UI/MV3/media tests**. The original 11 Node tests remain in the suite; assertions were extended for new tool/status output rather than removing coverage. Node test binaries were downloaded from the official Node distribution and checked against its SHA-256 manifest. CI for macOS/Linux and ordinary Chrome/Edge release builds remains a separate gate.

- `node --test`: unit, core, schema, configuration, redaction, bridge, identity, queue TTL/cancellation/idempotency and generated-contract checks.
- `python -m pytest`: installer dry-run/rotation, snippets/merge, fallback, private-repo policy, download metadata and archive security checks, using an isolated development virtualenv.
- `npm run test:ui`: twelve Playwright tests at 1280×900 dark and 390×844 light/reduced-motion; real MV3 repeated first-pair identity checks, DOM state transitions, overflow checks, escaped/namespaced SVG and malformed PNG rejection before mutation, and expired injected commands. Screenshots are retained locally under ignored `test-results/`. The in-app preview Lighthouse run reported 100/100 automated accessibility and best-practices scores; this is not a substitute for human accessibility/visual review.
- `npm run test:live`: **opt-in**, new temporary Chromium profile, fresh unsaved Scratch/TurboWarp editors, real stdio → HTTP → MV3 → approved MAIN-world operations. No user browser profile or saved project is used. Temporary credentials/diagnostics are deleted after the run.
- `npm run lint`: per-file syntax, no-eval policy and generated-contract freshness.
- `python setup.py --dry-run`: prerequisite verification, client ID/path output, no writes/network/auth flow.
- `npm audit` / `pip_audit`: run without advisory suppressions.

## Follow-up: repository, installer and connector

On November 28, 2026, the owner signed in through GitHub and the private companion repository was created. Existing authorized Git Credential Manager access then successfully pushed the reviewed extension source and the `v1.10.0-beta` tag. A **private prerelease** was created at https://github.com/yoericwsg/scratch-agent-extension-private/releases/tag/v1.10.0-beta, with the extension ZIP and SHA-256 sidecar; GitHub returned uploaded state and matching SHA-256 metadata. An authenticated run of `python setup.py --tag v1.10.0-beta --private-repo yoericwsg/scratch-agent-extension-private --client opencode` then installed from the private release **without fallback**; all installed archive files were compared byte-for-byte successfully. No credential was added to either repository or MCP config.

The active OpenCode connector was disconnected from the stale prototype process and reconnected to **1.10.0-beta**, advertising **23 tools**. Authenticated `/v1/health` confirmed the version and stable client identity. The old token environment override was removed from this connector only, with a local config backup. MCP connection success is not proof that the user's browser extension/editor is currently paired; manual extension loading remains necessary.

Both setup paths now emit native OpenCode V2 `mcp.servers` entries with `protocol: "legacy"` and no deprecated `enabled` property. Python setup pins `v1.10.0-beta` by default. Advanced setup documents uv, its upstream python-build-standalone repository, and repair steps without overwriting other MCP servers. Follow-up checks: **31/31 Node tests**, **28/28 Python installer tests on both 3.11 and 3.12**, **12/12 Playwright tests**, syntax/generated-contract and secret-pattern checks. The isolated Chromium live acceptance run passed again against both real Scratch and TurboWarp editors. These supplement rather than replace the earlier target-runtime results above.

## Distribution gates (not all implied complete)

1. Supply authorized GitHub access. Provision/verify `OWNER/scratch-agent-extension-private` using `python setup.py --private-repo OWNER/REPO`. Without an existing release, setup explicitly uses cache/bundled source.
2. Export the companion and archive with `python scripts/package_extension.py --companion-dir ../scratch-agent-extension-private`.
3. Review both repositories for secrets and local files. Commit only intended release files; do not add unrelated local work such as an existing untracked master prompt.
4. Push the public release branch; wait for every Node 20/22 × Python 3.11/3.12 × OS job and UI job to pass. No CI job has passed merely because it is defined in YAML.
5. Push the reviewed companion source to the verified **private** remote, tag `v1.10.0-beta`, create a private prerelease and upload `scratch-agent-extension-1.10.0-beta.zip` plus `.sha256` and these notes. The bootstrap uses the authenticated GitHub release asset API and checks a digest when GitHub supplies one.
6. Exercise installation from that private prerelease, not the development fallback. Repeat an ordinary Chrome/Edge manual-load test and macOS/Linux installation before public release approval.
7. Create/push the public release tag only after the preceding gates pass. Do not manufacture a successful tag, hosted CI URL or private repository URL.

Historical blocker: the earlier chat's token authenticated but received HTTP 403 for repository/branch creation. That token's permissions were not bypassed or modified. The later owner-authorized browser session and separately available Git Credential Manager authorization completed the private repository publication described above. Public branch/CI status must still be checked independently; no public release tag is implied.

## Manual Chrome / Edge checklist

Load unpacked from the installer path; open Settings; test loopback URL/token; verify client ID; open Code/Scripts; request status; enable/save one capability at a time; approve edits with keyboard or pointer; verify pending queue/success/error/retry; test denied permission and denied approval; rotate token and reconnect; reload a worker/tab; stop watcher; inspect reduced motion and light/dark preferences.

## Known limitations / semantics

- No promise of permanent compatibility with internal editor APIs; test outputs apply to the editors encountered during the run.
- One extension profile per bridge; competing polls fail clearly. Concurrent separate MCP clients need separate configured ports/local state.
- Runtime reset is intentionally non-destructive to variable values/transforms. It is not a project restore/snapshot engine.
- Pen/Music extensions and broadcast names must already exist in the editor; unavailable blocks are rejected, never fetched automatically.
- Explicit idempotency replay is bounded to 5 minutes and in-memory server lifetime. Interrupted worker mutations report indeterminate, not exactly-once execution across every possible crash.
- Diagnostics are stage-only, fully masked by default. No video watching, account capture or screenshot uploading is implemented.
- Private repo creation/download needs user authorization. Device flow needs an owned OAuth app client ID. No credential means no remote publication.
- The prototype extension source is already public. A private companion is private distribution, not retroactive source secrecy.
- Screenshots are captured by automated tests, but cannot be visually reviewed by an image-incapable model; DOM assertions and a human visual pass are distinct checks.

(c) reserved vortex studios
