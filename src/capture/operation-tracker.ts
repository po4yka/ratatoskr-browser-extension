import { PlatformCaptureError, type OperationSnapshot } from './platform-client';

export interface OperationTracker {
  items(): Promise<readonly TrackedOperation[]>;
  poll(): Promise<void>;
  recover(items: readonly AcceptedQueueItem[]): Promise<void>;
}

export interface AcceptedQueueItem {
  readonly id: string;
  readonly mode?: 'quick' | 'tracked';
  readonly operationId?: string;
  readonly status: 'accepted';
}

export interface TrackedOperation {
  readonly captureId: string;
  /** Platform did not find the operation at the last request. The snapshot is the last one that it gave. */
  readonly missing?: true;
  readonly snapshot: OperationSnapshot;
}

export interface OperationTrackerStore {
  load(): Promise<unknown>;
  save(items: readonly TrackedOperation[]): Promise<void>;
}

interface OperationReader {
  readOperation(request: { readonly operationId: string }): Promise<OperationSnapshot>;
}

type Answer = OperationSnapshot | 'missing';

export function createOperationTracker(options: { readonly client: OperationReader; readonly store: OperationTrackerStore }): OperationTracker {
  return new PersistedOperationTracker(options);
}

/** `/documents/<id>` of the web client takes the id of an analysis. The id of a document opens nothing there. */
export function readerDeepLink(endpoint: string, snapshot: OperationSnapshot): string | undefined {
  if (!isTerminal(snapshot.status)) return undefined;
  const id = snapshot.results
    .map((result) => result.resultKind === 'knowledge.analysis' ? analysisId(result.target) : undefined)
    .find((candidate) => candidate !== undefined);
  return id === undefined ? undefined : new URL(`/documents/${id}`, endpoint).toString();
}

export function canRetry(snapshot: OperationSnapshot): boolean {
  return snapshot.retryable && isTerminal(snapshot.status) && snapshot.status !== 'succeeded';
}

class PersistedOperationTracker implements OperationTracker {
  private writes: Promise<void> = Promise.resolve();

  constructor(private readonly options: { readonly client: OperationReader; readonly store: OperationTrackerStore }) {}

  recover(queueItems: readonly AcceptedQueueItem[]): Promise<void> {
    return this.update((stored) => {
      // A binding is useful only while the queue still knows the capture.
      const current = stored.filter((operation) => queueItems.some((item) => item.id === operation.captureId));
      const additions = queueItems.flatMap((item) => item.mode === 'tracked' && item.operationId !== undefined && !hasCapture(current, item.id)
        ? [{ captureId: item.id, snapshot: acceptedSnapshot(item.operationId) }]
        : []);
      return additions.length > 0 || current.length < stored.length ? [...current, ...additions] : stored;
    });
  }

  /** Each answer counts for its own capture. A failed read is reported after the other answers are stored. */
  async poll(): Promise<void> {
    const open = (await this.items()).filter((item) => !isTerminal(item.snapshot.status));
    if (open.length === 0) return;
    const reads = await Promise.allSettled(open.map(async (asked) => ({ answer: await this.read(asked.snapshot.operationId), asked })));
    const answers = reads.flatMap((read) => read.status === 'fulfilled' ? [read.value] : []);
    await this.update((stored) => stored.map((item) => {
      const read = answers.find(({ asked }) => asked.captureId === item.captureId);
      return read === undefined ? item : applyAnswer(item, read);
    }));
    const failures = reads.flatMap((read) => read.status === 'rejected' ? [read.reason as unknown] : []);
    if (failures.length > 0) throw failures.find((failure) => hasKind(failure, 'authentication-required')) ?? failures[0];
  }

  private async read(operationId: string): Promise<Answer> {
    try {
      return await this.options.client.readOperation({ operationId });
    } catch (error) {
      if (hasKind(error, 'not-found')) return 'missing';
      throw error;
    }
  }

  async items(): Promise<readonly TrackedOperation[]> {
    const value = await this.options.store.load();
    return isTrackedOperations(value) ? value : [];
  }

  /** Changes the list as it is now. The changes of one worker run one after another, so none overwrites another. */
  private update(change: (stored: readonly TrackedOperation[]) => readonly TrackedOperation[]): Promise<void> {
    const write = this.writes.then(async () => {
      const stored = await this.items();
      const next = change(stored);
      if (next !== stored) await this.options.store.save(next);
    });
    this.writes = write.catch(() => undefined);
    return write;
  }
}

function applyAnswer(item: TrackedOperation, read: { readonly answer: Answer; readonly asked: TrackedOperation }): TrackedOperation {
  const before = { asked: read.asked.snapshot, stored: item.snapshot };
  if (read.answer === 'missing') return isLater(item.snapshot, before) ? { ...item, missing: true } : item;
  return isLater(read.answer, before) ? { captureId: item.captureId, snapshot: read.answer } : item;
}

function hasKind(error: unknown, kind: PlatformCaptureError['kind']): boolean {
  return error instanceof PlatformCaptureError && error.kind === kind;
}

/**
 * Platform keeps `status_changed_at` when only the stage or the percentage changes. With equal times an answer is later
 * only when the stored snapshot is still the one from before the request; otherwise two requests overlapped.
 */
function isLater(answer: OperationSnapshot, before: { readonly asked: OperationSnapshot; readonly stored: OperationSnapshot }): boolean {
  if (isTerminal(before.stored.status)) return false;
  const [next, current] = [instant(answer), instant(before.stored)];
  return next === current ? JSON.stringify(before.asked) === JSON.stringify(before.stored) : next > current;
}

/** A wire time has no trailing zeros in its fraction, so it sorts as text only without the final `Z`. */
function instant(snapshot: OperationSnapshot): string {
  return snapshot.statusChangedAt.replace(/Z$/, '');
}

function acceptedSnapshot(operationId: string): OperationSnapshot {
  return { errors: [], operationId, results: [], retryable: false, status: 'accepted', statusChangedAt: '', warnings: [] };
}

function hasCapture(items: readonly TrackedOperation[], captureId: string): boolean {
  return items.some((item) => item.captureId === captureId);
}

function analysisId(target: string): string | undefined {
  return /^analysis:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(target)?.[1];
}

function isTerminal(status: OperationSnapshot['status']): boolean {
  return status === 'succeeded' || status === 'partially_succeeded' || status === 'failed' || status === 'cancelled';
}

function isTrackedOperations(value: unknown): value is readonly TrackedOperation[] {
  return Array.isArray(value) && value.every(isTrackedOperation);
}

function isTrackedOperation(value: unknown): value is TrackedOperation {
  return isRecord(value) && typeof value.captureId === 'string' && isSnapshot(value.snapshot);
}

function isSnapshot(value: unknown): value is OperationSnapshot {
  return isRecord(value) && hasSnapshotHeader(value) && hasSnapshotCollections(value)
    && isOptionalSocialOutcome(value.socialOutcome);
}

function hasSnapshotHeader(value: Record<string, unknown>): boolean {
  return [
    typeof value.operationId === 'string',
    isStatus(value.status),
    typeof value.retryable === 'boolean',
    typeof value.statusChangedAt === 'string',
  ].every(Boolean);
}

function hasSnapshotCollections(value: Record<string, unknown>): boolean {
  return [Array.isArray(value.errors), Array.isArray(value.results), Array.isArray(value.warnings)].every(Boolean);
}

function isOptionalSocialOutcome(value: unknown): boolean {
  return value === undefined || isSocialOutcome(value);
}

function isSocialOutcome(value: unknown): boolean {
  return isRecord(value) && ((value.kind === 'unavailable'
    && (value.reason === 'deleted' || value.reason === 'unavailable'))
    || (value.kind === 'partial' && value.preservedPost === true && value.linkedArticle === 'extraction_failed'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStatus(value: unknown): value is OperationSnapshot['status'] {
  return value === 'accepted' || value === 'queued' || value === 'running' || value === 'succeeded'
    || value === 'partially_succeeded' || value === 'failed' || value === 'cancelled';
}
