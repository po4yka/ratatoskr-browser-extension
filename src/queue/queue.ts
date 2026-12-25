import { withoutPostText, type CaptureDraft } from '../capture/draft';
import { assertCanEnqueue, expiredItem, retainedItems, seenItem, settledItem, terminalItem } from './retention';
import { presentQueueItem, replaceQueueItem } from './items';
import { nextWakeAt, retryDelay } from './schedule';
import { SerialQueueOperations } from './serial';
import type { DeliveryMode, QueueAlarm, QueueItem, QueueLimits, QueueSnapshot, QueueStore, StoredQueueItem, SubmitCapture, SubmitOutcome } from './types';

const submissionLeaseMs = 1_000;

const defaultLimits: QueueLimits = {
  historyRetentionMs: 24 * 60 * 60 * 1_000,
  maxAttempts: 8,
  maxHistoryItems: 100,
  maxItems: 100,
  maxPayloadBytes: 32_768,
  maxRetentionMs: 30 * 24 * 60 * 60 * 1_000,
};

export interface QueueOptions {
  readonly alarm?: QueueAlarm;
  readonly createAttemptId: () => string;
  readonly createCaptureId: () => string;
  readonly createIdempotencyKey: () => string;
  readonly now: () => number;
  readonly random: () => number;
  readonly limits?: QueueLimits;
  readonly store: QueueStore;
  readonly submit: SubmitCapture;
}

export { QueueCapacityError } from './retention';
export type { QueueLimits } from './types';

export interface DurableQueue {
  enqueue(draft: CaptureDraft, mode?: DeliveryMode): Promise<QueueItem>;
  items(): Promise<readonly QueueItem[]>;
  processDue(): Promise<void>;
  /** Reads the items for a page that shows them, and records that the user has seen the failures. */
  reviewItems(): Promise<readonly QueueItem[]>;
}

export function createQueue(options: QueueOptions): DurableQueue {
  return new StorageBackedQueue(options);
}

class StorageBackedQueue implements DurableQueue {
  private readonly operations = new SerialQueueOperations();

  constructor(private readonly options: QueueOptions) {}

  enqueue(draft: CaptureDraft, mode: DeliveryMode = 'quick'): Promise<QueueItem> {
    return this.operations.run(() => this.enqueuePersisted(draft, mode));
  }

  items(): Promise<readonly QueueItem[]> {
    return this.operations.run(() => this.readItems());
  }

  reviewItems(): Promise<readonly QueueItem[]> {
    return this.operations.run(() => this.markSeen());
  }

  async processDue(): Promise<void> {
    const claim = await this.operations.run(() => this.claimDueAfterExpiry());
    if (claim === undefined) {
      return;
    }
    const outcome = await this.options.submit({ draft: claim.draft, id: claim.id, idempotencyKey: claim.idempotencyKey });
    await this.operations.run(() => this.complete({ attemptId: claim.attemptId, id: claim.id, outcome }));
  }

  private async enqueuePersisted(draft: CaptureDraft, mode: DeliveryMode): Promise<QueueItem> {
    const snapshot = { items: this.retained(await readSnapshot(this.options.store)) };
    assertCanEnqueue({ draft, limits: this.limits, snapshot });
    const item: StoredQueueItem = {
      attemptCount: 0,
      createdAt: this.options.now(),
      draft,
      id: this.options.createCaptureId(),
      idempotencyKey: this.options.createIdempotencyKey(),
      mode,
      status: 'queued',
    };
    await this.save({ items: [...snapshot.items, item] });
    return presentQueueItem(item);
  }

  private async readItems(): Promise<readonly QueueItem[]> {
    const snapshot = await readSnapshot(this.options.store);
    return snapshot.items.map(presentQueueItem);
  }

  private async markSeen(): Promise<readonly QueueItem[]> {
    const snapshot = await readSnapshot(this.options.store);
    const items = snapshot.items.map((item) => seenItem(item, this.options.now()));
    if (items.some((item, index) => item !== snapshot.items[index])) {
      await this.save({ items });
    }
    return items.map(presentQueueItem);
  }

  private async claimDueAfterExpiry(): Promise<StoredQueueItem | undefined> {
    await this.expireRetainedItems();
    return this.claimDue();
  }

  private async claimDue(): Promise<StoredQueueItem | undefined> {
    const snapshot = await readSnapshot(this.options.store);
    const now = this.options.now();
    const item = snapshot.items.find((candidate) => isDue(candidate, now));
    if (item === undefined) {
      return undefined;
    }
    const claimed: StoredQueueItem = {
      ...item,
      attemptId: this.options.createAttemptId(),
      leaseExpiresAt: now + submissionLeaseMs,
      status: 'submitting',
    };
    await this.save({ items: replaceQueueItem(snapshot.items, claimed) });
    return claimed;
  }

  private async complete(completion: QueueCompletion): Promise<void> {
    const snapshot = await readSnapshot(this.options.store);
    const item = snapshot.items.find((candidate) => candidate.id === completion.id);
    if (item === undefined || item.status !== 'submitting' || item.attemptId !== completion.attemptId) {
      return;
    }
    await this.save({ items: replaceQueueItem(snapshot.items, completedItem(item, {
      limits: this.limits,
      now: this.options.now(),
      outcome: completion.outcome,
      random: this.options.random,
    })) });
  }

  private async save(snapshot: QueueSnapshot): Promise<void> {
    const items = this.retained(snapshot);
    await this.options.store.save({ items });
    this.options.alarm?.schedule(nextWakeAt(items, { limits: this.limits, now: this.options.now() }));
  }

  private retained(snapshot: QueueSnapshot): readonly StoredQueueItem[] {
    return retainedItems(snapshot.items, { limits: this.limits, now: this.options.now() });
  }

  private get limits(): QueueLimits {
    return this.options.limits ?? defaultLimits;
  }

  private async expireRetainedItems(): Promise<void> {
    const snapshot = await readSnapshot(this.options.store);
    const items = snapshot.items.map((item) => expiredItem(item, { limits: this.limits, now: this.options.now() }));
    if (this.retained({ items }).length < items.length || items.some((item, index) => item !== snapshot.items[index])) {
      await this.save({ items });
    }
  }
}

async function readSnapshot(store: QueueStore): Promise<QueueSnapshot> {
  const value = await store.load();
  return hasSnapshot(value) ? value : { items: [] };
}

function hasSnapshot(value: unknown): value is QueueSnapshot {
  return typeof value === 'object' && value !== null && 'items' in value && Array.isArray(value.items);
}

function isDue(item: StoredQueueItem, now: number): boolean {
  return item.status === 'queued'
    || (item.status === 'retry-wait' && (item.nextRetryAt ?? now) <= now)
    || (item.status === 'submitting' && (item.leaseExpiresAt ?? now) <= now);
}

interface QueueCompletion {
  readonly attemptId: string | undefined;
  readonly id: string;
  readonly outcome: SubmitOutcome;
}

interface CompletionContext {
  readonly limits: QueueLimits;
  readonly now: number;
  readonly outcome: SubmitOutcome;
  readonly random: () => number;
}

function completedItem(item: StoredQueueItem, context: CompletionContext): StoredQueueItem {
  // Nothing sends a settled capture again, so the text of a post leaves with the last attempt.
  const settled = { ...settledItem(item), draft: withoutPostText(item.draft), settledAt: context.now };
  if (context.outcome.type === 'accepted') {
    return { ...settled, attemptCount: item.attemptCount + 1, ...(context.outcome.operationId === undefined ? {} : { operationId: context.outcome.operationId }), status: 'accepted' };
  }
  if (context.outcome.type === 'terminal') {
    return { ...settled, attemptCount: item.attemptCount + 1, status: 'terminal-failure', terminalReason: context.outcome.reason };
  }
  if (item.attemptCount + 1 >= context.limits.maxAttempts) {
    return terminalItem(settled, 'retry-exhausted');
  }
  return {
    ...settledItem(item),
    attemptCount: item.attemptCount + 1,
    nextRetryAt: context.now + retryDelay(context.outcome, { attemptCount: item.attemptCount + 1, random: context.random }),
    status: 'retry-wait',
  };
}
