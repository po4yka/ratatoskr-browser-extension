# Ratatoskr Browser Extension

`ratatoskr-browser-extension` is the explicit browser capture client for Ratatoskr. It lets a user save the current page, selected text, or a supported social/GitHub URL to their local Ratatoskr deployment without exposing provider passwords, session cookies, or hidden browser APIs.

> **Status:** active implementation. The TypeScript Manifest V3 client has explicit draft capture,
> a bounded durable queue, device pairing and revocation, generic/social submission, operation
> tracking, a privacy-preserving options surface, and the capability-gated GitHub repository flow
> described below. Chromium and Firefox MV3 targets, deterministic store material, owner-gated
> release automation, and a composed-profile evidence boundary are implemented.

> [!IMPORTANT]
> **Ratatoskr is in development.** No database holds data that has to survive a schema change.
> While this status holds, these two rules replace what the documents below plan:
>
> - the API and the database keep their first version. There is no `v2` and no later major
>   version.
> - the database has no migrations. One schema definition exists, and a schema change edits it in
>   place.
>
> Only the repository owner changes this status.

## Role in Ratatoskr

The extension is a user-controlled capture surface. It answers one narrow question:

> What does the user explicitly want Ratatoskr to preserve from the page currently open in the browser?

It does not continuously monitor browsing history, scrape logged-in accounts in the background, or become a provider synchronization service.

Typical destinations:

- ordinary web article -> `ratatoskr-extractor`;
- GitHub repository -> `ratatoskr-github`;
- X post -> `ratatoskr-x`;
- Instagram post/reel -> `ratatoskr-instagram`;
- Threads post -> `ratatoskr-threads`;
- generic selected text or note -> Platform capture workflow.

Routing is performed through `ratatoskr-platform`; the extension never connects directly to service databases or internal message buses.

## Core responsibilities

- explicit "Save to Ratatoskr" action;
- capture of the current canonical URL;
- optional selected text, note, tags or collection (see [Project status](#project-status));
- source-platform detection as a routing hint;
- registered-device authentication;
- idempotent submission through the public Edge API;
- operation progress and final result display;
- offline or retry queue for transient local-server failures;
- deep link to the corresponding Ratatoskr web view;
- minimal, transparent browser permissions.

## Explicit capture model

The extension sends only data the user deliberately chooses. `POST /v1/captures` takes the URL with
an `Idempotency-Key` header, and a social permalink adds its provenance. For an X, Instagram or Threads
post, `social` can also hold `text`, the text of the post that the user saw in the popup or selected:

```json
{
  "url": "https://x.com/example/status/1",
  "social": {
    "provider": "x",
    "acquisition": "browser_extension",
    "captured_at": "2026-08-17T06:30:00Z",
    "saved_authority": "explicit_user_capture"
  }
}
```

A click on the toolbar action or a context-menu command creates capture intent. Merely visiting a page does nothing.

## Repository structure

```text
ratatoskr-browser-extension/
├── src/
│   ├── manifests/    # base, Chromium and Firefox manifests
│   ├── background/   # service worker, context menus, options and GitHub runtimes
│   ├── popup/
│   ├── options/
│   ├── protocol/     # typed messages between the extension contexts
│   ├── auth/         # pairing, credential store, revocation
│   ├── capture/      # drafts, Platform client, operation tracking
│   ├── github/       # repository preview and actions
│   ├── queue/        # durable queue and retry alarm
│   ├── content/      # reader of a post text, and message handler; no content script is registered
│   ├── i18n/ and _locales/
│   └── ui/
├── tests/
├── scripts/          # build, packaging, store and smoke commands
├── store/            # listing source
├── assets/
└── docs/
```

One source tree builds a Chromium and a Firefox Manifest V3 target from the same permission baseline.

## Capture surfaces

### Toolbar popup

The popup shows the title and the URL of the draft, the text of an X, Instagram or Threads post with the
choice to leave it out, the quick or tracked mode,
the save action, the GitHub preview for a recognized repository, the operation status, a retry when
Platform allows one, and the reader link when there is an analysis.

### Context menu

The extension requests `activeTab` for the explicit popup/current-page action and
`contextMenus` for the explicit commands below. `scripting` reads the text of an X, Instagram or Threads
post when the user opens the popup on it. It does not request host permissions,
history, cookies, or web-request access.

Available commands:

```text
Save page to Ratatoskr
Save selected text to Ratatoskr
Save link to Ratatoskr
```

The GitHub actions are in the popup only, because each one needs a capability check or a
confirmation. Provider-specific actions remain explicit and are enabled only when the current URL
matches a supported public shape.

### Keyboard shortcut

Not built. A configurable shortcut may open the capture popup. It must not submit content without a visible user action unless the user explicitly enables a one-step capture mode.

## URL and page metadata

The extension reads the URL and the title of the current tab, the target of a chosen link, and the
selected text of the selection command. When the user opens the popup on the permalink of an X, Instagram
or Threads post, it also reads the text of that post, or the text that the user selected there. It reads
no other page content. [The spec](docs/specs/post-text-capture.md) has the rules.

This metadata is not treated as the authoritative extracted document. `ratatoskr-extractor` performs safe retrieval, canonical parsing, provenance, and quality validation on the server side.

For authenticated or private pages, the extension does not transmit the browser DOM, cookies, storage, authorization headers, or session tokens by default.

## Social capture semantics

The extension recognizes only public X post, Instagram post/reel, and Threads post permalinks. It
preserves the URL exactly as the user captured it and submits it to Platform with the capture
instant and this fixed provenance:

```text
provider = x | instagram | threads
acquisition = browser_extension
saved_authority = explicit_user_capture
```

Platform routes that command to the owning social service rather than generic article extraction.
Profiles, lookalike hosts, and unsupported provider paths remain generic captures.

A permalink is routed to a provider only when its path matches the grammar that provider's service accepts, because Platform checks only the host and a refused input would end as a terminal `failed` operation. Anything else, such as an X status id of 20 digits or a Threads post code of 129 characters, is captured as a plain URL through the generic lane. The grammar is the table of XR-021 CONTRACTS.md section R3-15, and it applies on `https` only:

| Provider | Hosts | Path |
| --- | --- | --- |
| X | `x.com`, `www.x.com`, `mobile.x.com`, `twitter.com`, `www.twitter.com`, `mobile.twitter.com` | `^/[A-Za-z0-9_]{1,15}/status/[0-9]{1,19}/?$` |
| Instagram | `instagram.com`, `www.instagram.com` | `^/(?:[^/]+/)?(?:p\|reel\|reels\|tv)/[A-Za-z0-9_-]{1,64}/?$` |
| Threads | `threads.net`, `www.threads.net`, `threads.com`, `www.threads.com` | `^/@[A-Za-z0-9._]{1,30}/post/[A-Za-z0-9_-]{1,128}/?$` |

The X pattern is stricter than the X service on purpose (the service admits any handle and `statuses`); the extension's job is not to promise a lane for an input the lane refuses.

The extension does not read provider cookies, storage, hidden APIs, or native Saved/bookmark state. The
text of an open X, Instagram or Threads post is the only page content that it reads, as
[post-text-capture](docs/specs/post-text-capture.md) says.

For X, the official connector remains authoritative for bookmark synchronization. An explicit extension capture can coexist with a native X bookmark but preserves its own provenance.

An unavailable or deleted source is rendered as unavailable, never as completed. A partial result
can say that the social post was preserved while linked-article extraction failed; it is labelled
partial, and the preserved post alone gives no reader link. Retry remains available only when Platform marks the
terminal outcome retryable.

## GitHub repository workflow

The extension recognizes only an HTTPS `github.com/<owner>/<repository>` root (an optional trailing
slash is accepted for detection). It does not treat issue, pull, tree, blob, release, query-bearing,
fragment-bearing, credential-bearing, port-bearing, or lookalike-host URLs as repository actions.
The original captured URL remains unchanged while the contract-valid root is used for preview.

For a recognized repository, the popup reads Platform's authenticated capability document. It
shows a metadata preview only when the sampled `github` service document is present, non-stale, and
advertises repository preview. If GitHub is absent, stale, or malformed, the popup says the actions
are unavailable and does not silently send the repository through generic article ingestion.

The preview can advertise these closed actions:

```text
metadata
track
star
```

`metadata` adds or refreshes Catalog metadata after an explicit button click. `track` requests
desired backup policy and requires an immediate confirmation dialog. `star` is an external GitHub
write and requires a separate dialog that names the connected account and external effect, plus:

- a connected GitHub account;
- necessary provider scope;
- explicit confirmation;
- an idempotency key;
- an audit record.

Requests go through the paired Platform origin and its Edge-proxied `/v1/gh` routes. The extension
never receives or stores the GitHub access token and never calls GitHub directly. The flow is hidden
until Platform has a healthy configured `github` gateway route.

Action results retain three independent facts: repository metadata, provider star, and desired
backup policy. A partial result can therefore state that metadata and the GitHub star succeeded
while backup-policy publication failed. `accepted` backup policy means accepted for publication;
it never means that backup storage completed or was verified.

## Authentication

The extension registers as a Ratatoskr device through Platform. Current behavior:

- initial pairing with the user's local Ratatoskr instance;
- short-lived access token;
- secure refresh or re-pairing policy;
- token storage in browser extension storage appropriate to the threat model;
- endpoint allowlist and TLS status display;
- explicit revoke from the extension options page. Revocation targets only the paired device at
  the paired HTTPS origin and clears the local credential only after Platform confirms revocation
  or reports the credential already unauthorized.

Provider tokens are never delivered to the extension.

## Offline and retry queue

Captures may occur while the local deployment is unavailable. The extension retains a bounded local queue containing:

- capture ID and idempotency key;
- the draft: URL, title, source page, the selected text of a selection capture, and the text of a post;
- created time;
- delivery mode, attempt count, next retry and terminal reason;
- the accepted operation ID.

Queue entries are size-bounded and visible to the user, and an undelivered capture is never silently discarded. Entries are stored in extension-local storage without encryption. An accepted entry keeps its draft, the selected text included, for 24 hours and then leaves the queue, so delivered entries do not use up the 100 places. The text of a post leaves the entry earlier: on acceptance, or when nothing will send the capture again. [The queue spec](docs/specs/durable-capture-queue.md) lists the limits. Large files are out of scope for the initial extension and should use the web or mobile upload flow.

## Permissions policy

The extension requests the minimum permissions required for its configured surfaces. It should avoid broad host permissions whenever active-tab or explicit host grants are sufficient.

Expected principles:

- use `activeTab` for user-triggered page access;
- request storage only for settings, queue, and device state;
- request the context-menu permission only for the three explicit save commands;
- no `cookies` permission;
- no browsing-history permission;
- no web-request interception for credential capture;
- no persistent content scripts on unrelated sites;
- no remotely hosted executable code.

Every permission must be documented in the store listing and in the repository.
The currently audited manifest baseline and excluded grants are in
[docs/PERMISSIONS.md](docs/PERMISSIONS.md).

## Privacy and security invariants

1. No provider password, cookie, local storage, or authorization header is collected.
2. No background browsing-history collection occurs.
3. A capture requires an explicit user action.
4. Page metadata is a hint; server-side source services remain authoritative.
5. Private-page DOM is not uploaded by default.
6. Provider external writes require separate confirmation and server-side consent validation.
7. Device tokens never enter logs or exported diagnostics.
8. The queue is bounded, inspectable, and clearable.
9. Endpoint changes require explicit user approval.
10. Content scripts are narrowly scoped and do not execute arbitrary remote code.

## Operation progress

The popup offers two explicit modes for its one save:

- **Quick save** durably queues the URL for idempotent Platform delivery and returns immediately;
  it does not wait for extraction or analysis.
- **Tracked save** persists the accepted Platform operation ID and polls its public operation
  snapshot while the popup is open. A worker restart resumes from that ID without creating another
  capture.

Tracked save may present Platform-provided phases such as:

```text
Accepted
Resolving source
Extracting content
Analysing
Stored
Completed with warnings
Failed — retry available
```

Progress is obtained from the public Platform operation API. The extension does not infer completion
from network timing or communicate directly with internal workers. A reader link is offered only for
a finished operation that names an analysis (`knowledge.analysis`); a retry is offered only when
Platform marks a terminal unsuccessful operation retryable.

Social outcome codes are closed at the API boundary: `social.source.unavailable`,
`social.source.deleted`, and `social.linked_article.extraction_failed`. Unknown warning text remains
generic and cannot make the popup claim a post was preserved or deleted.

## Observability and diagnostics

Local diagnostics may include:

```text
extension version
browser version
registered endpoint
pairing state
queued capture count
last submission time
last operation result
API compatibility status
```

A diagnostic export redacts tokens, notes, selected text, private URLs, and user content by default.
It is built from an allowlist of version, browser, pairing, queue-count, and coarse operation-state
fields rather than by filtering a state dump. A support-session switch can add only visibly labeled
endpoint and queued-item URL fields; the switch is memory-only, resets when the options page closes,
and still never exports credentials, titles, selections, notes, tags, or raw backend errors.

## Options, privacy, accessibility, and localization

The options page stores the default quick/tracked capture mode without starting a capture, shows a
safe queue inspector and non-secret paired-device information, and provides paired-device revoke and
clear-all-data controls. Both destructive actions require two named confirmations. Clear-all revokes
the paired device first and reports incomplete cleanup unless local/session/sync storage, queue retry
alarms, the exact optional Platform origin, and volatile support state are all removed.

Popup and options controls use semantic landmarks, heading order, fieldsets, named dialogs, live
regions, visible keyboard focus, focus restoration, and reduced-motion styling. User-visible strings
and manifest metadata resolve through the WebExtension `_locales/en/messages.json` source catalog;
the packaging path copies that catalog deterministically and is ready for future locale catalogs.

## Non-goals

- Browser automation of Instagram, Threads, X, ChatGPT, Claude, or GitHub sessions.
- Access to provider cookies or hidden APIs.
- Continuous browsing-history capture.
- Full page extraction in the extension.
- LLM analysis or search.
- Direct NATS, PostgreSQL, or BlobStore access.
- Automatic provider writes caused by page navigation.
- Large arbitrary file backup in the first version.

## Initial milestones

1. Establish extension tooling, manifest, popup, and options page.
2. Implement active-tab URL capture and registered-device pairing.
3. Add idempotent generic page submission and operation progress.
4. Add notes, selected text, and local retry queue.
5. Add context-menu and keyboard-shortcut surfaces.
6. Add GitHub repository mode selection.
7. Add explicit X, Instagram, and Threads URL recognition.
8. Add compatibility checks and end-to-end tests against local Platform.
9. Add options, revoke/clear-data, redacted diagnostics, accessibility, and localization readiness.
10. **Complete:** add cross-browser packaging, release signing, and workspace integration.

## Workspace integration

`npm run workspace:smoke -- observe ...` validates both packaged targets against an explicitly
supplied task-namespaced workspace profile and public Platform origin. A second `finalize` phase
accepts namespaced teardown evidence; only then can the record say `kind: composed` and
`status: passed`. Local synthetic-server tests remain `kind: fixture` and cannot become
composed-profile evidence. The currently compatible profile exercises the public Platform status
and capability boundary; it does not prove browser capture submission or a live deployment.

Store publication has the same evidence boundary. `npm run release:check` is non-mutating. An
explicit upload either uses owner-held credentials or emits an upload blocker containing exact
missing credential names; local packaging success is never reported as store signing or upload.

## Project status

Implementation-plan items 1–10 now have code and focused tests. The exact local product gate remains
documented in `DEVELOPMENT.md`; publication and composed smoke evidence are recorded separately.

These parts of the documents are not built: notes, tags and collections, submission of the title and,
outside an X, Instagram or Threads post, of the selected text (the queue keeps them, but Platform does not
get them),
a keyboard shortcut, notifications, a badge for delivery results, and a registered content script.
