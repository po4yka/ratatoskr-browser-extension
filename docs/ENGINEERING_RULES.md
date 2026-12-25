# Browser Extension engineering rules

> Last reviewed: 2026-12-23

This file holds the detailed rules that `AGENTS.md` points to. Where `ARCHITECTURE.md` already states a
rule in full, this file links to it. Read the section of the subsystem that you change.

## Permissions and page access

[ARCHITECTURE section 5](ARCHITECTURE.md#5-permission-architecture) and
[PERMISSIONS.md](PERMISSIONS.md) hold the policy and the reviewed baseline. In addition:

- Design the permission boundary before the interface of a feature.
- Keep the permission expansion of a feature separate from an unrelated refactor.
- Page access runs only after a user action and ends with it. Do not keep a page observer, and do not
  evaluate JavaScript that a page provides.
- Keep the extension interface out of the page DOM.
- When the browser forbids access to a page, show an unsupported-page result. Do not work around the
  restriction.

## Capture payload

[ARCHITECTURE section 8](ARCHITECTURE.md#8-capture-payload-minimization) lists what a capture never
carries. A normal page capture may carry only documented fields:

- the idempotency key and the original URL;
- the title, when it is useful, and the selected text, when the user chose to include it;
- the capture time, the client and browser version, and safe client capability metadata;
- the note, tags and collection references of the user, and the requested operation mode.

Show the user that a selection is included before it is submitted, because it can hold sensitive text.
Keep a selected quote or a note separate from provider content, as context that the user provided.
Render `captured_at` through `src/protocol/wire-timestamp.ts`, because Platform rejects a fraction that
ends in zero.

## URLs

[ARCHITECTURE section 9](ARCHITECTURE.md#9-url-and-input-handling) holds the scheme and input rules. In
addition:

- Normalize only as much as local display and routing need.
- Redact sensitive query values from logs and diagnostics.
- A scheme outside `http` and `https` needs its own reviewed feature.
- Do not open or execute a URL that a response returned without validation and a user action.

## Social captures

README [Social capture semantics](../README.md#social-capture-semantics) holds the provenance and the
permalink grammar. The authoritative X bookmarks come from the OAuth synchronization of `ratatoskr-x`.
An X, Instagram or Threads capture is a local explicit save, unless another authoritative source says
otherwise. Never call a hidden provider API from the page context.

## GitHub actions

[ARCHITECTURE section 13](ARCHITECTURE.md#13-external-write-confirmations) holds the confirmation rules.
The extension sends a backup policy as the requested intent and does not execute it. The backend keeps
the audit record of a `star`.

## Device credential and endpoint

[ARCHITECTURE section 11](ARCHITECTURE.md#11-device-authentication) holds the pairing rules. In addition:

- Store the minimum credential that Platform needs. Extension storage is not a hardware-backed vault.
- Validate the HTTPS origin, and accept no endpoint change from a page message.
- If the extension ever supports several Ratatoskr instances, keep their profiles explicit and separate.
- Native messaging needs an ADR and a narrow contract with the host application.

## Queue and idempotency

[ARCHITECTURE section 10](ARCHITECTURE.md#10-local-queue-architecture) holds the storage model. The
limits are in `src/queue/queue.ts`. In addition:

- Encrypt or minimize sensitive queued text, as the product policy requires.
- Back off exponentially with jitter, and honour a retry hint of the server.
- Tell authentication, network, policy, validation and server failures apart.
- Do not retry a permanent validation or policy failure.
- After an uncertain outcome, ask for the state of the operation or repeat the same key. Do not create a
  second capture.
- Let the user retry a pending capture, delete it, and edit it where an edit is safe.
- Do not notify the user twice about the same failure.

## Operation progress

[ARCHITECTURE section 14](ARCHITECTURE.md#14-operation-tracking) holds the tracking options. In addition:

- Store the operation ID when Platform accepts the capture.
- Apply an update only when it is later than the stored one. `src/capture/operation-tracker.ts` compares
  `status_changed_at`; [article-capture-submission](specs/article-capture-submission.md#quick-and-tracked-save)
  says what decides when the times are equal.
- Do not store a full result body when a reference is enough.

## Runtime contexts and messages

- Keep the popup and options pages, the worker, the content scripts, the storage layer, the API client
  and the browser adapters separate.
- `window.postMessage` input from a page carries no identity, so treat it as untrusted.
- Do not let another extension or a page call privileged actions through permissive
  externally-connectable rules.
- Validate at runtime at every external boundary, also where TypeScript has a type.
- Keep no shared mutable state in the worker that has to survive a suspension.

## Errors

- Use stable local error classes, and tell the user what to do next.
- Tell these cases apart: unsupported page, permission denied, disconnected device, offline, invalid
  endpoint, payload too large, and refusal by backend policy.
- Do not show or log a raw backend or provider error, a secret, a full selected text or the text of a post.
- Keep the queue item after a failure that can recover.

## Dependencies and packages

[ARCHITECTURE sections 17](ARCHITECTURE.md#17-content-security-policy-and-rendering) and
[18](ARCHITECTURE.md#18-supply-chain-architecture) hold the CSP and supply-chain rules. In addition:

- Add few dependencies, above all for untrusted HTML or for code that asks for browser permissions.
- Audit the build output and the source maps before a publication.
- Packages are deterministic; `tests/package-determinism.test.ts` checks it.

## Local data and telemetry

[ARCHITECTURE section 19](ARCHITECTURE.md#19-privacy-architecture) holds the privacy rules. In addition:

- A local history of page bodies or selections needs its own approval.
- Telemetry, if it is ever added, is explicit and visible to the user.
- Sanitize exported settings in the same way as a diagnostics export.
