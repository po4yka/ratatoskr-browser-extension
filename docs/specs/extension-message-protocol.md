# Extension message protocol

The typed runtime messages between the popup, the options page, the service worker and a content script. Pages cannot use them, and an unknown message never starts a privileged action.

## Messages

Every message has `protocolVersion: 1`, a known `type`, and exactly the fields of that type. Only `pairing.submit` is not checked for extra fields.

| Request | From | Reply |
|---|---|---|
| `popup.stage-draft` | extension page | `capture-draft.staged` |
| `popup.submit-draft` | extension page | `capture.queued` |
| `capture.status` | extension page | `capture.status` |
| `popup.preference.read` | the popup page | `capture.preference` |
| `github.repository.preview`, `github.repository.action` | extension page | `github.repository.previewed`, `github.repository.action-completed` |
| `queue.inspect` | extension page | `queue.inspected` |
| `pairing.submit` | the options page | `pairing.status` |
| `options.state.read`, `options.preference.set`, `options.device.revoke`, `options.data.clear`, `options.diagnostics.export` | the options page | `options.state`, `options.preference.result`, `options.revoke.result`, `options.clear.result`, `options.diagnostics` |
| `content-context` | content script in a tab | `content-context.accepted` |
| `content-context.request` | worker | `content-context` |

- The sender must have the extension's own ID. The popup has no tab in its sender, and a content script has one.
- The options page opens in a tab, so its sender has one too. The worker accepts it by its exact URL, which a content script cannot have.
- Options messages, `pairing.submit` and `popup.preference.read` need the exact URL of the page that owns them. The popup, a content script or another extension page cannot read options state, export diagnostics, revoke the device or clear data. The check comes before any network or storage work.
- `queue.inspected` holds only the ID, state, attempt count, retry time and terminal reason of each item. `options.state` holds only the preference, the public device and the redacted queue.
- Replies carry safe result codes, never stored records or raw errors.

## Rejections

A receiver rejects an unknown version, an unknown type, a malformed or extra field and an unexpected sender. It then changes no state and reads no queue, and its reply is `protocol.error` with one of these codes:

| Code | Meaning |
|---|---|
| `invalid-message` | wrong shape, extra field or missing field |
| `unknown-message` | unknown type, or a status request for an unknown capture |
| `unsupported-protocol-version` | another version; receivers of options, queue, submission, status and GitHub messages answer `invalid-message` instead |
| `unexpected-sender` | wrong extension, page or context |
| `credential-access-denied` | a request for device credentials |
| `queue-unavailable`, `github-unavailable` | the worker could not finish the work |

A rejection never discloses a credential, a queued capture or private page data.

## Rules for the code

- Each receiver handles every accepted type exhaustively at compile time. A new type without a handler fails the type check.
- No persistent content script and no page-level message bridge is registered. The manifest has no static content script and no persistent page access. A future content-script exchange starts only after an explicit user action and uses the runtime protocol, never page `postMessage` input.

Tests: `tests/message-protocol.test.ts`, `tests/message-protocol.exhaustiveness.ts`, `tests/content-message-handler.test.ts`, `tests/github-message-handler.test.ts`, `tests/options-state.test.ts`, `tests/service-worker-restart.test.ts`.
