import { JSDOM } from 'jsdom';

export const threadsUrl = 'https://www.threads.com/@example.author/post/OwnCode_1';
export const instagramUrl = 'https://www.instagram.com/p/OwnCode_1/';

// Synthetic markup with the structure that both sites are known for. No text, handle or source of a real page.
export function threadsPost(post: { readonly body: string; readonly code: string }): string {
  return `<div data-pressable-container="true">
    <div><a href="/@example.author"><span dir="auto">example.author</span></a><a href="/@example.author/post/${post.code}"><time datetime="2026-01-01T00:00:00Z"><span dir="auto">1d</span></time></a></div>
    <div>${post.body}</div>
    <div><div role="button"><svg></svg><span dir="auto">12</span></div></div>
  </div>`;
}

export function paragraph(text: string): string {
  return `<span dir="auto"><span>${text}</span></span>`;
}

export function instagramComment(text: string): string {
  return `<li><h3><a href="/another.reader/">another.reader</a></h3><span dir="auto">${text}</span><a href="/p/OwnCode_1/c/180000/"><time datetime="2026-01-02T00:00:00Z">1h</time></a></li>`;
}

export function instagramArticle(content: { readonly caption: string; readonly code?: string; readonly comments?: string }): string {
  return `<article><header><a href="/example.author/"><span dir="auto">example.author</span></a></header>
    <ul>${content.caption}${content.comments ?? ''}</ul>
    <a href="/example.author/p/${content.code ?? 'OwnCode_1'}/"><time datetime="2026-01-01T00:00:00Z">January 1</time></a></article>`;
}

export function pageAt(url: string, body: string): JSDOM {
  return new JSDOM(`<!doctype html><body>${body}</body>`, { runScripts: 'outside-only', url });
}

// The browser sends the source of the function to the page, so a reference to anything outside it fails here as well.
export function injectInto(page: JSDOM, injection: { readonly args: readonly unknown[]; readonly func: (...args: never[]) => unknown }): unknown {
  const json: unknown = page.window.eval(`JSON.stringify((${injection.func.toString()})(...${JSON.stringify(injection.args)}))`);
  return JSON.parse(json as string);
}

export function selectText(page: JSDOM, selector: string): void {
  const element = page.window.document.querySelector(selector);
  if (element === null) throw new Error(`no element ${selector}`);
  page.window.getSelection()?.selectAllChildren(element);
}
