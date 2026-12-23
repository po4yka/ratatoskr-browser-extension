# Device pairing

How the extension becomes a registered Ratatoskr device, protects its credential, and disconnects. The options page starts pairing and revocation; see [options-data-controls.md](options-data-controls.md).

## Pairing

- Pairing starts only from an explicit action on the options page. The user enters the Ratatoskr origin and a one-time code from their authenticated primary Platform session.
- The endpoint is an HTTPS origin without a path, query or fragment. The page asks the browser for access to that exact origin only.
- The worker exchanges the code at `POST /v1/devices/pair` with the kind `browser_extension`, and stores the device identity for that origin only.
- The page shows the public device ID and the origin. It never shows a secret.
- After a refused, expired, spent or malformed code the extension stays unpaired. The worker reports only `pairing-failed`.

Tests: `tests/device-pairing.test.ts`, `tests/platform-identity.test.ts`.

## Credential storage

- Access and refresh credentials are in `storage.local`, never in synchronized storage. Where the browser supports it, access is restricted to trusted contexts.
- Only the service worker reads, writes, refreshes or clears them.
- Runtime replies, page contexts, content scripts, diagnostics and exported settings never contain a credential value.
- A request for device credentials gets the error `credential-access-denied`. Nothing is read and nothing is returned.

Tests: `tests/credential-boundary.test.ts`.

## Refresh

- Queued delivery gets its access token through the credential boundary. An expired token is refreshed at `POST /v1/sessions/refresh`.
- Concurrent submissions share one refresh and all use its result.
- A refresh that fails for another reason than revocation keeps the device paired and discloses no credential. The claimed capture is retried after its lease ends.

Tests: `tests/durable-queue-auth.test.ts`, `tests/device-pairing.test.ts`.

## Revoked by Platform

- When Platform answers a refresh with `401`, the device is revoked. The extension deletes the credential, ends the current delivery as `authentication-required`, does not retry it, and shows only the unpaired state.
- A `401` on the capture request itself also ends that delivery as `authentication-required`, but the credential stays.
- The user can pair again later and gets a new device identity.

## Revoked by the user

- The extension revokes only its own stored device ID, with `DELETE /v1/devices/{device_id}` at the exact paired origin. A redirect is an error.
- `204` means revoked, and `401` means that the device was already unauthorized. Both clear the local credential.
- A network error, a server error, an unexpected response or an invalid device ID keeps the credential, because it still works, and reports a safe failure without a secret.

Tests: `tests/device-revocation.test.ts`.
