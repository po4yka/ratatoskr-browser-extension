# Options and data controls

What the options page shows and changes: the default capture mode, local state, device revocation, clear-all and the diagnostics export. The message rules are in [extension-message-protocol.md](extension-message-protocol.md).

## Default capture mode

The user chooses `quick` or `tracked`; the default is `quick`. The popup starts with that mode selected, and it never submits a capture by itself: the user still has to save.

## What the page shows

- **Queue:** the ID, delivery mode, state, attempt count, retry time and safe failure category of each item.
- **Device:** paired or not, the Platform origin and the public device ID.
- **Never:** capture URLs, titles, selections, post texts, notes, idempotency keys, credentials or raw backend errors.

Tests: `tests/options-state.test.ts`, `tests/options-queue.test.ts`.

## Revoke the device

- Revocation needs two separate confirmations. One confirmation, or a dismissed dialog, sends nothing and removes nothing.
- The local credential goes away, and the page reports the device as unpaired, only after Platform confirms `DELETE /v1/devices/{device_id}` or says that the device is already unauthorized. After that no request goes out until the user pairs again.
- A network error, a server error or a malformed answer keeps the credential. The page says that revocation was not confirmed, and the user can try again.

Tests: `tests/destructive-confirmations.test.ts`, `tests/device-revocation.test.ts`.

## Clear all data

- Clear-all needs two separate confirmations. A dismissed dialog changes nothing: no revocation, and no storage, alarm, permission or in-memory state is removed.
- If a device is paired, it is revoked first. When revocation is not confirmed, the result is `blocked` and nothing local is erased, so an active device is never orphaned silently.
- Then these go, in order: local, session and sync storage (queue items, operation bindings, preferences and the credential), the queue retry alarm, every granted optional origin, and the in-memory support state.
- The result is `cleared` only when every step succeeded. Otherwise it is `incomplete`, and the reply names the failed step.

Tests: `tests/clear-data.test.ts`.

## Diagnostics export

- The export is built from an allowlist of fields. It never serializes a stored object and filters it afterwards.
- By default it holds only: the schema version, the extension version, the browser family and version, whether a device is paired, the queue and operation counts per state, whether access to the endpoint origin is granted, and the flag that says whether sensitive fields are included. An unknown state counts as `unknown`.
- By default it holds no endpoint and no captured URL.
- The user can include URLs for one support session. The export is then marked as sensitive, and may add the Platform origin and the capture URLs, nothing else.
- That choice is in memory only. After the page is reloaded or closed, the next export leaves the URLs out again.
- Credentials, device secrets, refresh values, authorization headers, idempotency keys, titles, selections, post texts, notes, provider handles, raw errors and other user content can never be exported.

Tests: `tests/diagnostics-redaction.test.ts`.
