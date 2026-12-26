import { describe, expect, it } from 'vitest';
import { createOperationTracker } from '../src/capture/operation-tracker';
import { createPlatformCaptureClient, type OperationSnapshot } from '../src/capture/platform-client';

type Answer = () => Promise<Response>;

function operation(id: string, change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    errors: [], operation_id: id, progress_percent: 60, results: [], retryable: false, stage: 'analysis',
    status: 'running', status_changed_at: '2026-12-25T10:00:00Z', warnings: [], ...change,
  };
}

const known = (id: string, change?: Record<string, unknown>): Answer => async () => new Response(JSON.stringify(operation(id, change)), { status: 200 });
const refused = (status: number): Answer => async () => new Response(JSON.stringify({ code: 'synthetic.error', message: 'A synthetic error.' }), { status });
const gatewayPage: Answer = async () => new Response('<html></html>', { status: 404 });
const offline: Answer = async () => { throw new TypeError('Failed to fetch'); };

/** Two tracked captures; the test sets what Platform answers for each operation. */
async function setup() {
  let stored: unknown;
  const answers: Record<string, Answer> = { gone: known('gone'), other: known('other') };
  const client = createPlatformCaptureClient({
    endpoint: 'https://ratatoskr.example',
    fetch: async (input) => (answers[String(input).split('/').at(-1) ?? ''] ?? offline)(),
  });
  const tracker = createOperationTracker({
    client: { readOperation: async ({ operationId }) => client.readOperation({ accessToken: 'device-token', operationId }) },
    store: { load: async () => structuredClone(stored), save: async (value) => { stored = structuredClone(value); } },
  });
  await tracker.recover(['gone', 'other'].map((id) => ({ id: `capture-${id}`, mode: 'tracked', operationId: id, status: 'accepted' })));
  await tracker.poll();
  const item = async (id: string) => (await tracker.items()).find((candidate) => candidate.captureId === `capture-${id}`);
  const status = async (id: string): Promise<OperationSnapshot['status'] | undefined> => (await item(id))?.snapshot.status;
  return { answers, item, status, tracker };
}

describe('one poll of several operations', () => {
  it.each([
    ['is refused with 401', refused(401)],
    ['fails with 503', refused(503)],
    ['is answered by a proxy page', gatewayPage],
    ['does not reach Platform', offline],
  ])('applies the other answers when one read %s, and still reports the failure', async (_case, failing) => {
    const { answers, item, status, tracker } = await setup();
    const before = await item('gone');
    answers.gone = failing;
    answers.other = known('other', { status: 'succeeded', status_changed_at: '2026-12-25T10:01:00Z' });

    await expect(tracker.poll()).rejects.toThrow();
    await expect(status('other')).resolves.toBe('succeeded');
    await expect(item('gone')).resolves.toEqual(before);
  });

  it('keeps a capture bound to its requested operation when Platform returns a different ID', async () => {
    const { answers, item, status, tracker } = await setup();
    const before = await item('gone');
    answers.gone = known('other', { status: 'succeeded', status_changed_at: '2026-12-25T10:01:00Z' });
    answers.other = known('other', { status: 'succeeded', status_changed_at: '2026-12-25T10:01:00Z' });

    await expect(tracker.poll()).rejects.toMatchObject({ kind: 'permanent' });
    await expect(item('gone')).resolves.toEqual(before);
    await expect(status('other')).resolves.toBe('succeeded');
    answers.gone = known('gone', { status: 'succeeded', status_changed_at: '2026-12-25T10:02:00Z' });
    await tracker.poll();
    await expect(status('gone')).resolves.toBe('succeeded');
  });

  it('passes a refused credential on, also after another failure', async () => {
    const { answers, tracker } = await setup();
    answers.gone = refused(503);
    answers.other = refused(401);
    await expect(tracker.poll()).rejects.toMatchObject({ kind: 'authentication-required' });
  });

  it('marks an operation that Platform does not find, keeps its last status and applies the others', async () => {
    const { answers, item, status, tracker } = await setup();
    const before = await item('gone');
    answers.gone = refused(404);
    answers.other = known('other', { status: 'succeeded', status_changed_at: '2026-12-25T10:01:00Z' });

    await tracker.poll();
    await expect(item('gone')).resolves.toEqual({ ...before, missing: true });
    await expect(status('other')).resolves.toBe('succeeded');
  });

  it('asks again and drops the mark when Platform finds the operation', async () => {
    const { answers, item, tracker } = await setup();
    const before = await item('gone');
    answers.gone = refused(404);
    await tracker.poll();
    answers.gone = known('gone');
    await tracker.poll();
    await expect(item('gone')).resolves.toEqual(before);
  });
});
