# Browser Extension testing strategy

Required tests:

- URL/kind classification, canonicalization, selected-text/title size and hostile Unicode/HTML.
- Popup/context-menu/action flows and external-write confirmation.
- Content-script/runtime sender/message validation and no credential access.
- Durable queue across service-worker stop/restart, offline, timeout, duplicate submit, retry/cancel/revoke.
- Device pairing/refresh/revoke and no-secret logs/storage export.
- Permission grant/denial/removal and capability degradation.
- CSP/no-eval/no-remote-code, dependency audit, deterministic Chromium/Firefox package contents.
- Target-manifest delta audit, packaged-archive smoke, deterministic store descriptions/screenshots.
- Owner-credential blocker and release workflow least-privilege policy.
- Browser automation on Chromium and the supported Firefox event-page path. This is not built yet.
- Workspace public-Platform smoke with exact profile/revisions/digests and namespaced teardown.
- Options default-mode persistence and safe queue/device projection.
- Double-confirmed revoke/clear-all behavior, focus restoration, and complete residue removal.
- Diagnostics allowlist/redaction against hostile nested URLs, tokens, and user content.
- Popup/options accessibility checklist and localization catalog/package completeness.

Tests use local mock Platform and synthetic pages; no real provider session or private site fixture.
Fixture smoke is always labelled `fixture`; only a live workspace profile followed by verified
teardown can produce passing `composed` evidence. Store API tests validate request plans without
network mutation.

## Test-first

`AGENTS.md` carries the rule: work on one behaviour at a time, add a failing test, then make it pass.

The loop:

1. Write the test that states the behaviour. Run it. Confirm it fails, and read the failure — a test that
   fails because it does not compile has proved nothing about the behaviour.
2. Write the smallest change that makes it pass. Run it again.
3. Refactor only once it is green, adding no test and changing no behaviour.

One check stands behind this, and it cannot see the order: a step in `.github/workflows/fleet.yml`
fails when this repository holds a manifest and a `ci.yml` that never runs a test.

`ratatoskr-workspace/docs/QUALITY_GATES.md` records why the order itself is not checkable, rather
than leaving the gap to be discovered.
