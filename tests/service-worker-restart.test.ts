import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeBrowser, optionsUrl, page, queuedUrls } from './support/fake-browser';

beforeEach(() => vi.stubGlobal('fetch', async () => { throw new Error('offline'); }));
afterEach(() => vi.unstubAllGlobals());

describe('service worker restart', () => {
  it('queues a menu capture in a worker that starts again without an install event', async () => {
    const browser = new FakeBrowser();
    await browser.startWorker();
    browser.dispatch('runtime.onInstalled', { reason: 'install' });
    expect([...browser.menus.keys()]).toEqual(['capture-page', 'capture-link', 'capture-selection']);

    await browser.startWorker();
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-page' }, page);

    await vi.waitFor(() => expect(queuedUrls(browser)).toEqual([page.url]));
  });

  it('queues one capture for one click in the worker that also saw the install event', async () => {
    const browser = new FakeBrowser();
    await browser.startWorker();
    browser.dispatch('runtime.onInstalled', { reason: 'install' });
    browser.dispatch('contextMenus.onClicked', { menuItemId: 'capture-page' }, page);

    await vi.waitFor(() => expect(queuedUrls(browser)).toEqual([page.url]));
    expect(browser.listenerCount('contextMenus.onClicked')).toBe(1);
  });

  it('registers every listener synchronously at each start', async () => {
    const browser = new FakeBrowser();
    await browser.startWorker();

    for (const event of ['alarms.onAlarm', 'contextMenus.onClicked', 'runtime.onInstalled', 'runtime.onMessage']) {
      expect(browser.listenerCount(event), event).toBeGreaterThan(0);
    }
  });
});

describe('options page in a tab', () => {
  const optionsTab = { id: 'extension-id', tab: { id: 7 }, url: optionsUrl };
  const readState = { protocolVersion: 1, type: 'options.state.read' };

  it('answers the options page, which the manifest opens in a tab', async () => {
    const browser = new FakeBrowser();
    await browser.startWorker();

    await expect(browser.sendMessage(readState, optionsTab)).resolves.toMatchObject({ type: 'options.state' });
  });

  it('accepts a pairing request from the options page in a tab', async () => {
    const browser = new FakeBrowser();
    await browser.startWorker();
    const message = { code: 'one-time-code', endpoint: 'https://ratatoskr.example', protocolVersion: 1, type: 'pairing.submit' };

    await expect(browser.sendMessage(message, optionsTab)).resolves.toMatchObject({ status: 'pairing-failed' });
    await expect(browser.sendMessage(message, { ...optionsTab, url: page.url })).resolves.toMatchObject({ type: 'protocol.error' });
  });

  it('refuses a content script and a foreign extension', async () => {
    const browser = new FakeBrowser();
    await browser.startWorker();

    await expect(browser.sendMessage(readState, { ...optionsTab, url: page.url })).resolves.toMatchObject({ code: 'unexpected-sender' });
    await expect(browser.sendMessage(readState, { ...optionsTab, id: 'other' })).resolves.toMatchObject({ code: 'unexpected-sender' });
  });
});
