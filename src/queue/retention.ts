import { withoutPostText, type CaptureDraft } from '../capture/draft';
import { postTextFits } from '../capture/post-text';
import type { QueueItem, QueueLimits, QueueSnapshot, StoredQueueItem } from './types';

export class QueueCapacityError extends Error {
  constructor(readonly limit: 'items' | 'payload', text: string) {
    super(text);
  }
}

interface RetentionContext {
  readonly limits: QueueLimits;
  readonly now: number;
}

export function assertCanEnqueue(context: { readonly draft: CaptureDraft; readonly limits: QueueLimits; readonly snapshot: QueueSnapshot }): void {
  if (context.snapshot.items.filter((item) => !isHistory(item)).length >= context.limits.maxItems) {
    throw new QueueCapacityError('items', 'The local capture queue is full.');
  }
  // The text of a post has the limit of the contract, beside the limit of everything else in the draft.
  if (!postTextFits(context.draft.social?.text ?? '') || draftSize(withoutPostText(context.draft)) > context.limits.maxPayloadBytes) {
    throw new QueueCapacityError('payload', 'The capture is too large for the local queue.');
  }
}

// Entries past their time leave, then the oldest history above its own bound. An undelivered capture never leaves here.
export function retainedItems(items: readonly StoredQueueItem[], context: RetentionContext): readonly StoredQueueItem[] {
  const current = items.filter((item) => (removalTime(item, context.limits) ?? Infinity) > context.now);
  const newestHistory = new Set(current.filter(isHistory)
    .sort((left, right) => historyStart(right) - historyStart(left))
    .slice(0, context.limits.maxHistoryItems));
  return current.filter((item) => !isHistory(item) || newestHistory.has(item));
}

export function removalTime(item: StoredQueueItem, limits: QueueLimits): number | undefined {
  if (isHistory(item)) return historyStart(item) + limits.historyRetentionMs;
  return item.status === 'terminal-failure' ? historyStart(item) + limits.maxRetentionMs : undefined;
}

export function seenItem(item: StoredQueueItem, now: number): StoredQueueItem {
  return item.status === 'terminal-failure' && item.seenAt === undefined ? { ...item, seenAt: now } : item;
}

// A delivered entry, or a failure that the user has seen, no longer needs a place in the capacity.
function isHistory(item: StoredQueueItem): boolean {
  return item.status === 'accepted' || item.seenAt !== undefined;
}

function historyStart(item: StoredQueueItem): number {
  return item.seenAt ?? item.settledAt ?? item.createdAt;
}

export function expiredItem(item: StoredQueueItem, context: RetentionContext): StoredQueueItem {
  return context.now - item.createdAt >= context.limits.maxRetentionMs && isRetained(item)
    ? { ...terminalItem(settledItem(item), 'retention-expired'), settledAt: context.now }
    : item;
}

export function terminalItem(
  item: Omit<StoredQueueItem, 'attemptId' | 'leaseExpiresAt' | 'nextRetryAt' | 'seenAt' | 'settledAt' | 'terminalReason'>,
  terminalReason: NonNullable<QueueItem['terminalReason']>,
): StoredQueueItem {
  return { ...item, draft: withoutPostText(item.draft), status: 'terminal-failure', terminalReason };
}

export function settledItem(item: StoredQueueItem): Omit<StoredQueueItem, 'attemptId' | 'leaseExpiresAt' | 'nextRetryAt' | 'seenAt' | 'settledAt' | 'terminalReason'> {
  return {
    attemptCount: item.attemptCount,
    createdAt: item.createdAt,
    draft: item.draft,
    id: item.id,
    idempotencyKey: item.idempotencyKey,
    ...(item.mode === undefined ? {} : { mode: item.mode }),
    ...(item.operationId === undefined ? {} : { operationId: item.operationId }),
    status: item.status,
  };
}

function draftSize(draft: CaptureDraft): number {
  return new TextEncoder().encode(JSON.stringify(draft)).byteLength;
}

function isRetained(item: StoredQueueItem): boolean {
  return item.status !== 'accepted' && item.status !== 'terminal-failure';
}
