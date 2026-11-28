# Changelog

> (c) reserved vortex studios

## 1.10.0-beta — candidate, November 28, 2026

The following ten “days” are the requested delivery workstreams, **not claims of ten elapsed development days or backdated commits**. Publication and hosted CI remain separate release gates; see `docs/RELEASE.md`.

### Day 1 — Foundation & release skeleton
- **Added:** Persistent client IDs, shared configuration and structured redacted runtime logging.
- **Changed:** Server/extension release identity to 1.10.0-beta; retained zero runtime package dependencies.
- **Fixed:** Missing legacy client IDs now migrate without rotating pairing tokens; corrupt config is not silently overwritten.
- **Security:** Device-local config remains outside source; atomic private-mode writes and non-secret snippets.

### Day 2 — Bridge reliability
- **Added:** Command deadlines, cancellation checks, bounded queues, idempotency keys and health/version/identity endpoints.
- **Changed:** Initial calls wait for a connecting extension; stale poll generations drain before replacement.
- **Fixed:** Global polling-boolean restart race, expired queue entries and first-call pairing/discovery race.
- **Security:** Strict Host/CORS checks, timing-safe bearer comparison, no stale mutation replay after cancellation.

### Day 3 — Session detection
- **Added:** Bounded VM/Blockly discovery with five retries, editor selection/cache and navigation invalidation.
- **Changed:** Popup/options distinguish pairing, connecting, connected, degraded, disconnected and error.
- **Fixed:** Full-tab Chromium options pages are no longer rejected just because `sender.tab` exists.
- **Security:** Editor target identity is rechecked after approval; no token enters MAIN world.

### Day 4 — Settings & safety
- **Added:** Complete connection/capability/privacy/limits/advanced controls; visible client ID, copy, last-seen, retry and reset.
- **Changed:** Every mutation capability, including prototype variable defaults, now requires explicit opt-in.
- **Fixed:** Approval keyboard trap, background inertness, focus restoration, timeout and structured UI failures.
- **Security:** Mandatory per-operation destructive/diagnostic approval; tab/target/tool-scoped expiring session grants.

### Day 5 — Block catalog expansion
- **Added:** Motion, looks, sound, events, control, sensing, operators, data, pen and music blocks; nested conditions/reporters/substacks.
- **Changed:** One catalog and validator generate server/extension contracts rather than maintaining drifting copies.
- **Fixed:** Unsupported inputs, invalid dropdowns, terminal stack order and excessive nested scripts fail before import.
- **Security:** Strict recursive schemas, bounded node/depth/text limits, no eval or remote block code loading.

### Day 6 — Scripts & workspace mutations
- **Added:** ID-based stack movement, attach/detach, subtree duplication and guarded deletion; richer inspection/tree/selection output.
- **Changed:** Scripts import through grouped native Blockly XML with safe variable/list references.
- **Fixed:** Cycle/occupied-destination handling, duplicate IDs, and rollback of newly imported stacks on XML failure.
- **Security:** Worker execution markers prevent automatic replay of uncertain mutations; changed settings invalidate approvals.

### Day 7 — Costumes & media
- **Added:** Blank/local PNG/SVG costumes and backdrops, selection, rename, guarded deletion, thumbnail metadata and runtime reads.
- **Changed:** Media uses local VM assets, never URL downloads; runtime values are bounded and explicitly truncated.
- **Fixed:** Format mismatch, invalid dimensions/centers and last-costume deletion are rejected with actionable errors.
- **Security:** 5 MB/4096-pixel ceilings, static self-contained SVG checks, no raw media in logs or MCP diagnostics output.

### Day 8 — Physics & idle watcher
- **Added:** Finite gravity/jump/ground-collision/edge-bounce script helper, opt-in metadata watcher and local stage diagnostics.
- **Changed:** Simpler Scratch-blue/orange options and popup, advanced controls collapsed by default, native spring motion and reduced-motion fallback without a UI framework migration.
- **Fixed:** Idle reads are serialized with VM commands; watcher stops on disconnect/settings/navigation/expiry.
- **Security:** No physics-engine claim, no automatic helper execution, no video/background screen capture or uploads; diagnostic stage masking defaults on.

### Day 9 — Python installer
- **Added:** Python 3.11+ bootstrap, prerequisite checks, private repo provisioning, authenticated prerelease download and device-flow support.
- **Changed:** Stable device-local extension path, dry-run/rotation/repo/path/client flags, reviewable client integration snippets.
- **Fixed:** GitHub failures visibly fall back to a valid cached/bundled extension without destroying the prior installation.
- **Security:** GitHub credentials remain in memory; public companions, zip traversal/symlinks and oversized archives fail closed.

### Day 10 — Polish, tests & release preparation
- **Added:** Expanded regression suite, Playwright responsive/theme/error-state checks, real isolated MV3/editor smoke runner, CI matrix and reproducible archive/checksum export.
- **Changed:** All user surfaces carry the required footer; architecture/security/release and integration guidance describe actual behavior.
- **Fixed:** Legacy advanced setup dry-run no longer blocks on interactive client selection; multi-file syntax checks run each file individually.
- **Security:** No advisory suppressions; secret-free packaging allowlist and explicit unverified publication/OS gates. No tag or CI success is fabricated.

## 0.2.0

- Added `master-setup.bat` and `scripts/master-setup.mjs`, an explicitly labelled advanced/risky wizard with detection, yes/no confirmations, dry-run mode, config backups, and client selection.
- Added reviewable integration output for Codex CLI, OpenCode, Claude Code, Claude Desktop, Cursor, Antigravity IDE, and generic MCP clients.
- Added clearer browser-extension installation instructions and a safety-focused integrations guide.
- Kept pairing tokens device-local and out of generated client configuration.

(c) reserved vortex studios
