# Privacy statement of the Ratatoskr browser extension

> Last changed: 2026-12-25

The extension saves the address of a page or link, and the text of an X, Instagram or Threads post, to a
Ratatoskr server that you run or chose. It works
only when you open the popup or use a context-menu command. It never records the pages that you only visit.

## What leaves the browser, and to whom

Everything goes over HTTPS to the one server that you paired. The authors of the extension receive
nothing, and there is no analytics, advertising or other third party.

| Data | When it is sent |
|---|---|
| The address of the page or link | when you save it |
| The provider (X, Instagram or Threads) and the time of the capture | when you save a post of that provider |
| The text of an X, Instagram or Threads post, or the text that you selected on its page | when you save the post from the popup, which shows the text first and lets you leave it out, or when you choose “Save selected text to Ratatoskr” on its page |
| The address of a GitHub repository, and the action that you chose | when you open the popup on a repository page, for the preview, and when you confirm an action |
| The one-time pairing code | when you pair the browser |
| The tokens of the paired device | with each request to the server, and when they are renewed or revoked |

The page title is **not** sent, and neither is text that you select on any other page or in a field that
you edit. To show you the text of a post, the extension reads the page of the post once, when you open the
popup on it. It reads no other page. The extension does not read cookies, browsing history,
passwords, form values or network traffic.

What the server does with a saved address is decided by the person who runs the server.

## What stays in the browser

The extension keeps this in its local storage on your computer. The storage is not encrypted and is not
synced.

| Data | How long |
|---|---|
| A capture that waits for delivery: address, title, source page and selected text | until it is delivered or fails, at most 30 days |
| The text of an X, Instagram or Threads post, or your selection there | with the waiting capture; deleted when your server accepts the capture, or when the capture fails for good |
| A delivered capture, with the same data except that text, and the state of a tracked save | 24 hours after delivery |
| A failed capture | 24 hours after you saw it on the options page, or 30 days after it failed |
| The device tokens and the address of the server | until you revoke the device or clear all data |
| Your settings | until you clear all data |

The browser removes an old entry when the extension next runs after that time.

## Your control

- **Clear all data** on the options page revokes the device on the server, and then deletes everything
  above and the access to the server. Data that the server already has stays there.
- **Export diagnostics** writes a file to your computer and sends nothing. It holds no address unless you
  switch that on, and never a token, a title, selected text or the text of a post.
- Removing the extension deletes its local storage. Revoke the device first.

## Use of data

Data is used only to save what you chose. It is not sold, not used for advertising or credit decisions,
and not read by a person on behalf of the authors. The use of information received from browser APIs
follows the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Questions

Open an issue at <https://github.com/po4yka/ratatoskr-browser-extension/issues>, without private data.
Report a vulnerability as [SECURITY.md](../SECURITY.md) says.
