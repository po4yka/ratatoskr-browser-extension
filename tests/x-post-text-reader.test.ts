import type { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { readXPostFromPage } from '../src/content/x-post-text';
import { injectInto, pageAt, selectText } from './support/social-page';
import { newPost, newQuote, newReply, oldPost, oldQuote, xId, xUrl } from './support/x-page';

function read(page: JSDOM): unknown {
  return injectInto(page, { args: [{ code: xId, maxLength: 65_536 }], func: readXPostFromPage });
}

const nothing = { partial: false, source: 'none', text: '', tooLong: false };
const other = { handle: 'another_reader', id: '1000000000000000002' };
const clients = [
  { name: 'old', post: oldPost, quote: oldQuote, reply: oldPost },
  { name: 'new', post: newPost, quote: newQuote, reply: newReply },
];

describe.each(clients)('text of an X post in the $name web client', ({ post, quote, reply }) => {
  const at = (body: string, url = xUrl) => read(pageAt(url, `<main>${body}</main>`));

  it('takes the post of the address among the thread above it and the replies', () => {
    const page = reply({ body: 'Parent', id: '1000000000000000000' }) + post({ body: 'Own text' }) + reply({ ...other, body: 'Reply' });
    expect(at(page)).toEqual({ partial: false, source: 'post', text: 'Own text', tooLong: false, url: xUrl });
  });

  it.each(['https://x.com/i/status/', 'https://mobile.x.com/example_author/status/', 'https://www.twitter.com/example_author/status/'])('goes by the id at %s', (start) => {
    expect(at(post({ body: 'Own text' }) + reply({ ...other, body: 'Reply' }), start + xId)).toMatchObject({ text: 'Own text' });
  });

  it('leaves out a quoted post, also when the own post has no text', () => {
    const quoted = quote({ ...other, body: 'Quoted text' });
    expect(at(post({ body: 'Own text', rest: quoted }))).toMatchObject({ source: 'post', text: 'Own text' });
    expect(at(post({ rest: quoted }))).toMatchObject(nothing);
  });

  it('takes no text from a reply that quotes the post or links to it', () => {
    expect(at(reply({ ...other, body: 'Opinion', rest: quote({ body: 'Own text' }) }))).toMatchObject(nothing);
    expect(at(reply({ ...other, body: `See <a href="${xUrl}">this</a>` }))).toMatchObject(nothing);
  });

  it('takes no text from a post that names two ids or none', () => {
    expect(at(post({ body: 'Own text', rest: '<a href="/another_reader/status/1000000000000000002"><time>1h</time></a>' }))).toMatchObject(nothing);
    expect(at(post({ body: 'Own text' }).replaceAll(/href="[^"]*"/g, ''))).toMatchObject(nothing);
  });

  it('finds nothing when the address changed and the page still shows the post before', () => {
    const page = pageAt('https://x.com/another_reader/status/1000000000000000002', post({ ...other, body: 'Text before' }));
    page.window.history.pushState(null, '', new URL(xUrl).pathname);
    expect(read(page)).toMatchObject({ ...nothing, url: xUrl });
  });

  it('keeps line breaks, spaces, mentions and tags', () => {
    const body = 'First  line\nwith <div style="display:inline-flex"><a href="/friend_example">@friend_example</a></div><br>\nLast <a href="/hashtag/tag">#tag</a>';
    expect(at(post({ body }))).toMatchObject({ text: 'First  line\nwith @friend_example\n\nLast #tag' });
  });

  it('writes an emoji image as its character', () => {
    expect(at(post({ body: 'Nut <img alt="🐿️" src="https://media.example/emoji/v2/svg/1f43f.svg"> <img src="https://media.example/a.svg">time' })))
      .toMatchObject({ text: 'Nut 🐿️ time' });
  });

  it('writes a shortened link in full, and as its address when the page does not hold all of it', () => {
    const hidden = '<a href="https://t.co/Synthetic1"><span aria-hidden="true">https://</span>example.com/long<span aria-hidden="true">/rest/of/it</span><span aria-hidden="true">…</span></a>';
    expect(at(post({ body: `See ${hidden} now` }))).toMatchObject({ text: 'See https://example.com/long/rest/of/it now' });
    expect(at(post({ body: 'See <a href="https://t.co/Synthetic1">example.com/long…</a>' }))).toMatchObject({ text: 'See https://t.co/Synthetic1' });
    expect(at(post({ body: 'See <a href="https://t.co/Synthetic1">example.com/a</a>' }))).toMatchObject({ text: 'See example.com/a' });
  });

  it('sends no part of a text that the page cuts', () => {
    const cut = { ...nothing, source: 'cut' };
    expect(at(post({ body: 'A long text <button>Show more</button>' }))).toMatchObject(cut);
    expect(at(post({ body: 'A long text', rest: '<button data-testid="tweet-text-show-more-link">Show more</button>' }))).toMatchObject(cut);
    expect(at(post({ body: 'A long text', rest: `<a data-testid="tweet-text-show-more-link" href="${xUrl}">Show more</a>` }))).toMatchObject(cut);
    expect(at(post({ body: `A long text <a href="${xUrl}">Show more</a>` }))).toMatchObject(cut);
  });

  it('does not take the "Show more" of a quoted post or a control beside the text for a cut', () => {
    const rest = `<button>Translate post</button>${quote({ ...other, body: 'Quoted <button data-testid="tweet-text-show-more-link">Show more</button>' })}`;
    expect(at(post({ body: 'Own text', rest }))).toMatchObject({ source: 'post', text: 'Own text' });
  });

  it('takes no translation that stands in place of the text', () => {
    expect(at(post({ body: 'Translated text', lang: null }))).toMatchObject({ ...nothing, source: 'translation' });
  });

  it('reads markup in the text as text, and no script, meta tag or article page', () => {
    expect(at(post({ body: '&lt;img src=x onerror=alert(1)&gt;<script>secret()</script>' }))).toMatchObject({ text: '<img src=x onerror=alert(1)>' });
    expect(at('<meta property="og:description" content="From meta">')).toMatchObject(nothing);
    const longRead = `<div data-testid="twitterArticleRichTextView">${post({ body: 'A paragraph' }).match(/<div (?:data-testid="tweetText"|class="whitespace)[^]*?<\/div>/)?.[0] ?? ''}</div>`;
    expect(at(post({ rest: longRead }))).toMatchObject(nothing);
  });

  it('prefers the selection of the user, and never a field', () => {
    const page = pageAt(xUrl, `${post({ body: 'Own text' })}<p id="chosen">Chosen text</p>`);
    selectText(page, '#chosen');
    expect(read(page)).toMatchObject({ source: 'selection', text: 'Chosen text' });
    const field = pageAt(xUrl, '<div contenteditable="true"><p id="draft">Unsent reply</p></div>');
    selectText(field, '#draft');
    expect(read(field)).toMatchObject(nothing);
  });

  it('returns no text when it is too long', () => {
    expect(at(post({ body: 'x'.repeat(65_537) }))).toMatchObject({ source: 'post', text: '', tooLong: true });
  });
});

describe('a translation under the text', () => {
  it('is left out in both web clients', () => {
    const below = (attributes: string) => `<div><button>Show original</button><div ${attributes}>Translated text</div></div>`;
    expect(read(pageAt(xUrl, oldPost({ body: 'Own text', lang: 'ja', rest: below('data-testid="tweetText" lang="en"') })))).toMatchObject({ text: 'Own text' });
    expect(read(pageAt(xUrl, newPost({ body: 'Own text', lang: 'ja', rest: below('class="whitespace-pre-wrap" dir="auto"') })))).toMatchObject({ text: 'Own text' });
  });

  it('gives no text when two texts of the new client name a language', () => {
    const second = '<div class="whitespace-pre-wrap" dir="auto" lang="en">Which one?</div>';
    expect(read(pageAt(xUrl, newPost({ body: 'Own text', rest: second })))).toMatchObject(nothing);
  });
});
