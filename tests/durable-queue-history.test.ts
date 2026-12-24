import { describe, expect, it } from 'vitest';
import { createOperationTracker, type TrackedOperation } from '../src/capture/operation-tracker';
import { createQueue, QueueCapacityError, type DurableQueue, type QueueLimits } from '../src/queue/queue';
import type { QueueSnapshot, SubmitOutcome } from '../src/queue/types';

const hour = 60 * 60 * 1_000;
const day = 24 * hour;
const draft = {
  captureKind: 'page', entryPoint: 'popup', sourcePageUrl: 'https://example.test/', title: 'Example', url: 'https://example.test/',
} as const;

interface Harness {
  advance(milliseconds: number): void;
  readonly alarms: (number | undefined)[];
  capture(count: number): Promise<void>;
  outcome: SubmitOutcome;
  readonly queue: DurableQueue;
  readonly stored: () => QueueSnapshot;
}

function harness(limits?: QueueLimits): Harness {
  let snapshot: QueueSnapshot = { items: [] };
  let now = 1_000;
  let id = 0;
  const alarms: (number | undefined)[] = [];
  const queue = createQueue({
    alarm: { schedule: (at) => { alarms.push(at); } },
    createAttemptId: () => `attempt-${++id}`,
    createCaptureId: () => `capture-${++id}`,
    createIdempotencyKey: () => `key-${++id}`,
    ...(limits === undefined ? {} : { limits }),
    now: () => now,
    random: () => 0.5,
    store: { load: async () => snapshot, save: async (next) => { snapshot = next; } },
    submit: async () => context.outcome,
  });
  const context: Harness = {
    advance: (milliseconds) => { now += milliseconds; },
    alarms,
    capture: async (count) => {
      for (let index = 0; index < count; index += 1) {
        await queue.enqueue(draft);
        await queue.processDue();
        now += 1;
      }
    },
    outcome: { operationId: 'operation', type: 'accepted' },
    queue,
    stored: () => snapshot,
  };
  return context;
}

async function statuses(queue: DurableQueue): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const item of await queue.items()) counts[item.status] = (counts[item.status] ?? 0) + 1;
  return counts;
}

describe('queue capacity and history', () => {
  it('accepts captures after 100 deliveries and keeps the 100 most recent delivered entries', async () => {
    const { capture, queue } = harness();
    await capture(100);
    const [oldest] = await queue.items();
    await capture(5);

    await expect(statuses(queue)).resolves.toEqual({ accepted: 100 });
    expect((await queue.items()).map((item) => item.id)).not.toContain(oldest?.id);
  });

  it('removes a delivered entry 24 hours after delivery and wakes the worker for it', async () => {
    const { advance, alarms, capture, queue } = harness();
    await capture(1);
    expect(alarms.at(-1)).toBe(1_000 + day);

    advance(day - 2);
    await queue.processDue();
    await expect(statuses(queue)).resolves.toEqual({ accepted: 1 });
    advance(1);
    await queue.processDue();
    await expect(queue.items()).resolves.toEqual([]);
    expect(alarms.at(-1)).toBeUndefined();
  });

  it('refuses a new capture instead of dropping one that was not delivered', async () => {
    const { capture, outcome, queue } = harness();
    expect(outcome.type).toBe('accepted');
    await capture(100);
    for (let index = 0; index < 100; index += 1) await queue.enqueue(draft);

    await expect(queue.enqueue(draft)).rejects.toBeInstanceOf(QueueCapacityError);
    await expect(statuses(queue)).resolves.toEqual({ accepted: 100, queued: 100 });
  });

  it('keeps unseen failures in the capacity until the user reviews them', async () => {
    const context = harness();
    context.outcome = { reason: 'validation', type: 'terminal' };
    await context.capture(100);
    await expect(context.queue.enqueue(draft)).rejects.toBeInstanceOf(QueueCapacityError);

    const reviewed = await context.queue.reviewItems();
    expect(reviewed).toHaveLength(100);
    await expect(context.queue.enqueue(draft)).resolves.toMatchObject({ status: 'queued' });
    await expect(statuses(context.queue)).resolves.toEqual({ queued: 1, 'terminal-failure': 100 });
  });

  it('removes a reviewed failure 24 hours after the first review', async () => {
    const context = harness();
    context.outcome = { reason: 'policy', type: 'terminal' };
    await context.capture(1);
    context.advance(10 * day);
    await context.queue.processDue();
    await context.queue.reviewItems();
    context.advance(day - 1);
    await expect(context.queue.reviewItems()).resolves.toHaveLength(1);
    context.advance(1);
    await context.queue.processDue();
    await expect(context.queue.items()).resolves.toEqual([]);
  });

  it('removes an unseen failure 30 days after it failed, not after it was captured', async () => {
    const context = harness();
    await context.queue.enqueue(draft);
    context.advance(30 * day);
    await context.queue.processDue();
    await expect(context.queue.items()).resolves.toMatchObject([{ status: 'terminal-failure', terminalReason: 'retention-expired' }]);

    context.advance(30 * day - 1);
    await context.queue.processDue();
    await expect(context.queue.items()).resolves.toHaveLength(1);
    context.advance(1);
    await context.queue.processDue();
    await expect(context.queue.items()).resolves.toEqual([]);
  });

  it('never stores more than the capacity and the history together', async () => {
    const context = harness({
      historyRetentionMs: day, maxAttempts: 8, maxHistoryItems: 3, maxItems: 2, maxPayloadBytes: 32_768, maxRetentionMs: 30 * day,
    });
    for (let round = 0; round < 6; round += 1) {
      context.outcome = round % 2 === 0 ? { type: 'accepted' } : { reason: 'validation', type: 'terminal' };
      await context.capture(1);
      await context.queue.reviewItems();
      expect(context.stored().items.length).toBeLessThanOrEqual(5);
    }
    await expect(context.queue.items()).resolves.toHaveLength(3);
  });
});

describe('operation bindings', () => {
  it('drops the binding of a capture that has left the queue', async () => {
    let saved: readonly TrackedOperation[] = [];
    const tracker = createOperationTracker({
      client: { readOperation: async () => { throw new Error('not polled'); } },
      store: { load: async () => saved, save: async (items) => { saved = items; } },
    });
    const items = ['one', 'two'].map((id) => ({ id, mode: 'tracked', operationId: `operation-${id}`, status: 'accepted' }) as const);
    await tracker.recover(items);
    await tracker.recover(items.slice(1));

    expect(saved.map((item) => item.captureId)).toEqual(['two']);
  });
});
