import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (...args: unknown[]) => unknown;
type MenuEntry = { readonly id: string };

const extensionOrigin = 'chrome-extension://extension-id';
const optionsUrl = `${extensionOrigin}/options/index.html`;
const pairedDevice = {
  accessToken: 'synthetic-access', deviceId: 'device-1', deviceSecret: 'synthetic-secret', endpoint: 'https://ratatoskr.example',
  expiresAt: Number.MAX_SAFE_INTEGER, refreshToken: 'synthetic-refresh',
};
const page = { title: 'Example page', url: 'https://example.test/article' };

// What the browser keeps while the worker is stopped: storage and menu entries, never listeners.
class FakeBrowser {
  readonly menus = new Map<string, MenuEntry>();
  readonly storage = new Map<string, unknown>([['ratatoskrDeviceCredentials', pairedDevice]]);
  private listeners = new Map<string, Listener[]>();

  async startWorker(): Promise<void> {
    this.listeners = new Map();
    vi.resetModules();
    vi.stubGlobal('chrome', this.api());
    await import('../src/background/service-worker');
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.length ?? 0;
  }

  dispatch(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }

  sendMessage(message: unknown, sender: unknown): Promise<unknown> {
    return new Promise((resolve) => this.dispatch('runtime.onMessage', message, sender, resolve));
  }

  private event(name: string): { addListener(listener: Listener): void } {
    return { addListener: (listener) => this.listeners.set(name, [...this.listeners.get(name) ?? [], listener]) };
  }

  private api(): unknown {
    return {
      alarms: { clear: async () => true, create: () => undefined, onAlarm: this.event('alarms.onAlarm') },
      contextMenus: {
        create: (entry: MenuEntry, done?: () => void) => { this.menus.set(entry.id, entry); done?.(); },
        onClicked: this.event('contextMenus.onClicked'),
        removeAll: (done: () => void) => { this.menus.clear(); done(); },
      },
      runtime: {
        getURL: (path: string) => `${extensionOrigin}/${path}`,
        id: 'extension-id',
        onInstalled: this.event('runtime.onInstalled'),
        onMessage: this.event('runtime.onMessage'),
      },
      storage: { local: this.storageArea() },
    };
  }

  private storageArea(): unknown {
    return {
      get: async (key: string) => ({ [key]: structuredClone(this.storage.get(key)) }),
      remove: async (key: string) => { this.storage.delete(key); },
      set: async (values: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(values)) this.storage.set(key, structuredClone(value));
      },
      setAccessLevel: async () => undefined,
    };
  }
}

function queuedUrls(browser: FakeBrowser): readonly string[] {
  const snapshot = browser.storage.get('durableCaptureQueue') as { items: { draft: { url: string } }[] } | undefined;
  return snapshot?.items.map((item) => item.draft.url) ?? [];
}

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
      expect(browser.listenerCount(event), event).toBe(1);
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
