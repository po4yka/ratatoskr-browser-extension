# Capture drafts

How an explicit action on a page, a link or a selection becomes a draft, and what the popup says about it.

## Entry points

A draft exists only after the user opens the popup, or chooses a context-menu command.

| Entry point | Kind | Content |
|---|---|---|
| `popup`, `page-menu` | `page` | URL and title of the active page |
| `link-menu` | `link` | the link target as the capture URL, and the page as the source URL, with its title |
| `selection-menu` | `selection` | URL and title of the page, and the selected text that the menu provides. On an X, Instagram or Threads post the text goes to the server; on any other page it stays in the browser |

- A popup draft of an X, Instagram or Threads post can hold the text of the post. See [post-text-capture.md](post-text-capture.md).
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
| `ready` | the draft is built, and nothing is stored or sent |
| `queued` | an explicit save stored the draft in the local queue; this says nothing about extraction or analysis |
| `submitted` | Platform accepted it; only a delivery integration that reports the acceptance may set this |
| `error` | building the draft or storing it failed; the message tells the user what to do |

- A ready or queued draft is never shown as submitted or complete. The queued state of a quick save stays separate from the operation progress of a tracked save.
- No surface sets `submitted` today. The popup stays at `queued`, and a tracked save shows its progress in the operation panel.

## One popup makes one capture

- The popup has one save button. The first save stores one capture with the chosen mode; nothing is stored or sent before it. After the save the button and the choice of the mode are off, so a second click or the Enter key makes no second capture.
- A retry after a failed operation is a new capture with a new ID and a new idempotency key.
- The save is off for a GitHub repository. Its actions are available as soon as the preview is there, and each needs its own click or confirmation. The worker refuses a repository draft in a save. See [github-repository-actions.md](github-repository-actions.md).
- A context-menu command stores one capture as a quick save.

Tests: `tests/popup-one-capture.test.ts`.

## Popup

- The popup reads only the active tab, through the explicit popup action. It shows the title and the URL of the draft, and on an X, Instagram or Threads post the text that a save sends.
- The save action is reachable and usable with the keyboard, and assistive technology hears the state.
- When the browser gives no usable active tab, the popup shows the error state. It does not ask for more permissions.

Tests: `tests/popup-markup.test.ts`.

## Permissions

The feature needs only `activeTab`, `contextMenus` and `alarms`, and `scripting` for the text of a post; the badge needs no permission. It adds no host permission, persistent content script, history, cookie or web-request access.
