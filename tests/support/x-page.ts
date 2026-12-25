export const xUrl = 'https://x.com/example_author/status/1000000000000000001';
export const xId = '1000000000000000001';

interface XPost {
  /** Markup inside the element of the text. Without it the post has no text. */
  readonly body?: string;
  readonly handle?: string;
  readonly id?: string;
  /** Null leaves the attribute out, as X does for a text that it translated. */
  readonly lang?: string | null;
  /** Markup after the text: a quoted post, a card, a control. */
  readonly rest?: string;
}

// Synthetic markup of both web clients that X serves since November 2026. The structure comes from the sources that
// docs/specs/post-text-capture.md names. No text, handle, id or source of a real page.
const language = ({ lang = 'en' }: XPost): string => lang === null ? '' : ` lang="${lang}"`;
const path = ({ handle = 'example_author', id = xId }: XPost): string => `/${handle}/status/${id}`;

export function oldPost(post: XPost): string {
  const text = post.body === undefined ? '' : `<div data-testid="tweetText" dir="auto"${language(post)}>${post.body}</div>`;
  return `<div data-testid="cellInnerDiv"><article data-testid="tweet" role="article">
    <div data-testid="User-Name"><a href="/${post.handle ?? 'example_author'}" role="link"><span>Example</span></a></div>
    <div>${text}${post.rest ?? ''}</div>
    <a href="${path(post)}" role="link"><time datetime="2026-01-01T00:00:00Z">1:00 PM</time></a>
    <a href="${path(post)}/analytics" role="link"><span>12 Views</span></a>
  </article></div>`;
}

export function oldQuote(post: XPost): string {
  return `<div><div role="link" tabindex="0"><div data-testid="User-Name">Quoted <time datetime="2026-01-01T00:00:00Z">Jan 1</time></div>
    <div data-testid="tweetText" dir="auto" lang="en">${post.body ?? ''}</div><a href="${path(post)}/photo/1" role="link">photo</a></div></div>`;
}

function newArticle(post: XPost, size: string): string {
  const text = post.body === undefined ? '' : `<div class="whitespace-pre-wrap ${size} font-normal" dir="auto"${language(post)}>${post.body}</div>`;
  return `<article class="flex flex-col"><div class="x-middot-group"><a href="/${post.handle ?? 'example_author'}"><span dir="auto">Example</span></a></div>
    ${text}${post.rest ?? ''}<a href="${path(post)}">1:00 PM</a></article>`;
}

/** The post of the page: outside of the list, without a wrapper that names it. */
export function newPost(post: XPost): string {
  return `<div class="contents">${newArticle(post, 'text-lead')}</div>`;
}

export function newReply(post: XPost): string {
  return `<ul><li data-index="1"><div role="link" data-href="${path(post)}">${newArticle(post, 'text-body')}</div></li></ul>`;
}

export function newQuote(post: XPost): string {
  return `<div><a aria-hidden="true" href="${path(post)}"></a><div role="link" data-href="${path(post)}" data-slot="embedded-tweet-frame">${newArticle(post, 'text-body')}</div></div>`;
}
