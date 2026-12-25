# Capture drafts

How an explicit action on a page, a link or a selection becomes a draft, and what the popup says about it.

## Entry points

A draft exists only after the user opens the popup and stages, or chooses a context-menu command.

| Entry point | Kind | Content |
|---|---|---|
| `popup`, `page-menu` | `page` | URL and title of the active page |
| `link-menu` | `link` | the link target as the capture URL, and the page as the source URL, with its title |
| `selection-menu` | `selection` | URL and title of the page, and the selected text that the menu provides. On an Instagram or Threads post the text goes to the server; on any other page it stays in the browser |

- A popup draft of an Instagram or Threads post can hold the text of the post. See [post-text-capture.md](post-text-capture.md).
- A draft records its entry point. It never holds page markup, cookies, browsing history, hidden browser traffic or credentials.
- Only `http` and `https` URLs are accepted. A selection cannot be empty. A page without a title gets `Untitled page`.

## Context-menu entries

- The worker creates the entries on `runtime.onInstalled`. Chromium and Firefox keep them while the worker is stopped.
- Neither browser keeps a listener. The worker registers every listener synchronously at each start, so a click that starts a stopped worker is captured.

## Result of a menu command

A menu command has no page of its own, so the toolbar button shows the result of every click: a badge, and the reason as the title of the button.

| Result | Badge |
|---|---|
| The capture is in the queue; this says nothing about delivery | `✓` |
| Not saved: the queue is full | `!` |
| Not saved: the draft is larger than the limit | `!` |
| Not saved: the draft is a GitHub repository | `!` |
| Not saved: the address or the selection cannot be captured | `!` |
| Not saved: the browser could not store it | `!` |

- A GitHub repository has a hint for each command, because its actions are in the popup and the popup acts on the current tab. **Page:** use the popup. **Link:** open the repository page first, then use the popup there. **Selection:** the text cannot be saved, and the popup has only the actions of the repository.
- The title names the case and holds no URL, page title or selected text.
- An alarm restores the button after 1 minute, also when the worker has stopped. A later click replaces the result and starts the minute again.

Tests: `tests/capture-drafts.test.ts`, `tests/context-menu.test.ts`, `tests/menu-feedback.test.ts`, `tests/service-worker-restart.test.ts`.

## States

| State | Meaning |
|---|---|
| `ready` | the draft is built, and not staged |
| `staged` | the explicit stage action succeeded; this says nothing about Ratatoskr accepting it |
| `queued` | an explicit save stored the draft in the local queue; this says nothing about extraction or analysis |
| `submitted` | Platform accepted it; only a delivery integration that reports the acceptance may set this |
| `error` | building, staging or delivery failed; the message tells the user what to do, and no draft is staged |

- A staged or queued draft is never shown as submitted or complete. The queued state of a quick save stays separate from the operation progress of a tracked save.
- No surface sets `submitted` today. The popup stays at `queued`, and a tracked save shows its progress in the operation panel.

## Staging also queues

- When the worker stages a draft from the popup or from a context menu, it also puts the draft in the queue as a quick save. The save button then adds a second, separate capture.
- The worker does not queue a GitHub repository draft. See [github-repository-actions.md](github-repository-actions.md).

## Popup

- The popup reads only the active tab, through the explicit popup action. It shows the title and the URL of the draft, and on an Instagram or Threads post the text that a save sends.
- The stage action is reachable and usable with the keyboard, and assistive technology hears the state.
- When the browser gives no usable active tab, the popup shows the error state. It does not ask for more permissions.

Tests: `tests/popup-markup.test.ts`.

## Permissions

The feature needs only `activeTab`, `contextMenus` and `alarms`, and `scripting` for the text of a post; the badge needs no permission. It adds no host permission, persistent content script, history, cookie or web-request access.
