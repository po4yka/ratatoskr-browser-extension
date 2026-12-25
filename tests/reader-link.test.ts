import { describe, expect, it } from 'vitest';
import { readerDeepLink } from '../src/capture/operation-tracker';
import { createPlatformCaptureClient } from '../src/capture/platform-client';

const endpoint = 'https://ratatoskr.example';
const operationId = '018f0000-0000-7000-8000-000000000a11';
const analysisId = '018f0000-0000-7000-8000-000000000a13';
const document = { result_kind: 'content.document', target: 'document:018f0000-0000-7000-8000-000000000a12' };
const post = { result_kind: 'social.post', target: 'social_source:018f0000-0000-7000-8000-000000000a14' };
const analysis = { result_kind: 'knowledge.analysis', target: `analysis:${analysisId}` };
const link = `${endpoint}/documents/${analysisId}`;

/** An answer of `GET /v1/operations/{operation_id}`, in the shape of the operation contract. */
function answer(change: Record<string, unknown>): Record<string, unknown> {
  return {
    accepted_at: '2026-12-25T10:00:00Z',
    cancellable: false,
    correlation_id: 'correlation:018f0000-0000-7000-8000-000000000a15',
    errors: [],
    kind: 'content.capture.submit',
    operation_id: operationId,
    results: [document, analysis],
    retryable: false,
    status: 'succeeded',
    status_changed_at: '2026-12-25T10:01:00Z',
    terminated_at: '2026-12-25T10:01:00Z',
    warnings: [],
    ...change,
  };
}

async function linkOf(change: Record<string, unknown>): Promise<string | undefined> {
  const client = createPlatformCaptureClient({
    endpoint,
    fetch: async () => new Response(JSON.stringify(answer(change)), { status: 200 }),
  });
  return readerDeepLink(endpoint, await client.readOperation({ accessToken: 'device-token', operationId }));
}

function warning(code: string): Record<string, unknown> {
  return { code, message: 'A synthetic warning.' };
}

describe('reader link of a tracked capture', () => {
  it.each([
    ['after the document', [document, analysis]],
    ['before the document', [analysis, document]],
    ['of a post', [post, analysis]],
    ['alone', [analysis]],
  ])('opens the analysis that Platform names %s', async (_case, results) => {
    await expect(linkOf({ results })).resolves.toBe(link);
  });

  it('opens the analysis of a partial result', async () => {
    await expect(linkOf({ status: 'partially_succeeded', warnings: [warning('knowledge.analysis.partial')] })).resolves.toBe(link);
  });

  it.each([
    ['a success with only a document', { results: [document] }],
    ['a success with only a post', { results: [post] }],
    ['a deferred analysis', { results: [document], status: 'partially_succeeded', warnings: [warning('knowledge.analysis.deferred')] }],
    ['a cancelled operation', { results: [document], status: 'cancelled' }],
    ['a running analysis', { results: [document], stage: 'analysis', status: 'running', terminated_at: null }],
  ])('has no link for %s', async (_case, change) => {
    await expect(linkOf(change)).resolves.toBeUndefined();
  });

  it.each([
    'analysis:../../escape',
    'analysis:',
    'analysis:article-1',
    `analysis:${analysisId}/../x`,
    `analysis:${analysisId.toUpperCase()}`,
    `document:${analysisId}`,
    analysisId,
  ])('has no link for the target %s', async (target) => {
    await expect(linkOf({ results: [{ result_kind: 'knowledge.analysis', target }] })).resolves.toBeUndefined();
  });

  it('does not take an analysis target from a result of another kind', async () => {
    await expect(linkOf({ results: [{ ...document, target: analysis.target }] })).resolves.toBeUndefined();
  });
});
