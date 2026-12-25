import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localizedOperationMessage, retryableOperation } from '../src/popup/operation-panel';
import { decodeCaptureStatusReply } from '../src/protocol/capture-status';

const catalog = JSON.parse(readFileSync(new URL('../src/_locales/en/messages.json', import.meta.url), 'utf8')) as Record<string, { message: string; placeholders?: Record<string, { content: string }> }>;

function getMessage(key: string, values: string | readonly string[] = []): string {
  const entry = catalog[key];
  const list = typeof values === 'string' ? [values] : values;
  return (entry?.message ?? '').replace(/\$([A-Z]+)\$/g, (_match, name: string) => list[Number(entry?.placeholders?.[name.toLowerCase()]?.content.slice(1)) - 1] ?? '');
}

afterEach(() => vi.unstubAllGlobals());

describe('an operation that Platform does not find', () => {
  it('names the last known status as such and offers no retry', () => {
    vi.stubGlobal('chrome', { i18n: { getMessage } });
    const reply = decodeCaptureStatusReply({
      captureId: 'capture-1', mode: 'tracked', operation: { missing: true, progressPercent: 60, retryable: false, stage: 'analysis', status: 'running' },
      protocolVersion: 1, queueStatus: 'accepted', type: 'capture.status',
    });
    if (reply.type !== 'capture.status') throw new Error('The reply was refused.');
    expect(localizedOperationMessage(reply.operation)).toBe('Platform does not find this operation. Last known status: running: analysis (60%)');
    expect(retryableOperation(reply.operation)).toBe(false);
  });

  it('refuses a mark of another type', () => {
    expect(decodeCaptureStatusReply({
      captureId: 'capture-1', mode: 'tracked', operation: { missing: 'yes', retryable: false, status: 'running' },
      protocolVersion: 1, queueStatus: 'accepted', type: 'capture.status',
    })).toMatchObject({ code: 'invalid-message' });
  });
});
