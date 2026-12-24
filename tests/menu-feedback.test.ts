import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeBrowser, page, queuedUrls } from './support/fake-browser';

const now = Date.parse('2026-01-15T12:00:00Z');
const repository = { title: 'Repository', url: 'https://github.com/owner/repository' };

function queuedItem(index: number): object {
  return {
    attemptCount: 1,
    createdAt: now,
    draft: { captureKind: 'page', entryPoint: 'popup', sourcePageUrl: page.url, title: page.title, url: page.url },
    id: `capture-${index}`,
    idempotencyKey: `key-${index}`,
    nextRetryAt: now + 60_000,
    status: 'retry-wait',
  };
}

async function startedBrowser(): Promise<FakeBrowser> {
  const browser = new FakeBrowser();
  await browser.startWorker();
  return browser;
}

beforeEach(() => {
  vi.setSystemTime(now);
  vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('result of a menu click', () => {
  it('confirms a queued capture on the toolbar button', async () => {
    const browser = await startedBrowser();
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-page' }, page);

    await vi.waitFor(() => expect(browser.badge).toBe('✓'));
    expect(browser.title).toMatch(/queued/i);
    expect(queuedUrls(browser)).toEqual([page.url]);
  });

  it('says that the queue is full and keeps every waiting capture', async () => {
    const browser = await startedBrowser();
    browser.storage.set('durableCaptureQueue', { items: Array.from({ length: 100 }, (_, index) => queuedItem(index)) });
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-page' }, page);

    await vi.waitFor(() => expect(browser.badge).toBe('!'));
    expect(browser.title).toMatch(/not saved.*full/i);
    expect(queuedUrls(browser)).toHaveLength(100);
  });

  it('says that a selection is too large', async () => {
    const browser = await startedBrowser();
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-selection', selectionText: 'x'.repeat(40_000) }, page);

    await vi.waitFor(() => expect(browser.title).toMatch(/not saved.*too large/i));
    expect(browser.badge).toBe('!');
  });

  it.each([
    { info: { menuItemId: 'capture-page' }, hint: /not saved.*use this popup/i, kind: 'page', tab: repository },
    { info: { linkUrl: repository.url, menuItemId: 'capture-link' }, hint: /not saved.*open the repository page first/i, kind: 'link', tab: page },
    { info: { menuItemId: 'capture-selection', selectionText: 'text' }, hint: /not saved.*selected text cannot be saved/i, kind: 'selection', tab: repository },
  ])('explains a click on a GitHub repository $kind and queues nothing', async ({ hint, info, tab }) => {
    const browser = await startedBrowser();
    browser.dispatch('contextMenus.onClicked', info, tab);

    await vi.waitFor(() => expect(browser.badge).toBe('!'));
    expect(browser.title).toMatch(hint);
    expect(queuedUrls(browser)).toEqual([]);
  });

  it('says that an address cannot be captured', async () => {
    const browser = await startedBrowser();
    browser.dispatch('contextMenus.onClicked', { linkUrl: 'mailto:someone@example.test', menuItemId: 'capture-link' }, page);

    await vi.waitFor(() => expect(browser.title).toMatch(/not saved.*address/i));
    expect(browser.badge).toBe('!');
  });

  it('says that local storage failed', async () => {
    const browser = await startedBrowser();
    vi.spyOn(browser.storage, 'set').mockImplementation(() => { throw new Error('quota'); });
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-page' }, page);

    await vi.waitFor(() => expect(browser.title).toMatch(/not saved/i));
    expect(browser.badge).toBe('!');
  });

  it('clears the result a minute later, also in a worker that started again', async () => {
    const browser = await startedBrowser();
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-page' }, page);
    await vi.waitFor(() => expect(browser.alarms.has('menu-feedback')).toBe(true));
    expect(browser.alarms.get('menu-feedback')).toBe(now + 60_000);

    await browser.startWorker();
    browser.dispatch('alarms.onAlarm', { name: 'menu-feedback' });

    await vi.waitFor(() => expect(browser.badge).toBe(''));
    expect(browser.title).toBe('Ratatoskr');
  });
});
