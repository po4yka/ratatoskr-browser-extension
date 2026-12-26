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
- Nothing replaces a stored terminal snapshot. Otherwise the answer with the newer `status_changed_at` wins, and an older one is dropped.
- Platform keeps `status_changed_at` when only the stage or the percentage changes. An answer with the same time is taken only when the stored snapshot is still the one that was there before the request was sent, because then Platform read it later. When two requests overlap, the first stored answer stays, and the next request brings the current one.
- Each answer counts for its own capture. An operation response must name the requested operation ID; a mismatch is a failed read. A failed read leaves its capture as it was, and the poll still stores the other answers. The next poll asks again.
- When Platform answers `404` with a JSON body, the operation is not there, or it belongs to another user. The popup then says that Platform does not find the operation, and names the last status as the last known one. It offers no retry, because Platform did not end the operation. The extension keeps asking, and the note goes away when Platform finds the operation again. A `404` page of a proxy is an ordinary failed read.
- The popup shows Platform's own status, stage and progress. It invents no stage names.

Tests: `tests/article-submission-protocol.test.ts`, `tests/article-submission-state.test.ts`, `tests/platform-capture-client.test.ts`, `tests/tracked-queue.test.ts`, `tests/operation-tracker.test.ts`, `tests/operation-progress.test.ts`, `tests/operation-poll-isolation.test.ts`, `tests/operation-missing-status.test.ts`.

## Terminal results

- The terminal states are `succeeded`, `partially_succeeded`, `failed` and `cancelled`.
- A reader link appears only for a terminal snapshot with a `knowledge.analysis` result whose target is `analysis:<uuid>`, with the UUID in lowercase. It points to `/documents/<uuid>` on the paired origin, because that page of the web client takes the ID of an analysis.
- Any terminal status will do: `partially_succeeded` can carry an analysis too. Without an analysis there is no link, for example when a `succeeded` snapshot names only a document or a post, or when the analysis is deferred. The ID of a `content.document` or `social.post` result never becomes a link.
- A partial result shows its warning count. A failed or cancelled result says whether a retry is available. No raw backend error is shown.
- The retry button appears only when Platform marks the terminal snapshot retryable. A retry queues a new capture with a new ID and a new idempotency key, from the draft that the open popup still holds.

Tests: `tests/reader-link.test.ts`, `tests/operation-tracker.test.ts`.
