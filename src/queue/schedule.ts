import { removalTime } from './retention';
import type { QueueLimits, StoredQueueItem, SubmitOutcome } from './types';

const maximumRetryDelayMs = 60_000;
const baseRetryDelayMs = 1_000;

export function retryDelay(
  outcome: Extract<SubmitOutcome, { readonly type: 'retryable' }>,
  context: { readonly attemptCount: number; readonly random: () => number },
): number {
  if (isValidRetryAfter(outcome.retryAfterMs)) {
    return outcome.retryAfterMs;
  }
  const exponential = baseRetryDelayMs * 2 ** Math.min(context.attemptCount - 1, 6);
  return Math.round(Math.min(exponential * jitter(context.random()), maximumRetryDelayMs));
}

function isValidRetryAfter(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

function jitter(value: number): number {
  return 0.75 + Math.min(Math.max(value, 0), 1) * 0.5;
}

export function nextWakeAt(items: readonly StoredQueueItem[], context: { readonly limits: QueueLimits; readonly now: number }): number | undefined {
  return items.reduce<number | undefined>(
    (next, item) => earliest(next, removalTime(item, context.limits) ?? retryTime(item, context.now)),
    undefined,
  );
}

function retryTime(item: StoredQueueItem, now: number): number {
  return item.status === 'submitting' ? item.leaseExpiresAt ?? now : item.nextRetryAt ?? now;
}

function earliest(left: number | undefined, right: number): number {
  return left === undefined || right < left ? right : left;
}
