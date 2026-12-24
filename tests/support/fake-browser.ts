import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

type Listener = (...args: unknown[]) => unknown;
type MenuEntry = { readonly id: string };

const extensionOrigin = 'chrome-extension://extension-id';
export const optionsUrl = `${extensionOrigin}/options/index.html`;
const pairedDevice = {
  accessToken: 'synthetic-access', deviceId: 'device-1', deviceSecret: 'synthetic-secret', endpoint: 'https://ratatoskr.example',
  expiresAt: Number.MAX_SAFE_INTEGER, refreshToken: 'synthetic-refresh',
};
export const page = { title: 'Example page', url: 'https://example.test/article' };

const catalog = JSON.parse(readFileSync(new URL('../../src/_locales/en/messages.json', import.meta.url), 'utf8')) as Record<string, { message: string } | undefined>;

// What the browser keeps while the worker is stopped: storage and menu entries, never listeners.
export class FakeBrowser {
  readonly alarms = new Map<string, number>();
  badge = '';
  readonly menus = new Map<string, MenuEntry>();
  title = '';
  readonly storage = new Map<string, unknown>([['ratatoskrDeviceCredentials', pairedDevice]]);
  private listeners = new Map<string, Listener[]>();

  async startWorker(): Promise<void> {
    this.listeners = new Map();
    vi.resetModules();
    vi.stubGlobal('chrome', this.api());
    await import('../../src/background/service-worker');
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
      action: {
        setBadgeText: async ({ text }: { text: string }) => { this.badge = text; },
        setTitle: async ({ title }: { title: string }) => { this.title = title; },
      },
      alarms: {
        clear: async (name: string) => this.alarms.delete(name),
        create: (name: string, info: { when: number }) => { this.alarms.set(name, info.when); },
        onAlarm: this.event('alarms.onAlarm'),
      },
      contextMenus: {
        create: (entry: MenuEntry, done?: () => void) => { this.menus.set(entry.id, entry); done?.(); },
        onClicked: this.event('contextMenus.onClicked'),
        removeAll: (done: () => void) => { this.menus.clear(); done(); },
      },
      i18n: { getMessage: (key: string) => catalog[key]?.message ?? '' },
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

export function queuedUrls(browser: FakeBrowser): readonly string[] {
  const snapshot = browser.storage.get('durableCaptureQueue') as { items: { draft: { url: string } }[] } | undefined;
  return snapshot?.items.map((item) => item.draft.url) ?? [];
}
