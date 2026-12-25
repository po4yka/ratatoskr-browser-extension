import type { OperationSnapshot } from './platform-client';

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
  readonly snapshot: OperationSnapshot;
}

export interface OperationTrackerStore {
  load(): Promise<unknown>;
  save(items: readonly TrackedOperation[]): Promise<void>;
}

interface OperationReader {
  readOperation(request: { readonly operationId: string }): Promise<OperationSnapshot>;
}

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
  constructor(private readonly options: { readonly client: OperationReader; readonly store: OperationTrackerStore }) {}

  async recover(queueItems: readonly AcceptedQueueItem[]): Promise<void> {
    const stored = await this.items();
    // A binding is useful only while the queue still knows the capture.
    const current = stored.filter((operation) => queueItems.some((item) => item.id === operation.captureId));
    const additions = queueItems.flatMap((item) => item.mode === 'tracked' && item.operationId !== undefined && !hasCapture(current, item.id)
      ? [{ captureId: item.id, snapshot: acceptedSnapshot(item.operationId) }]
      : []);
    if (additions.length > 0 || current.length < stored.length) {
      await this.options.store.save([...current, ...additions]);
    }
  }

  async poll(): Promise<void> {
    const current = await this.items();
    const next = await Promise.all(current.map(async (item) => isTerminal(item.snapshot.status)
      ? item
      : applyIfNewer(item, await this.options.client.readOperation({ operationId: item.snapshot.operationId }))));
    await this.options.store.save(next);
  }

  async items(): Promise<readonly TrackedOperation[]> {
    const value = await this.options.store.load();
    return isTrackedOperations(value) ? value : [];
  }
}

function applyIfNewer(current: TrackedOperation, candidate: OperationSnapshot): TrackedOperation {
  return candidate.statusChangedAt > current.snapshot.statusChangedAt ? { ...current, snapshot: candidate } : current;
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
