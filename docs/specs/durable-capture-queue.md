# Durable capture queue

Local delivery of an explicit capture that survives the suspension of a Manifest V3 service worker. The queue is in `src/queue/`.

## Identity

- The queue stores a record before the first delivery attempt. The record holds a local capture ID and an idempotency key, and both stay the same for every retry and recovery.
- A new intentional capture gets a new ID and a new key.

## States and recovery

The states are `queued`, `submitting`, `retry-wait`, `accepted` and `terminal-failure`.

- The worker stores a claim (`submitting`, with a lease of 1 second) before it calls Platform.
- A claim whose lease has ended is claimed again, also after a worker restart, and is sent with the stored key. Platform is idempotent on that key, so repeated requests create one capture.
- A capture is `accepted` only after the outcome of its current claim is stored. A late outcome of an older claim is ignored.

Tests: `tests/durable-queue.test.ts`.

## Retry

- The attempt count and the next retry time are stored, and an alarm wakes the worker for them.
- The delay starts at 1 second, doubles per attempt, gets a jitter of 0.75 to 1.25, and never exceeds 60 seconds. A positive retry hint from the submitter replaces it. The Platform client passes no such hint today.
- A permanent failure is terminal, and nothing retries it automatically. A revoked device is such a failure: the reason is `authentication-required`, and the paired state is cleared as [device-pairing.md](device-pairing.md) says.
- When authorization itself fails without a revocation, because a refresh fails for a moment or no device is paired, no outcome is stored. The item is claimed again after its lease, and that try does not count as an attempt.

Tests: `tests/durable-queue-auth.test.ts`, `tests/durable-queue.test.ts`.

## Limits

| Limit | Default | At the limit |
|---|---|---|
| Records | 100 | the new capture is rejected |
| Size of one draft | 32,768 bytes | the new capture is rejected |
| Attempts | 8 | terminal, `retry-exhausted` |
| Age | 30 days | terminal, `retention-expired` |

A rejected capture leaves every existing record unchanged. A terminal item gets no further automatic retry. Nothing is discarded silently: accepted and terminal items stay, with their draft, until the user clears the extension data, and they count towards the record limit.

Tests: `tests/durable-queue-bounds.test.ts`.

## Concurrency

Queue changes in one live worker run one after another. Two captures that arrive at the same time are both stored, each with its own ID.

Tests: `tests/durable-queue-concurrency.test.ts`.

## Inspection

The options page shows a read-only summary of each item: its state, attempt count, next retry time and terminal reason. The summary never holds a credential, selected text, a note or a URL.

Tests: `tests/options-queue.test.ts`.
