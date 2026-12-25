# Post text capture

How the text of an Instagram or Threads post gets from the open page to Platform. A link alone leaves the server without a text to analyse. Recognition and provenance are in [social-capture-routing.md](social-capture-routing.md).

## When a page is read

- The user opens the popup on a tab whose URL is recognised as `instagram` or `threads`. The popup then reads the page once, in the top frame, with `scripting.executeScript` under the grant of `activeTab`.
- Nothing is read on any other page, X included, before the popup opens, from the background worker or on a timer. No content script is registered.
- The injected function is `src/content/post-text.ts` of the package. It changes nothing in the page and returns data only.

## Which text it is

1. Text that the user selected on the page is the text. While the user edits a field, or when the selection is in one, the selection is ignored.
2. Otherwise it is the text of the post whose code is in the address. The function starts from the time links of that post: a link that holds a `time` element and leads to exactly that code, on the same host. A link in a comment has no `time`, and the time link of a comment leads to another path.
3. **In a box with `data-pressable-container`** (Threads): the box must not be inside another box, and its first time link must be the link of the post. The text is the first group of text blocks after that link. A quoted post is left out.
4. **Elsewhere** (Instagram): the text is the only `h1` text block of the surrounding article, dialog or `main`, when that part shows no other post. Without such a heading it is the only text block in the smallest row around the time link, when that row holds no other time.
5. When an open dialog holds the time link, only the dialog counts.

A text block is an outermost visible element with `dir="auto"` that is not in a link, a button, a field or a time. In doubt there is no text: no time link, no matching block, or two different candidates. `meta` tags, scripts and JSON of the page are never read, because both sites change the page without a reload.

Line breaks and the words of links stay. The text of buttons, scripts and styles is left out.

## What the popup shows

| Case | Text sent | Message |
|---|---|---|
| Text of the post | yes, unless the user clears the box | none |
| Text that the user selected | yes, unless the user clears the box | says that it is the selection |
| The page shows only a part: the text holds a button, or ends with an ellipsis next to one | the visible part, unless the user clears the box | says so, and how to open all of it |
| No text found, or the page did not answer in 5 seconds | no | says to select the text and open the popup again |
| Text over 65,536 bytes of UTF-8 | no | says that it is too long; nothing is cut |
| The address of the tab is no longer the URL of the draft | no | says to open the popup again |

- The popup shows the text as text, before anything is sent, and says that it goes to the server of the user. The box “Send this text” is set at first.
- The stage button already queues the capture, so it fixes the choice for this popup. A later save in the same popup uses the same choice.
- The popup checks the type, the size and the address of the answer. An answer of another shape counts as no text.

## Context menu

- `selection-menu` on such a page sends the selected text, because the user chose exactly that. A selection in a field that the user edits stays in the browser, like a selection on any other page. A selection over the limit is refused with the result for a too large capture.
- Chromium gives a menu selection without its line breaks. The popup keeps them.
- `page-menu` and `link-menu` send the link alone, because nobody saw a text there.

## Wire and storage

- The text is the member `social.text` of `POST /v1/captures`. It is absent when there is none. A server that does not know the member ignores it.
- Line breaks and tabs stay. Other control characters and unpaired surrogates are removed, and a blank text is no text. The limit is the one of `PostText` in `ratatoskr-contracts`, which counts UTF-8 bytes.
- The worker refuses a popup draft whose text is not clean, is too long, or belongs to another provider or to another entry point than the popup and `selection-menu`.
- The text waits in the queue with its draft and survives a restart. It leaves the item when Platform accepts the capture, and when the item becomes a terminal failure, because nothing sends it again.
- **Retry after a failed operation:** the open popup still holds the draft, so its retry sends the text that the user saw. After the popup closed there is no retry button; the user opens the post again, and the page is read again.
- Diagnostics, logs and the options page never show the text.

## Limits of this method

The rules depend on the markup of both sites. A change there leads to the message for no text, or to a wrong text that the user sees before it is sent. The selection is the way out in both cases.

Tests: `tests/post-text-reader.test.ts`, `tests/popup-post-text.test.ts`, `tests/post-text-capture.test.ts`.
