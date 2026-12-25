import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const markup = readFileSync(new URL('../src/popup/index.html', import.meta.url), 'utf8').replace(/<script.*<\/script>/, '');
const catalog = JSON.parse(readFileSync(new URL('../src/_locales/en/messages.json', import.meta.url), 'utf8')) as Record<string, { message: string } | undefined>;
const article = 'https://example.test/article';
const repository = 'https://github.com/owner/repository';

interface SentMessage { readonly captureId?: string; readonly draft?: { readonly url: string }; readonly mode?: string; readonly type: string }

afterEach(() => vi.unstubAllGlobals());

async function openPopup(options: { readonly failSave?: boolean; readonly preference?: 'quick' | 'tracked'; readonly url: string }) {
  const popup = new JSDOM(markup, { url: 'https://extension.test/popup/index.html' });
  const messages: SentMessage[] = [];
  const captures = () => messages.filter(({ draft }) => draft !== undefined);
  const answer = (message: SentMessage): unknown => {
    switch (message.type) {
      case 'popup.preference.read': return { preference: { defaultCaptureMode: options.preference ?? 'quick' }, protocolVersion: 1, type: 'capture.preference' };
      case 'popup.submit-draft': return options.failSave === true
        ? { code: 'queue-unavailable', protocolVersion: 1, type: 'protocol.error' }
        : { captureId: `capture-${captures().length}`, mode: message.mode, protocolVersion: 1, status: 'queued', type: 'capture.queued' };
      case 'capture.status': return { captureId: message.captureId, mode: 'tracked', operation: { retryable: true, status: 'failed' }, protocolVersion: 1, queueStatus: 'accepted', type: 'capture.status' };
      case 'github.repository.preview': return { preview: {
        availableActions: ['metadata', 'track'], stargazerCount: 1,
        target: { canonicalUrl: repository, githubRepositoryNumericId: 42, repositoryFullName: 'owner/repository' },
      }, protocolVersion: 1, status: 'available', type: 'github.repository.previewed' };
      default: return undefined;
    }
  };
  vi.resetModules();
  vi.stubGlobal('document', popup.window.document);
  vi.stubGlobal('window', popup.window);
  vi.stubGlobal('chrome', {
    i18n: { getMessage: (key: string) => catalog[key]?.message ?? '', getUILanguage: () => 'en' },
    runtime: { sendMessage: async (message: SentMessage) => { messages.push(message); return answer(message); } },
    tabs: { query: async () => [{ id: 7, title: 'Page', url: options.url }] },
  });
  await import('../src/popup/popup');
  const find = <T extends HTMLElement>(selector: string) => popup.window.document.querySelector(selector) as T;
  await vi.waitFor(() => expect(find('main').dataset.state).toBe('ready'));
  return { button: (action: string) => find<HTMLButtonElement>(`[data-action="${action}"]`), captures, find, messages, state: () => find('main').dataset.state };
}

describe('one popup makes one capture', () => {
  it('has one button that saves, and sends nothing before it', async () => {
    const popup = await openPopup({ url: article });
    expect(popup.button('stage')).toBeNull();
    expect(popup.button('save').disabled).toBe(false);
    expect(popup.captures()).toEqual([]);
  });

  it.each(['quick', 'tracked'] as const)('sends one capture for repeated clicks of a %s save', async (preference) => {
    const popup = await openPopup({ preference, url: article });
    popup.button('save').click();
    popup.button('save').click();
    await vi.waitFor(() => expect(popup.state()).toBe('queued'));
    expect(popup.button('save').disabled).toBe(true);
    popup.button('save').click();
    popup.find<HTMLFormElement>('form').requestSubmit();
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(popup.captures()).toMatchObject([{ draft: { url: article }, mode: preference }]);
    expect([...popup.find('form').querySelectorAll('input[type="radio"]')].every((input) => (input as HTMLInputElement).disabled)).toBe(true);
  });

  it('makes one new capture for a retry after a failed operation', async () => {
    const popup = await openPopup({ preference: 'tracked', url: article });
    popup.button('save').click();
    await vi.waitFor(() => expect(popup.button('retry').hidden).toBe(false));
    popup.button('retry').click();
    popup.button('retry').click();
    await vi.waitFor(() => expect(popup.captures()).toHaveLength(2));
    await vi.waitFor(() => expect(popup.messages.at(-1)).toMatchObject({ captureId: 'capture-2', type: 'capture.status' }));
    expect(popup.captures()).toHaveLength(2);
  });

  it('says that a save failed and claims no queued capture', async () => {
    const popup = await openPopup({ failSave: true, url: article });
    popup.button('save').click();
    await vi.waitFor(() => expect(popup.state()).toBe('error'));
    expect(popup.find('[data-role="status"]').textContent).toMatch(/unavailable/i);
  });

  it('offers the actions of a GitHub repository at once, and never a capture of it', async () => {
    const popup = await openPopup({ url: repository });
    await vi.waitFor(() => expect(popup.button('github-metadata').disabled).toBe(false));
    expect(popup.button('github-track').disabled).toBe(false);
    expect(popup.button('save').disabled).toBe(true);
    popup.find<HTMLFormElement>('form').requestSubmit();
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(popup.captures()).toEqual([]);
    expect(popup.messages.map(({ type }) => type)).not.toContain('github.repository.action');
  });
});
