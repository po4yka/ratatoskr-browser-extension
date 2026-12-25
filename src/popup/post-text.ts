import { withPostText, type CaptureDraft } from '../capture/draft';
import { cleanPostText, maxPostTextBytes, postTextFits } from '../capture/post-text';
import { readPostFromPage, type PostReading } from '../content/post-text';
import { readXPostFromPage } from '../content/x-post-text';
import { message, type MessageKey } from '../i18n/messages';
import { hasOnlyKeys, isRecord } from '../protocol/validation';

const readTimeoutMs = 5_000;

// The page shows a text that is not the whole text of the author.
const refusedNotes: Partial<Record<PostReading['source'], MessageKey>> = { cut: 'popupPostTextCut', translation: 'popupPostTextTranslation' };

interface PostText {
  readonly note?: MessageKey;
  readonly text: string;
}

export interface PostTextPanel {
  /** Reads the page of a post once and shows the text. Does nothing for a draft of any other page. */
  load(draft: CaptureDraft, tabId: number | undefined): Promise<void>;
  /** The draft with the shown text, unless the user left it out. The choice is fixed from here on. */
  settle(draft: CaptureDraft): CaptureDraft;
}

export function connectPostTextPanel(): PostTextPanel {
  const elements = panelElements();
  let shown: PostText = { text: '' };
  return {
    load: async (draft, tabId) => {
      if (elements === undefined || tabId === undefined || draft.social === undefined) return;
      shown = await readPostText(draft, tabId);
      elements.panel.hidden = false;
      elements.selectionRow.hidden = true;
      elements.xNote.hidden = draft.social.provider !== 'x';
      elements.consent.hidden = shown.text === '';
      elements.include.disabled = shown.text === '';
      elements.include.checked = shown.text !== '';
      elements.value.textContent = shown.text;
      elements.note.textContent = shown.note === undefined ? '' : message(shown.note);
    },
    settle: (draft) => {
      if (elements === undefined) return draft;
      elements.include.disabled = true;
      return elements.include.checked ? withPostText(draft, shown.text) : draft;
    },
  };
}

async function readPostText(draft: CaptureDraft, tabId: number): Promise<PostText> {
  const reading = await readPage(draft, tabId);
  if (reading === undefined) return { note: 'popupPostTextMissing', text: '' };
  if (reading.url !== draft.url) return { note: 'popupPostTextMoved', text: '' };
  const refused = refusedNotes[reading.source];
  if (refused !== undefined) return { note: refused, text: '' };
  const text = cleanPostText(reading.text);
  if (reading.tooLong || !postTextFits(text)) return { note: 'popupPostTextTooLong', text: '' };
  return text === '' ? { note: 'popupPostTextMissing', text } : withNote(reading, text);
}

function withNote(reading: PostReading, text: string): PostText {
  if (reading.source === 'selection') return { note: 'popupPostTextSelected', text };
  return reading.partial ? { note: 'popupPostTextPartial', text } : { text };
}

async function readPage(draft: CaptureDraft, tabId: number): Promise<PostReading | undefined> {
  const code = /\/([^/]+)\/?$/.exec(new URL(draft.url).pathname)?.[1] ?? '';
  try {
    // Without `allFrames` the browser runs the function in the top frame only.
    const func = readerFor(draft);
    const injection = chrome.scripting.executeScript({ args: [{ code, maxLength: maxPostTextBytes }], func, target: { tabId } });
    const results = await Promise.race([injection, timeout()]);
    const result: unknown = results?.[0]?.result;
    return isPostReading(result) ? result : undefined;
  } catch {
    return undefined;
  }
}

function readerFor(draft: CaptureDraft): typeof readPostFromPage {
  return draft.social?.provider === 'x' ? readXPostFromPage : readPostFromPage;
}

// A page that never finishes loading must not keep the link from being saved.
function timeout(): Promise<undefined> {
  return new Promise((resolve) => { setTimeout(() => resolve(undefined), readTimeoutMs); });
}

function isPostReading(value: unknown): value is PostReading {
  return isRecord(value) && hasOnlyKeys(value, ['partial', 'source', 'text', 'tooLong', 'url'])
    && [value.partial, value.tooLong].every((flag) => typeof flag === 'boolean')
    && ['cut', 'none', 'post', 'selection', 'translation'].some((source) => source === value.source)
    && [value.text, value.url].every((text) => typeof text === 'string');
}

interface PanelElements {
  readonly consent: HTMLElement;
  readonly include: HTMLInputElement;
  readonly note: HTMLElement;
  readonly panel: HTMLElement;
  readonly selectionRow: HTMLElement;
  readonly value: HTMLElement;
  readonly xNote: HTMLElement;
}

function panelElements(): PanelElements | undefined {
  const elements = {
    consent: document.querySelector<HTMLElement>('[data-role="post-text-consent"]'),
    include: document.querySelector<HTMLInputElement>('[data-role="post-text-include"]'),
    note: document.querySelector<HTMLElement>('[data-role="post-text-note"]'),
    panel: document.querySelector<HTMLElement>('[data-role="post-text"]'),
    selectionRow: document.querySelector<HTMLElement>('[data-role="draft-selection-row"]'),
    value: document.querySelector<HTMLElement>('[data-role="post-text-value"]'),
    xNote: document.querySelector<HTMLElement>('[data-role="post-text-x"]'),
  };
  return Object.values(elements).some((value) => value === null) ? undefined : elements as PanelElements;
}
