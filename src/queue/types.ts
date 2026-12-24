import type { CaptureDraft } from '../capture/draft';

export type QueueStatus = 'accepted' | 'queued' | 'retry-wait' | 'submitting' | 'terminal-failure';
export type DeliveryMode = 'quick' | 'tracked';

export interface QueueItem {
  readonly attemptCount: number;
  readonly id: string;
  readonly idempotencyKey: string;
  readonly mode?: DeliveryMode;
  readonly nextRetryAt?: number;
  readonly operationId?: string;
  readonly status: QueueStatus;
  readonly terminalReason?: 'authentication-required' | 'policy' | 'retention-expired' | 'retry-exhausted' | 'validation';
}

export interface StoredQueueItem extends QueueItem {
  readonly attemptId?: string;
  readonly createdAt: number;
  readonly draft: CaptureDraft;
  readonly leaseExpiresAt?: number;
  readonly seenAt?: number;
  readonly settledAt?: number;
}

export interface QueueSnapshot {
  readonly items: readonly StoredQueueItem[];
}

export interface QueueStore {
  load(): Promise<unknown>;
  save(snapshot: QueueSnapshot): Promise<void>;
}

export interface QueueAlarm {
  schedule(at: number | undefined): void;
}

export interface QueueLimits {
  readonly historyRetentionMs: number;
  readonly maxAttempts: number;
  readonly maxHistoryItems: number;
  readonly maxItems: number;
  readonly maxPayloadBytes: number;
  readonly maxRetentionMs: number;
}

export type SubmitOutcome =
  | { readonly operationId?: string; readonly type: 'accepted' }
  | { readonly type: 'retryable'; readonly retryAfterMs?: number }
  | { readonly reason: 'authentication-required' | 'policy' | 'validation'; readonly type: 'terminal' };

export interface SubmitRequest {
  readonly draft: CaptureDraft;
  readonly id: string;
  readonly idempotencyKey: string;
}

export type SubmitCapture = (request: SubmitRequest) => Promise<SubmitOutcome>;
