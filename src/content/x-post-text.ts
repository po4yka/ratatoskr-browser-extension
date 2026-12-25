import type { PostReading, PostReadingRequest } from './post-text';

/**
 * The same as `readPostFromPage` for a post of X, under the same rules: it runs once inside the page after the
 * user opened the popup, uses nothing from outside itself, and only returns data. X serves two web clients at the
 * same time. The old one marks the text with a test id, the new one with classes only.
 *
 * A text belongs to the post only when its article names the id of the address and no other. In doubt there is no text.
 */
export function readXPostFromPage(request: PostReadingRequest): PostReading {
  const editable = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
  // The old client gives its links the role `link` as well, so only another element with this role is a box.
  const quoteBox = '[data-testid="quoteTweet"], [data-slot="embedded-tweet-frame"], [role="link"]:not(a)';
  const longRead = '[data-testid="twitterArticleRichTextView"], .x-article-body';
  const showMore = '[data-testid="tweet-text-show-more-link"]';
  const oldText = '[data-testid="tweetText"]';
  const newText = 'div[dir="auto"].whitespace-pre-wrap';

  const isVisible = (element: Element): boolean => element.closest('[hidden], [aria-hidden="true"]') === null
    && (typeof element.checkVisibility !== 'function' || element.checkVisibility());

  const addressOf = (value: string | null): URL | undefined => value !== null && URL.canParse(value, document.baseURI)
    ? new URL(value, document.baseURI) : undefined;
  const postId = (value: string | null): string | undefined => {
    const url = addressOf(value);
    return url?.host === location.host ? /^\/\w{1,15}\/status\/(\d{1,19})\/?$/.exec(url.pathname)?.[1] : undefined;
  };

  // What the article holds itself, without the posts that it quotes.
  const own = (article: Element, selector: string): Element[] => [...article.querySelectorAll(selector)].filter((element) => {
    const box = element.closest(quoteBox);
    return element.closest('article') === article && (box === null || !article.contains(box));
  });

  const namesThePost = (article: Element): boolean => {
    const wrapper = postId(article.closest('[data-href]')?.getAttribute('data-href') ?? null);
    const quoted = [...article.querySelectorAll('[data-href]')].map((box) => postId(box.getAttribute('data-href')));
    const links = own(article, 'a[href]').filter((link) => link.closest(`${oldText}, ${newText}`) === null);
    const timed = links.filter((link) => link.querySelector('time') !== null);
    const ids = (timed.length > 0 ? timed : links).map((link) => postId(link.getAttribute('href')))
      .filter((id) => id !== undefined && !quoted.includes(id));
    return ids.length > 0 && [...ids, wrapper ?? request.code].every((id) => id === request.code);
  };

  // A link shows a part of its address. The old client keeps the rest in hidden elements and the ellipsis in one of its own.
  const linkText = (link: Element, shown: string): string => {
    const target = addressOf(link.getAttribute('href'));
    if (!shown.endsWith('…') || target === undefined || target.host === location.host) return shown;
    const full = shown.slice(0, -1);
    return link.lastElementChild?.textContent === '…' && /^https?:\/\//.test(full) && URL.canParse(full) ? full : target.href;
  };

  // A block edge is marked with NUL first, because two edges in a row make one line break.
  const elementText = (element: Element): string => {
    const { display } = getComputedStyle(element);
    if (display === 'none') return '';
    const inner = [...element.childNodes].map(rawText).join('');
    if (element.tagName === 'A') return linkText(element, inner);
    return /^(?:block|flex|grid|list-item)/.test(display) ? `\0${inner}\0` : inner;
  };
  const rawText = (node: Node): string => {
    if (node instanceof Text) return node.data;
    if (!(node instanceof Element) || node.matches(`button, [role="button"], ${editable}, script, style, noscript, template, svg`)) return '';
    if (node.tagName === 'BR') return '\n';
    // An emoji is an image with the character as its alternative text.
    return node.tagName === 'IMG' ? node.getAttribute('alt') ?? '' : elementText(node);
  };
  const textOf = (element: Element): string => rawText(element).replace(/\n?\0+/g, '\n').trim();

  const isCut = (article: Element, block: Element): boolean => own(article, showMore).length > 0
    || [...block.querySelectorAll('button, [role="button"]')].some((control) => control.textContent.trim() !== '')
    || [...block.querySelectorAll('a[href]')].some((link) => postId(link.getAttribute('href')) === request.code);

  const found = (source: PostReading['source'], text = ''): PostReading => {
    const tooLong = text.length > request.maxLength;
    return { partial: false, source, text: tooLong ? '' : text, tooLong, url: location.href };
  };

  const readArticle = (article: Element): PostReading => {
    const texts = (selector: string): Element[] => own(article, selector)
      .filter((block) => block.closest(longRead) === null && isVisible(block) && textOf(block) !== '');
    const marked = texts(oldText);
    const blocks = marked.length > 0 ? marked.slice(0, 1) : texts(newText);
    // X names the language of a text of the author, and leaves it out of a translation that takes its place.
    const [block, second] = blocks.filter((element) => element.hasAttribute('lang'));
    if (block === undefined) return found(blocks.length > 0 ? 'translation' : 'none');
    if (second !== undefined) return found('none');
    return isCut(article, block) ? found('cut') : found('post', textOf(block));
  };

  const selectedText = (): string => {
    const selection = getSelection();
    const ends = [selection?.anchorNode, selection?.focusNode].map((node) => node instanceof Element ? node : node?.parentElement);
    const inField = [document.activeElement, ...ends].some((element) => (element?.closest(editable) ?? null) !== null);
    return selection === null || inField ? '' : selection.toString().trim();
  };

  const selected = selectedText();
  if (selected !== '') return found('selection', selected);
  const readings = [...document.querySelectorAll('article')]
    .filter((article) => article.parentElement?.closest('article, [data-testid="quoteTweet"], [data-slot="embedded-tweet-frame"]') === null)
    .filter((article) => isVisible(article) && namesThePost(article)).map(readArticle);
  const [first] = readings;
  const agree = readings.every((reading) => reading.source === first?.source && reading.text === first.text);
  return first === undefined || !agree ? found('none') : first;
}
