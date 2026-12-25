export interface PostReadingRequest {
  readonly code: string;
  readonly maxLength: number;
}

export interface PostReading {
  readonly partial: boolean;
  /** `cut` and `translation` name a text that the page shows and that is not returned. */
  readonly source: 'cut' | 'none' | 'post' | 'selection' | 'translation';
  readonly text: string;
  readonly tooLong: boolean;
  readonly url: string;
}

/**
 * Runs inside the page of a post, once, after the user opened the popup. The browser sends the source of
 * this function to the page, so it uses nothing from outside itself. It reads and returns data only.
 *
 * A text belongs to the post only when it is tied to the time link of that post: the link that holds a
 * `time` element and leads to exactly the code of the address. In doubt it returns no text.
 */
export function readPostFromPage(request: PostReadingRequest): PostReading {
  const button = 'button, [role="button"]';
  const editable = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
  const postBox = '[data-pressable-container="true"]';
  const textBlock = '[dir="auto"]';

  const isVisible = (element: Element): boolean => element.closest('[hidden], [aria-hidden="true"]') === null
    && (typeof element.checkVisibility !== 'function' || element.checkVisibility());

  const linkCode = (link: Element): string | undefined => {
    const address = link.getAttribute('href') ?? '';
    if (!URL.canParse(address, document.baseURI)) return undefined;
    const url = new URL(address, document.baseURI);
    const match = /^\/(?:[^/]+\/)?(?:p|reel|reels|tv|post)\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
    return url.host === location.host ? match?.[1] : undefined;
  };
  const timeLinks = (scope: ParentNode): Element[] => [...scope.querySelectorAll('a[href]')]
    .filter((link) => link.querySelector('time') !== null);

  // A block edge is marked with NUL first, because two edges in a row make one line break.
  const characters = (node: Text): string => node.parentElement !== null && getComputedStyle(node.parentElement).whiteSpace.startsWith('pre')
    ? node.data : node.data.replace(/\s+/g, ' ');
  const rawText = (node: Node): string => {
    if (node instanceof Text) return characters(node);
    if (!(node instanceof Element) || node.matches(`${button}, ${editable}, script, style, noscript, template, svg`)) return '';
    if (node.tagName === 'BR') return '\n';
    const { display } = getComputedStyle(node);
    if (display === 'none') return '';
    const inner = [...node.childNodes].map(rawText).join('');
    return /^(?:block|flex|grid|list-item)/.test(display) ? `\0${inner}\0` : inner;
  };
  const textOf = (element: Element): string => rawText(element)
    .replace(/\n?\0+/g, '\n').replace(/ +\n/g, '\n').replace(/\n (?! )/g, '\n').trim();

  // The outermost text blocks of a scope that are content: no control, no link of its own, no time, no other post.
  const blocksIn = (scope: Element): Element[] => [...scope.querySelectorAll(textBlock)].filter((block) => {
    const box = block.closest(postBox);
    return block.parentElement?.closest(textBlock) === null
      && block.closest(`a, time, ${button}, ${editable}`) === null
      && (box === null || box === scope || box.contains(scope))
      && isVisible(block) && textOf(block) !== '';
  });

  const blocksInBox = (link: Element, box: Element): Element[] => {
    // A box in another box is an embedded post, and the first time link of a box names its own post.
    if (box.parentElement?.closest(postBox) !== null || timeLinks(box)[0] !== link) return [];
    const after = blocksIn(box).filter((block) => (link.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    return after.filter((block) => block.parentElement === after[0]?.parentElement);
  };

  const captionHeading = (scope: Element): Element[] => {
    const headings = blocksIn(scope).filter((block) => block.tagName === 'H1');
    const otherPost = timeLinks(scope).map(linkCode).some((code) => code !== undefined && code !== request.code);
    return headings.length === 1 && !otherPost ? headings : [];
  };

  // The smallest part of the page that holds the time link and a text. Another time in it belongs to a comment or a post.
  const captionInRow = (link: Element, scope: Element): Element[] => {
    for (let row = link.parentElement; row !== null && scope.contains(row); row = row.parentElement) {
      if ([...row.querySelectorAll('time')].some((time) => !link.contains(time))) return [];
      const blocks = blocksIn(row);
      if (blocks.length > 0) return blocks.length === 1 ? blocks : [];
    }
    return [];
  };

  const blocksOf = (link: Element): Element[] => {
    const box = link.closest(postBox);
    if (box !== null) return blocksInBox(link, box);
    const scope = link.closest('article, [role="dialog"], main');
    if (scope === null) return [];
    const heading = captionHeading(scope);
    return heading.length > 0 ? heading : captionInRow(link, scope);
  };

  const isCollapsed = (block: Element): boolean => [...block.querySelectorAll(button)].some((control) => control.textContent.trim() !== '')
    || (/(?:…|\.\.\.)$/.test(textOf(block)) && block.nextElementSibling?.matches(button) === true);

  const selectedText = (): string => {
    const selection = getSelection();
    const ends = [selection?.anchorNode, selection?.focusNode].map((node) => node instanceof Element ? node : node?.parentElement);
    const inField = [document.activeElement, ...ends].some((element) => (element?.closest(editable) ?? null) !== null);
    return selection === null || inField ? '' : selection.toString().trim();
  };

  const result = (source: PostReading['source'], found: { readonly partial: boolean; readonly text: string }): PostReading => {
    const tooLong = found.text.length > request.maxLength;
    return { partial: found.partial, source, text: tooLong ? '' : found.text, tooLong, url: location.href };
  };

  const selected = selectedText();
  if (selected !== '') return result('selection', { partial: false, text: selected });
  const own = timeLinks(document).filter((link) => linkCode(link) === request.code && isVisible(link));
  const inDialog = own.filter((link) => link.closest('[role="dialog"]') !== null);
  const found = (inDialog.length > 0 ? inDialog : own).map(blocksOf).filter((blocks) => blocks.length > 0)
    .map((blocks) => ({ partial: blocks.some(isCollapsed), text: blocks.map(textOf).join('\n') }));
  const [first] = found;
  return first === undefined || found.some((other) => other.text !== first.text)
    ? result('none', { partial: false, text: '' })
    : result('post', first);
}
