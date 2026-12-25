import type { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { readPostFromPage } from '../src/content/post-text';
import { injectInto, instagramArticle, instagramComment, instagramUrl, pageAt, paragraph, selectText, threadsPost, threadsUrl } from './support/social-page';

function read(page: JSDOM): unknown {
  return injectInto(page, { args: [{ code: 'OwnCode_1', maxLength: 65_536 }], func: readPostFromPage });
}

const nothing = { partial: false, source: 'none', text: '', tooLong: false };

describe('text of a Threads post', () => {
  it('takes the post of the address among a parent post, a reply and a suggestion', () => {
    const page = pageAt(threadsUrl, [['Parent', 'ParentCode'], ['Own text', 'OwnCode_1'], ['Reply', 'ReplyCode'], ['Suggested', 'OtherCode']]
      .map(([text, code]) => threadsPost({ body: paragraph(text ?? ''), code: code ?? '' })).join(''));
    expect(read(page)).toEqual({ partial: false, source: 'post', text: 'Own text', tooLong: false, url: threadsUrl });
  });

  it('keeps line breaks and the text of mentions, and leaves controls out', () => {
    const body = `${paragraph('First line<br>with <a href="/@friend.example">@friend.example</a><br><br>Last line')}<div role="button"><span dir="auto">Translate</span></div>`;
    expect(read(pageAt(threadsUrl, threadsPost({ body, code: 'OwnCode_1' })))).toMatchObject({ partial: false, text: 'First line\nwith @friend.example\n\nLast line' });
  });

  it('ignores a reply that links to the address and one that embeds the post', () => {
    const link = threadsPost({ body: paragraph(`Look at <a href="${threadsUrl}">this</a>`), code: 'ReplyCode' });
    const embed = threadsPost({ body: `${paragraph('My opinion')}${threadsPost({ body: paragraph('Own text'), code: 'OwnCode_1' })}`, code: 'ReplyTwo' });
    expect(read(pageAt(threadsUrl, link + embed))).toMatchObject(nothing);
    const looseEmbed = embed.replace(/(<div>)(.*?)<div data-pressable-container="true">/s, '$1$2<div>');
    expect(read(pageAt(threadsUrl, looseEmbed))).toMatchObject(nothing);
  });

  it('leaves out a post that the own post quotes', () => {
    const quoted = threadsPost({ body: paragraph('Quoted text'), code: 'QuotedCode' });
    expect(read(pageAt(threadsUrl, threadsPost({ body: paragraph('Own text') + quoted, code: 'OwnCode_1' })))).toMatchObject({ text: 'Own text' });
    expect(read(pageAt(threadsUrl, threadsPost({ body: quoted, code: 'OwnCode_1' })))).toMatchObject(nothing);
  });

  it('finds nothing when the address changed and the page still shows the post before', () => {
    const page = pageAt('https://www.threads.com/@example.author/post/Before', threadsPost({ body: paragraph('Text before'), code: 'Before' }));
    page.window.history.pushState(null, '', '/@example.author/post/OwnCode_1');
    expect(read(page)).toMatchObject({ ...nothing, url: threadsUrl });
  });

  it('finds nothing for a post without a text and for a code in another letter case', () => {
    expect(read(pageAt(threadsUrl, threadsPost({ body: '<img alt="A photo">', code: 'OwnCode_1' })))).toMatchObject(nothing);
    expect(read(pageAt(threadsUrl, threadsPost({ body: paragraph('Other'), code: 'owncode_1' })))).toMatchObject(nothing);
  });
});

describe('text of an Instagram post', () => {
  const heading = (text: string) => `<li><h2><a href="/example.author/">example.author</a></h2><h1 dir="auto">${text}</h1><time datetime="2026-01-01T00:00:00Z">1d</time></li>`;

  it('takes the caption and no comment', () => {
    const page = pageAt(instagramUrl, `<main>${instagramArticle({ caption: heading('Own caption<br>#tag'), comments: instagramComment('A comment') })}</main>`);
    expect(read(page)).toEqual({ partial: false, source: 'post', text: 'Own caption\n#tag', tooLong: false, url: instagramUrl });
  });

  it('takes no comment when the post has no caption', () => {
    expect(read(pageAt(instagramUrl, `<main>${instagramArticle({ caption: '', comments: instagramComment(`See ${instagramUrl}`) })}</main>`))).toMatchObject(nothing);
  });

  it('takes a caption that shares its row with the link of the post', () => {
    const row = (text: string, path: string) => `<div><a href="/example.author/"><span dir="auto">example.author</span></a><a href="${path}"><time datetime="2026-01-01T00:00:00Z">1d</time></a><span dir="auto">${text}</span></div>`;
    const page = pageAt(instagramUrl, `<main>${row('Own caption', '/p/OwnCode_1/')}${row('A comment', '/p/OwnCode_1/c/18/')}</main>`);
    expect(read(page)).toMatchObject({ text: 'Own caption' });
  });

  it('reads the open dialog and not the post behind it', () => {
    const behind = instagramArticle({ caption: heading('Behind'), code: 'Behind' });
    const page = pageAt(instagramUrl, `<main>${behind}</main><div role="dialog">${instagramArticle({ caption: heading('In the dialog') })}</div>`);
    expect(read(page)).toMatchObject({ text: 'In the dialog' });
  });

  it('says that the page shows only a part of the caption', () => {
    const inside = heading('A long caption… <div role="button"><span>more</span></div>');
    expect(read(pageAt(instagramUrl, instagramArticle({ caption: inside })))).toMatchObject({ partial: true, text: 'A long caption…' });
    const beside = heading('A long caption…').replace('</h1>', '</h1><button>more</button>');
    expect(read(pageAt(instagramUrl, instagramArticle({ caption: beside })))).toMatchObject({ partial: true, text: 'A long caption…' });
  });

  it('reads markup in the text as text and no script or style', () => {
    const caption = heading('&lt;img src=x onerror=alert(1)&gt;<script>secret()</script><style>.a{}</style>');
    expect(read(pageAt(instagramUrl, instagramArticle({ caption })))).toMatchObject({ text: '<img src=x onerror=alert(1)>' });
  });

  it('does not read meta tags or JSON of the page', () => {
    const page = pageAt(instagramUrl, '<script type="application/json">{"caption":"From JSON"}</script><meta property="og:description" content="From meta">');
    expect(read(page)).toMatchObject(nothing);
  });
});

describe('selection and limits', () => {
  it('prefers the text that the user selected', () => {
    const page = pageAt(threadsUrl, `${threadsPost({ body: paragraph('Own text'), code: 'OwnCode_1' })}<p id="chosen">Chosen text</p>`);
    selectText(page, '#chosen');
    expect(read(page)).toMatchObject({ source: 'selection', text: 'Chosen text' });
  });

  it('never takes text from a field that the user edits', () => {
    const page = pageAt(threadsUrl, '<div contenteditable="true"><p id="draft">Unsent reply</p></div>');
    selectText(page, '#draft');
    expect(read(page)).toMatchObject(nothing);
    const field = pageAt(threadsUrl, '<p id="chosen">Chosen text</p><textarea>Unsent reply</textarea>');
    selectText(field, '#chosen');
    field.window.document.querySelector('textarea')?.focus();
    expect(read(field)).toMatchObject(nothing);
  });

  it('returns no text when it is too long', () => {
    const page = pageAt(threadsUrl, threadsPost({ body: paragraph('x'.repeat(65_537)), code: 'OwnCode_1' }));
    expect(read(page)).toMatchObject({ source: 'post', text: '', tooLong: true });
  });
});
