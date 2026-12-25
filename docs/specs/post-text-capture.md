# Post text capture

How the text of an X, Instagram or Threads post gets from the open page to Platform. A link alone leaves the server without a text of an Instagram or Threads post to analyse. For X the server can ask the paid API of X, if it is set up for that. Recognition and provenance are in [social-capture-routing.md](social-capture-routing.md).

## When a page is read

- The user opens the popup on a tab whose URL is recognised as `x`, `instagram` or `threads`. The popup then reads the page once, in the top frame, with `scripting.executeScript` under the grant of `activeTab`.
- Nothing is read on any other page, before the popup opens, from the background worker or on a timer. No content script is registered.
- The injected function is `src/content/x-post-text.ts` for X and `src/content/post-text.ts` for the other two. It changes nothing in the page and returns data only.

## Which text it is

The first rule holds on all three sites. The others are about Instagram and Threads.

1. Text that the user selected on the page is the text. While the user edits a field, or when the selection is in one, the selection is ignored.
2. Otherwise it is the text of the post whose code is in the address. The function starts from the time links of that post: a link that holds a `time` element and leads to exactly that code, on the same host. A link in a comment has no `time`, and the time link of a comment leads to another path.
3. **In a box with `data-pressable-container`** (Threads): the box must not be inside another box, and its first time link must be the link of the post. The text is the first group of text blocks after that link. A quoted post is left out.
4. **Elsewhere** (Instagram): the text is the only `h1` text block of the surrounding article, dialog or `main`, when that part shows no other post. Without such a heading it is the only text block in the smallest row around the time link, when that row holds no other time.
5. When an open dialog holds the time link, only the dialog counts.

A text block is an outermost visible element with `dir="auto"` that is not in a link, a button, a field or a time. In doubt there is no text: no time link, no matching block, or two different candidates. `meta` tags, scripts and JSON of the page are never read, because the sites change the page without a reload.

Line breaks and the words of links stay. The text of buttons, scripts and styles is left out.

## Which text it is on X

X serves two web clients at the same time since November 2026. The old one marks its parts with `data-testid`. The new one has almost none of these marks, and no `time` element. The same rules cover both:

1. A post is an `article` that is not inside another article or a quoted post. It is the post of the address when the status links that it holds itself, outside its text, all lead to that id. Links that hold a `time` count first; without one, every plain status link counts, except the links of a quoted post. The handle in the address does not count, so `/i/status/<id>` works. A wrapper with `data-href` must name the same id. Links to photos and statistics of a post do not count.
2. A quoted post is a part marked as `quoteTweet` or `embedded-tweet-frame`, a nested article, or an element other than a link with the role `link`. Nothing in it is read.
3. The text is the first element with `data-testid="tweetText"`, or else the only `div` with `dir="auto"`, the class `whitespace-pre-wrap` and a `lang`. The body of a long X article is not read.
4. The text needs a `lang`. X leaves it out when a translation takes the place of the text, so such a text counts as a translation. A translation under the text is left out.
5. The text is cut when the post holds the control `tweet-text-show-more-link`, or when the text holds a button or a link to the post itself. **A cut text is never sent**, unlike on the other two sites: once the X service has a text, it does not read the post through the API of X, so nobody would see that something is missing. Only a later save with the whole text would replace the part.
6. An emoji is an image there, and becomes its `alt`. A shortened link becomes the full address when the page holds it in hidden elements, and else the address that the link leads to. Line breaks and spaces stay.

In doubt there is no text: no matching article, two ids in one post, or two articles with different texts.

## What the popup shows

| Case | Text sent | Message |
|---|---|---|
| Text of the post | yes, unless the user clears the box | none |
| Text that the user selected | yes, unless the user clears the box | says that it is the selection |
| X shows only a part of the text | no | says so, and how to open all of it |
| X shows a translation | no | says so, and names “Show original” |
| Instagram or Threads shows only a part: the text holds a button, or ends with an ellipsis next to one | the visible part, unless the user clears the box | says so, and how to open all of it |
| No text found, or the page did not answer in 5 seconds | no | says to select the text and open the popup again |
| Text over 65,536 bytes of UTF-8 | no | says that it is too long; nothing is cut |
| The address of the tab is no longer the URL of the draft | no | says to open the popup again |

- The popup shows the text as text, before anything is sent, and says that it goes to the server of the user. The box “Send this text” is set at first.
- For X it also says that without this text the server may get it from X. It never promises that a link alone is not read.
- The save fixes the choice for this popup. A retry in the same popup uses the same choice.
- The popup checks the type, the size and the address of the answer. An answer of another shape counts as no text.

## Context menu

- `selection-menu` on such a page sends the selected text, because the user chose exactly that. A selection in a field that the user edits stays in the browser, like a selection on any other page. A selection over the limit is refused with the result for a too large capture.
- Chromium gives a menu selection without its line breaks. The popup keeps them.
- `page-menu` and `link-menu` send the link alone, because nobody saw a text there.

## Wire and storage

- The text is the member `social.text` of `POST /v1/captures`. It is absent when there is none. A server that does not know the member ignores it.
- Line breaks and tabs stay. Other control characters and unpaired surrogates are removed, and a blank text is no text. The limit is the one of `PostText` in `ratatoskr-contracts`, which counts UTF-8 bytes.
- The worker refuses a popup draft whose text is not clean, is too long, or belongs to a page that is no post or to another entry point than the popup and `selection-menu`.
- The text waits in the queue with its draft and survives a restart. It leaves the item when Platform accepts the capture, and when the item becomes a terminal failure, because nothing sends it again.
- **Retry after a failed operation:** the open popup still holds the draft, so its retry sends the text that the user saw. After the popup closed there is no retry button; the user opens the post again, and the page is read again.
- Diagnostics, logs and the options page never show the text.

## Limits of this method

The rules depend on the markup of the sites. A change there leads to the message for no text, or to a wrong text that the user sees before it is sent. The selection is the way out in both cases. A selection can lose the emoji of an X post, because the browser leaves images out of it.

The structure of the X pages is known from the code and the reports of other projects, not from X. When X keeps the `lang` on a translation that takes the place of the text, the popup shows the translation as the text.

Tests: `tests/post-text-reader.test.ts`, `tests/x-post-text-reader.test.ts`, `tests/popup-post-text.test.ts`, `tests/post-text-capture.test.ts`.
