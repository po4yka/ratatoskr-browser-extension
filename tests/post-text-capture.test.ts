import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraft, withPostText, type CaptureDraft } from '../src/capture/draft';
import { createPlatformCaptureClient } from '../src/capture/platform-client';
import { cleanPostText, maxPostTextBytes } from '../src/capture/post-text';
import { isCaptureDraft } from '../src/protocol/validation';
import { createQueue } from '../src/queue/queue';
import type { SubmitOutcome } from '../src/queue/types';
import { buildDiagnostics } from '../src/options/diagnostics';
import { FakeBrowser, page } from './support/fake-browser';
import { instagramUrl, threadsUrl } from './support/social-page';

const now = Date.parse('2026-01-15T12:00:00Z');
const xUrl = 'https://x.com/example_author/status/1234567890';

beforeEach(() => vi.setSystemTime(now));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function postDraft(text: string, url = threadsUrl): CaptureDraft {
  return withPostText(createDraft({ entryPoint: 'popup', tab: { title: 'Post', url } }), text);
}

function queueWith(outcome: SubmitOutcome) {
  const sent: CaptureDraft[] = [];
  const state: { now: number; stored: unknown } = { now, stored: { items: [] } };
  const queue = createQueue({
    createAttemptId: () => 'attempt', createCaptureId: () => 'capture', createIdempotencyKey: () => 'key',
    now: () => state.now, random: () => 0,
    store: { load: async () => structuredClone(state.stored), save: async (value) => { state.stored = structuredClone(value); } },
    submit: async ({ draft }) => { sent.push(draft); return outcome; },
  });
  return { queue, sent, state };
}

describe('cleaning a post text', () => {
  it('keeps line breaks and tabs, and removes other control characters and half characters', () => {
    expect(cleanPostText(' \u0000one\u0007\r\ntwo\tthree\u001b[0m\u007f\u0085\nfour\ud800 😀 ')).toBe('one\r\ntwo\tthree[0m\nfour 😀');
  });

  it('gives nothing for a text that has nothing to show', () => {
    expect(cleanPostText(' \n\u200b\u0001 ')).toBe('');
  });
});

describe('a draft with a post text', () => {
  it('accepts a text for each provider, from the popup and the selection command only', () => {
    expect(isCaptureDraft(postDraft('Text'))).toBe(true);
    expect(isCaptureDraft(postDraft('Text', instagramUrl))).toBe(true);
    const social = postDraft('Text').social;
    expect(isCaptureDraft(postDraft('Text', xUrl))).toBe(true);
    expect(isCaptureDraft({ ...postDraft('Text'), url: page.url })).toBe(false);
    expect(isCaptureDraft({ ...postDraft('Text'), entryPoint: 'page-menu', social })).toBe(false);
    expect(isCaptureDraft({ ...postDraft('Text'), captureKind: 'link', entryPoint: 'link-menu', social })).toBe(false);
  });

  it('refuses a text that is not clean, is blank or is too long', () => {
    for (const text of ['', '  ', 'bell\u0007', 'x'.repeat(maxPostTextBytes + 1), 'я'.repeat(maxPostTextBytes / 2 + 1), 7]) {
      const draft = postDraft('Text');
      expect(isCaptureDraft({ ...draft, social: { ...draft.social, text } })).toBe(false);
    }
    expect(isCaptureDraft(postDraft('я'.repeat(maxPostTextBytes / 2)))).toBe(true);
  });
});

describe('menu commands on a post', () => {
  it('sends the selected text of a post, stored once, and keeps every other command a link', () => {
    const selected = createDraft({ entryPoint: 'selection-menu', selectionText: ' Chosen\u0007 text ', tab: { url: threadsUrl } });
    expect(selected.social?.text).toBe('Chosen text');
    expect(selected).not.toHaveProperty('selectionText');
    expect(isCaptureDraft(selected)).toBe(true);
    expect(createDraft({ entryPoint: 'page-menu', tab: { url: threadsUrl } }).social).not.toHaveProperty('text');
    expect(createDraft({ entryPoint: 'link-menu', linkUrl: instagramUrl, tab: page }).social).not.toHaveProperty('text');
  });

  it('sends the selected text of an X post', () => {
    const draft = createDraft({ entryPoint: 'selection-menu', selectionText: 'Chosen', tab: { url: xUrl } });
    expect(draft.social).toMatchObject({ provider: 'x', text: 'Chosen' });
    expect(isCaptureDraft(draft)).toBe(true);
  });

  it('keeps a selection of any other page in the browser', () => {
    for (const url of ['https://x.com/example_author', page.url]) {
      const draft = createDraft({ entryPoint: 'selection-menu', selectionText: 'Private', tab: { url } });
      expect(draft.selectionText).toBe('Private');
      expect(draft.social ?? {}).not.toHaveProperty('text');
    }
  });

  it('keeps a selection in a field that the user edits in the browser', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    const browser = new FakeBrowser();
    await browser.startWorker();
    browser.dispatch('contextMenus.onClicked', { editable: true, menuItemId: 'capture-selection', selectionText: 'Unsent reply' }, { title: 'Post', url: threadsUrl });
    await vi.waitFor(() => expect(browser.badge).toBe('✓'));
    const [item] = (browser.storage.get('durableCaptureQueue') as { items: { draft: CaptureDraft }[] }).items;
    expect(item?.draft.selectionText).toBe('Unsent reply');
    expect(item?.draft.social).not.toHaveProperty('text');
  });

  it('delivers the selected text through the worker and injects nothing', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
      if (init.method === 'POST') bodies.push(JSON.parse(init.body as string));
      return new Response(JSON.stringify({ operation_id: 'op', status: 'accepted' }), { status: 202 });
    });
    const browser = new FakeBrowser();
    await browser.startWorker();
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-selection', selectionText: 'Chosen text' }, { title: 'Post', url: threadsUrl });
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ social: { provider: 'threads', text: 'Chosen text' }, url: threadsUrl });
    // `scripting` is absent from the fake browser, so an injection by the worker would have failed the capture.
    await vi.waitFor(() => expect(JSON.stringify(browser.storage.get('durableCaptureQueue'))).toMatch(/"accepted"/));
    expect(JSON.stringify([...browser.storage])).not.toContain('Chosen text');
  });

  it('says that a selection over the limit is too large, and stores nothing', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    const browser = new FakeBrowser();
    await browser.startWorker();
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-selection', selectionText: 'x'.repeat(maxPostTextBytes + 1) }, { url: threadsUrl });
    await vi.waitFor(() => expect(browser.title).toMatch(/too large/i));
    expect(browser.storage.get('durableCaptureQueue')).toBeUndefined();
  });
});

describe('the text on the wire', () => {
  it('is the member social.text, and is absent when there is none', async () => {
    const bodies: { social: Record<string, unknown> }[] = [];
    const client = createPlatformCaptureClient({
      endpoint: 'https://ratatoskr.example',
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(init?.body as string) as { social: Record<string, unknown> });
        return new Response(JSON.stringify({ operation_id: 'op', status: 'accepted' }), { status: 202 });
      },
    });
    for (const draft of [postDraft('Line one\nLine two'), createDraft({ entryPoint: 'popup', tab: { url: threadsUrl } })]) {
      if (draft.social === undefined) throw new Error('no social draft');
      await client.submit({ accessToken: 'synthetic', idempotencyKey: 'key', social: draft.social, url: draft.url });
    }
    expect(bodies[0]?.social.text).toBe('Line one\nLine two');
    expect(bodies[1]?.social).not.toHaveProperty('text');
  });
});

describe('the text in the queue', () => {
  it('waits with the draft, goes out again after a failure, and leaves on acceptance', async () => {
    const { queue, sent, state } = queueWith({ type: 'retryable' });
    await queue.enqueue(postDraft('Waiting text'));
    await queue.processDue();
    expect(JSON.stringify(state.stored)).toContain('Waiting text');

    const restarted = queueWith({ operationId: 'op', type: 'accepted' });
    restarted.state.stored = state.stored;
    restarted.state.now = now + 60_000;
    await restarted.queue.processDue();
    expect([...sent, ...restarted.sent].map((draft) => draft.social?.text)).toEqual(['Waiting text', 'Waiting text']);
    expect(JSON.stringify(restarted.state.stored)).not.toContain('Waiting text');
    expect(restarted.state.stored).toMatchObject({ items: [{ draft: { social: { provider: 'threads' }, url: threadsUrl }, status: 'accepted' }] });
  });

  it('leaves when nothing will send the capture again', async () => {
    const { queue, state } = queueWith({ reason: 'validation', type: 'terminal' });
    await queue.enqueue(postDraft('Refused text'));
    await queue.processDue();
    expect(state.stored).toMatchObject({ items: [{ status: 'terminal-failure' }] });
    expect(JSON.stringify(state.stored)).not.toContain('Refused text');

    const old = queueWith({ type: 'retryable' });
    await old.queue.enqueue(postDraft('Old text'));
    old.state.now = now + 30 * 24 * 60 * 60 * 1_000;
    await old.queue.processDue();
    expect(old.state.stored).toMatchObject({ items: [{ terminalReason: 'retention-expired' }] });
    expect(JSON.stringify(old.state.stored)).not.toContain('Old text');
  });

  it('takes a text up to its own limit, beside the limit of the rest of the draft', async () => {
    const { queue } = queueWith({ type: 'retryable' });
    await expect(queue.enqueue(postDraft('\n'.repeat(10) + 'x'.repeat(maxPostTextBytes)))).resolves.toBeDefined();
    await expect(queue.enqueue({ ...postDraft('Text'), title: 'x'.repeat(32_768) })).rejects.toMatchObject({ limit: 'payload' });
  });

  it('is absent from diagnostics and from what the queue reports', async () => {
    const { queue, state } = queueWith({ type: 'retryable' });
    await queue.enqueue(postDraft('Hidden text'));
    const stored = (state.stored as { items: Record<string, unknown>[] }).items;
    const report = buildDiagnostics({ browser: { family: 'Chrome', version: '1' }, extensionVersion: '0', operations: [], paired: false, permissions: { endpointOrigin: false }, queue: stored }, { includeUrls: true });
    expect(JSON.stringify([report, await queue.reviewItems()])).not.toContain('Hidden text');
  });
});
