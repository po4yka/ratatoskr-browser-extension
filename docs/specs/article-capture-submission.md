# Article capture submission

How a saved draft reaches Platform, and how a tracked save shows the result. Retry and storage are in [durable-capture-queue.md](durable-capture-queue.md), and social permalinks are in [social-capture-routing.md](social-capture-routing.md).

## Submission

- A draft is submitted only after an explicit user action.
- The request is `POST /v1/captures` with the draft URL in the body and the stable local key in the `idempotency-key` header. The key stays the same through retry and restart, so Platform's operation ID always means the same capture.
- The request never carries a title, a page body, browser credentials or hidden page data. It carries selected text only for an X, Instagram or Threads post, as [post-text-capture.md](post-text-capture.md) says.
- A recognized social permalink also carries its social provenance. It never goes out as a plain article.
- A GitHub repository draft never goes through this path. See [github-repository-actions.md](github-repository-actions.md).

| Response | Outcome in the queue |
|---|---|
| `202` with status `accepted` and an operation ID | accepted |
| `429`, any `5xx`, or a network error | retry |
| `401` | terminal, `authentication-required` |
| anything else | terminal, `validation` |

Every request goes to the paired HTTPS origin, and a redirect is an error.

## Quick and tracked save

- **Quick save** is link-only delivery. The popup shows the capture as queued as soon as the local queue holds it, also when Platform is unavailable. It never waits for extraction or analysis, never shows operation progress, and never infers completion from elapsed time.
- **Tracked save** also stores the operation ID that Platform returns, and polls `/v1/operations/{operation_id}` until a terminal snapshot arrives. The popup asks again every 2 seconds while it is open.
- After a worker restart, polling continues from the stored operation ID.
- A snapshot replaces the stored one only when its `status_changed_at` is newer.
- The popup shows Platform's own status, stage and progress. It invents no stage names.

Tests: `tests/article-submission-protocol.test.ts`, `tests/article-submission-state.test.ts`, `tests/platform-capture-client.test.ts`, `tests/tracked-queue.test.ts`, `tests/operation-tracker.test.ts`.

## Terminal results

- The terminal states are `succeeded`, `partially_succeeded`, `failed` and `cancelled`.
- A reader link appears only for a `succeeded` snapshot with a `content.document` result whose target is a valid `document:<id>`. It points to `/documents/<id>` on the paired origin, for example `/documents/article-1` for `document:article-1`.
- A partial result shows its warning count. A failed or cancelled result says whether a retry is available. No raw backend error is shown.
- The retry button appears only when Platform marks the terminal snapshot retryable. A retry queues a new capture with a new ID and a new idempotency key, from the draft that the open popup still holds.

Tests: `tests/operation-tracker.test.ts`.
