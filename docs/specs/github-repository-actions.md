# GitHub repository actions

How the extension recognizes a GitHub repository, shows a preview from GitHub Catalog through Platform, and runs `metadata`, `track` and `star`.

## Recognition

- Only an HTTPS `github.com` repository root counts: one owner segment and one repository segment, with an optional trailing slash.
- Credentials, a port, a query, a fragment, a sub-resource such as issues, pull, tree, blob or release, a look-alike host and another scheme are ordinary captures.
- The draft keeps the original URL and adds only the preview URL. `https://github.com/owner/repository/` gets the preview URL `https://github.com/owner/repository`.

Tests: `tests/github-repository-routing.test.ts`.

## Preview

- The extension asks for a preview only when Platform's authenticated capability document has a non-stale `github` service document that advertises repository preview.
- It offers only the actions that both the service document and the preview response contain.
- The popup shows the validated repository name, the description and primary language when present, the star count and the available actions.
- When GitHub is absent, stale, malformed or no longer capable, the popup says that GitHub actions are unavailable. It neither previews the repository nor submits it as an ordinary capture.

Tests: `tests/github-repository-preview.test.ts`, `tests/github-message-handler.test.ts`.

## Confirmation

- `metadata` runs on the explicit button click. Each `track` and each `star` needs its own visible dialog immediately before the action.
- The star dialog names the repository, the connected account and the external write to GitHub.
- Without a connected account reference, or when the preview does not advertise `star`, the extension does not offer it.
- A cancelled, dismissed, stale or mismatched confirmation sends nothing. A confirmation counts once, for one mode and one repository, and is never remembered.
- One confirmed star creates exactly one request, with fresh confirmation evidence and an idempotency key.

Tests: `tests/github-action-confirmation.test.ts`, `tests/popup-markup.test.ts`.

## Request and result

- The request carries the exact preview target, the mode, an opaque confirmation evidence reference and the idempotency key. Only `star` also carries the account reference.
- The result has three independent parts: metadata, provider star and desired backup. Each is validated and shown separately.

| Part status | Meaning |
|---|---|
| `succeeded`, `already_applied` | done now, or before |
| `accepted` | desired backup only: the policy was accepted; the popup never says that a backup completed or was verified |
| `refused`, `failed`, `skipped` | not done, with a reason |

- The aggregate is `partial` when one part is positive and another is refused or failed, `succeeded` when at least one part is positive and none is refused or failed, and `failed` when no part is positive. A partial result never claims overall success, a completed backup or a rolled-back star.
- A response is invalid when its aggregate contradicts its parts, or when it holds an unknown status or reason. The extension then shows no success.

Tests: `tests/github-action-outcomes.test.ts`.

## Privilege

The flow uses the extension-page-to-worker boundary, the paired device credential and the paired HTTPS endpoint. It receives no GitHub credential, never calls GitHub directly, adds no permission or host permission, and reads no cookie, history, page storage, hidden traffic or page DOM.
