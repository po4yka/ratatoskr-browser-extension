import { describe, expect, it } from 'vitest';
import { createOperationTracker, type OperationTracker } from '../src/capture/operation-tracker';
import type { OperationSnapshot } from '../src/capture/platform-client';

const changedAt = '2026-12-25T10:00:00.5Z';
const running: OperationSnapshot = {
  errors: [], operationId: 'operation-1', progressPercent: 10, results: [], retryable: false, stage: 'fetch',
  status: 'running', statusChangedAt: changedAt, warnings: [],
};
const analysing: OperationSnapshot = {
  ...running, progressPercent: 60, results: [{ resultKind: 'content.document', target: 'document:synthetic-1' }], stage: 'analysis',
};
const succeeded: OperationSnapshot = { ...analysing, progressPercent: 100, status: 'succeeded', statusChangedAt: '2026-12-25T10:00:09Z' };

/** A tracker whose answers arrive when the test says so. `reads` holds the open requests in the order they were sent. */
function setup() {
  let stored: unknown;
  const reads: { readonly answer: (snapshot: OperationSnapshot) => void; readonly operationId: string }[] = [];
  const store = {
    load: async () => structuredClone(stored),
    save: async (value: unknown) => { stored = structuredClone(value); },
  };
  const client = {
    readOperation: ({ operationId }: { readonly operationId: string }) => new Promise<OperationSnapshot>((answer) => { reads.push({ answer, operationId }); }),
  };
  return { createTracker: () => createOperationTracker({ client, store }), reads };
}

type Setup = ReturnType<typeof setup>;

function capture(number: number) {
  return { id: `capture-${number}`, mode: 'tracked', operationId: `operation-${number}`, status: 'accepted' } as const;
}

/** Sends one poll and waits until its request is open. */
async function send(tracker: OperationTracker, reads: Setup['reads']): Promise<{ finish(snapshot: OperationSnapshot): Promise<void> }> {
  const index = reads.length;
  const done = tracker.poll();
  await expect.poll(() => reads.length).toBeGreaterThan(index);
  return { finish: async (snapshot) => { reads[index]?.answer(snapshot); await done; } };
}

async function started(first: OperationSnapshot) {
  const { createTracker, reads } = setup();
  const tracker = createTracker();
  await tracker.recover([capture(1)]);
  await (await send(tracker, reads)).finish(first);
  const current = async () => (await tracker.items())[0]?.snapshot;
  return { createTracker, current, reads, tracker };
}

describe('progress of a tracked operation', () => {
  it('shows a new stage and percentage under the same status', async () => {
    const { current, reads, tracker } = await started(running);
    await (await send(tracker, reads)).finish(analysing);
    await expect(current()).resolves.toEqual(analysing);
  });

  it('shows them after a restart of the worker too', async () => {
    const { createTracker, current, reads } = await started(running);
    await (await send(createTracker(), reads)).finish(analysing);
    await expect(current()).resolves.toEqual(analysing);
  });

  it('keeps the first of two overlapping answers of one status, and the next request brings the current one', async () => {
    const { current, reads, tracker } = await started({ ...running, progressPercent: 5 });
    const slow = await send(tracker, reads);
    const fast = await send(tracker, reads);
    await fast.finish(analysing);
    await slow.finish(running);
    await expect(current()).resolves.toEqual(analysing);

    const later = { ...analysing, progressPercent: 80 };
    await (await send(tracker, reads)).finish(later);
    await expect(current()).resolves.toEqual(later);
  });

  it('never replaces a terminal snapshot with an answer that was on its way', async () => {
    const { current, reads, tracker } = await started(running);
    const slow = await send(tracker, reads);
    const fast = await send(tracker, reads);
    await fast.finish(succeeded);
    await slow.finish(analysing);
    await expect(current()).resolves.toEqual(succeeded);
  });

  it('takes a newer status from an overlapping request', async () => {
    const { current, reads, tracker } = await started(running);
    const slow = await send(tracker, reads);
    const fast = await send(tracker, reads);
    await fast.finish(analysing);
    await slow.finish(succeeded);
    await expect(current()).resolves.toEqual(succeeded);
  });

  it.each([
    ['2026-12-25T10:00:00Z', '2026-12-25T10:00:00.5Z'],
    ['2026-12-25T10:00:00.12Z', '2026-12-25T10:00:00.123456Z'],
  ])('orders %s before %s', async (older, newer) => {
    const { current, reads, tracker } = await started({ ...running, statusChangedAt: older });
    const ended = { ...succeeded, statusChangedAt: newer };
    await (await send(tracker, reads)).finish(ended);
    await expect(current()).resolves.toEqual(ended);
  });

  it('does not take an answer with an older time of the status', async () => {
    const { current, reads, tracker } = await started(analysing);
    await (await send(tracker, reads)).finish({ ...running, statusChangedAt: '2026-12-25T10:00:00Z' });
    await expect(current()).resolves.toEqual(analysing);
  });

  it('keeps a capture that was added while a request was open', async () => {
    const { reads, tracker } = await started(running);
    const open = await send(tracker, reads);
    await tracker.recover([capture(1), capture(2)]);
    await open.finish(analysing);
    expect((await tracker.items()).map((item) => item.captureId)).toEqual(['capture-1', 'capture-2']);
  });
});
