import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CaptureDraft } from '../src/capture/draft';
import { isCaptureDraft } from '../src/protocol/validation';
import { newPost, newReply, xUrl } from './support/x-page';
import { injectInto, instagramUrl, pageAt, paragraph, selectText, threadsPost, threadsUrl } from './support/social-page';

const markup = readFileSync(new URL('../src/popup/index.html', import.meta.url), 'utf8').replace(/<script.*<\/script>/, '');
const catalog = JSON.parse(readFileSync(new URL('../src/_locales/en/messages.json', import.meta.url), 'utf8')) as Record<string, { message: string } | undefined>;

interface Injection { readonly args: readonly unknown[]; readonly func: () => unknown; readonly target: { readonly allFrames?: boolean; readonly tabId: number } }
interface SentMessage { readonly draft?: CaptureDraft; readonly type: string }

afterEach(() => vi.unstubAllGlobals());

async function openPopup(input: { readonly answer?: (injection: Injection) => unknown; readonly page?: JSDOM; readonly url: string }) {
  const popup = new JSDOM(markup, { url: 'https://extension.test/popup/index.html' });
  const injections: Injection[] = [];
  const messages: SentMessage[] = [];
  vi.resetModules();
  vi.stubGlobal('document', popup.window.document);
  vi.stubGlobal('window', popup.window);
  vi.stubGlobal('chrome', {
    i18n: { getMessage: (key: string) => catalog[key]?.message ?? '', getUILanguage: () => 'en' },
    runtime: { sendMessage: async (message: SentMessage) => { messages.push(message); return reply(message); } },
    scripting: { executeScript: async (injection: Injection) => {
      injections.push(injection);
      return [{ frameId: 0, result: input.answer === undefined && input.page !== undefined ? injectInto(input.page, injection) : input.answer?.(injection) }];
    } },
    tabs: { query: async () => [{ id: 7, title: 'Post', url: input.url }] },
  });
  await import('../src/popup/popup');
  const find = <T extends HTMLElement>(selector: string) => popup.window.document.querySelector(selector) as T;
  await vi.waitFor(() => expect(find('main').dataset.state).toBe('ready'));
  return {
    include: find<HTMLInputElement>('[data-role="post-text-include"]'), injections, messages,
    note: () => find('[data-role="post-text-note"]').textContent, panel: find('[data-role="post-text"]'),
    save: async () => {
      find('[data-action="save"]').click();
      await vi.waitFor(() => expect(find('main').dataset.state).toBe('queued'));
    },
    text: find('[data-role="post-text-value"]'), xNote: find('[data-role="post-text-x"]'),
  };
}

function reply(message: SentMessage): unknown {
  if (message.type === 'popup.submit-draft') return { captureId: 'capture', mode: 'quick', protocolVersion: 1, status: 'queued', type: 'capture.queued' };
  return undefined;
}

const ownPost = () => pageAt(threadsUrl, threadsPost({ body: paragraph('Own text<br>&lt;b&gt;second&lt;/b&gt;'), code: 'OwnCode_1' }));
const reading = { partial: false, source: 'post', text: 'Own text', tooLong: false, url: threadsUrl };

describe('post text in the popup', () => {
  it('reads the top frame of the tab once, shows the text as text, and sends it after the click', async () => {
    const popup = await openPopup({ page: ownPost(), url: threadsUrl });
    expect(popup.injections.map(({ target }) => target)).toEqual([{ tabId: 7 }]);
    expect(popup.panel.hidden).toBe(false);
    expect(popup.text.textContent).toBe('Own text\n<b>second</b>');
    expect(popup.text.children).toHaveLength(0);
    expect(popup.panel.textContent).toMatch(/your Ratatoskr server/);
    expect(JSON.stringify(popup.messages)).not.toContain('Own text');

    await popup.save();
    const sent = popup.messages.filter(({ draft }) => draft !== undefined);
    expect(sent.map(({ draft }) => draft?.social?.text)).toEqual(['Own text\n<b>second</b>']);
    expect(isCaptureDraft(sent[0]?.draft)).toBe(true);
  });

  it('sends the link alone when the user leaves the text out, and fixes the choice after the first click', async () => {
    const popup = await openPopup({ page: ownPost(), url: threadsUrl });
    popup.include.click();
    await popup.save();
    expect(popup.include.disabled).toBe(true);
    expect(JSON.stringify(popup.messages)).not.toContain('Own text');
    expect(popup.messages.find(({ draft }) => draft !== undefined)?.draft?.social?.provider).toBe('threads');
  });

  it('shows a selection, and says that it is one', async () => {
    const page = pageAt(instagramUrl, '<p id="chosen">Chosen text</p>');
    selectText(page, '#chosen');
    const popup = await openPopup({ page, url: instagramUrl });
    expect(popup.text.textContent).toBe('Chosen text');
    expect(popup.note()).toMatch(/you selected/i);
  });

  it('reads an X post by its own rules, sends the text, and says that X can be asked without it', async () => {
    const page = pageAt(xUrl, newPost({ body: 'Own text' }) + newReply({ body: 'Reply', id: '1000000000000000002' }));
    const popup = await openPopup({ page, url: xUrl });
    expect(popup.text.textContent).toBe('Own text');
    expect(popup.xNote.hidden).toBe(false);
    expect(popup.xNote.textContent).toMatch(/without this text.*server.*X/i);
    await popup.save();
    expect(popup.messages.find(({ draft }) => draft !== undefined)?.draft?.social).toMatchObject({ provider: 'x', text: 'Own text' });
    expect((await openPopup({ page: ownPost(), url: threadsUrl })).xNote.hidden).toBe(true);
  });

  it.each([
    { name: 'cut', note: /only a part.*only the link is sent.*open the whole text/i, post: { body: 'Long <button>Show more</button>' } },
    { name: 'translated', note: /translation.*only the link is sent.*Show original/i, post: { body: 'Translated', lang: null } },
  ])('sends the link of an X post alone when its text is $name, and says why', async ({ note, post }) => {
    const popup = await openPopup({ page: pageAt(xUrl, newPost(post)), url: xUrl });
    expect(popup.note()).toMatch(note);
    expect(popup.xNote.hidden).toBe(false);
    await popup.save();
    expect(popup.messages.find(({ draft }) => draft !== undefined)?.draft?.social).not.toHaveProperty('text');
  });

  it('names the way out when it found no text', async () => {
    const popup = await openPopup({ page: pageAt(threadsUrl, ''), url: threadsUrl });
    expect(popup.note()).toMatch(/select the text of the post.*open this window again/i);
    expect(popup.include.disabled).toBe(true);
    await popup.save();
    expect(popup.messages.find(({ draft }) => draft !== undefined)?.draft?.social).not.toHaveProperty('text');
  });

  it('says that the page shows only a part, and that a text is too long', async () => {
    expect((await openPopup({ answer: () => ({ ...reading, partial: true }), url: threadsUrl })).note()).toMatch(/only a part/i);
    const long = await openPopup({ answer: () => ({ ...reading, text: '', tooLong: true }), url: threadsUrl });
    expect(long.note()).toMatch(/too long/i);
    const bytes = await openPopup({ answer: () => ({ ...reading, text: 'я'.repeat(40_000) }), url: threadsUrl });
    expect(bytes.note()).toMatch(/too long/i);
    await bytes.save();
    expect(bytes.messages.find(({ draft }) => draft !== undefined)?.draft?.social).not.toHaveProperty('text');
  });

  it.each([
    ['another address', () => ({ ...reading, url: instagramUrl })],
    ['another shape', () => ({ ...reading, extra: 1 })],
    ['another type', () => ({ ...reading, text: { toString: 'x' } })],
    ['no result', () => undefined],
    ['a failure', () => { throw new Error('Cannot access contents of the page'); }],
  ])('uses no text after an answer with %s', async (_name, answer) => {
    const popup = await openPopup({ answer, url: threadsUrl });
    expect(popup.text.textContent).toBe('');
    expect(popup.note()).not.toBe('');
    await popup.save();
    expect(popup.messages.find(({ draft }) => draft !== undefined)?.draft?.social).not.toHaveProperty('text');
  });

  it.each([
    'https://example.test/article', 'https://x.com/example_author', 'https://www.instagram.com/example.author/',
    'https://www.threads.com/@example.author', 'https://github.com/owner/repository',
  ])('injects nothing on %s', async (url) => {
    const popup = await openPopup({ url });
    expect(popup.injections).toEqual([]);
    expect(popup.panel.hidden).toBe(true);
  });
});
