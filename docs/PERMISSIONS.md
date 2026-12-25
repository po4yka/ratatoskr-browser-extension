# Browser permission rationale

This table is the reviewed permission baseline for implementation-plan items 1–10. Any
manifest permission or host-pattern addition requires a new reviewed change that names the
user-visible capability and explains why `activeTab` or an explicit action is insufficient.

| Permission | Plan items | User-visible purpose | Why this is minimal |
| --- | --- | --- | --- |
| `activeTab` | 2, 3, 4, 6, 7, 8 | Lets an explicit popup or menu action read the current tab's URL and title. | Access is temporary and tied to a user gesture; it avoids persistent page access and `tabs`. |
| `alarms` | 4, 6 | Wakes retry delivery only for an explicit, locally retained capture after its persisted backoff delay, removes old queue entries, and clears the result of a menu command from the toolbar button. | MV3 workers cannot retain timers across suspension; it schedules no page monitoring, provider work, or browser-wide polling. |
| `contextMenus` | 2 | Offers explicit page, link, and selection save actions. | It is limited to the three shipped user-initiated menu entries. |
| `scripting` | 7 | Reads the text of the open X, Instagram or Threads post, or the text that the user selected there, when the user opens the popup on it. The popup shows the text before anything is sent. | It runs one packaged function once, in the top frame, under the temporary grant of `activeTab`. It adds no host access, registers no content script, and runs on no other page. |
| `storage` | 4, 5, 6, 9 | Persists the local queue, registered-device state, bounded operation status, and user settings. | Extension-local storage is the narrow browser capability for durable MV3 state; it grants no page or host access. |
| `optional_host_permissions` | 5, 6, 7, 8, 9 | Lets an explicit pairing, capture, or revoke action reach the user-entered Ratatoskr HTTPS origin; clear-all can remove that exact grant. | The manifest declares HTTPS only; the options page requests only that exact origin, never persistent page access or provider host access. |

GitHub preview and action requests reuse that exact paired Platform origin through `/v1/gh`.
They add no GitHub host permission: Edge owns routing and the extension never calls GitHub directly.
Plan item 9 adds no manifest permission. Diagnostics download through an in-page `Blob`, so the
`downloads` permission is neither needed nor requested.

Plan item 10 adds no WebExtension permission or host grant. Chromium and Firefox are generated from
the same baseline above.

## Data that the Firefox manifest discloses

`browser_specific_settings.gecko.data_collection_permissions` lists what the extension sends out of the
browser. Firefox shows the list at installation. It is not browser authority and enables no passive
collection. The only receiver is the server that the user paired.

| Type | What is sent |
| --- | --- |
| `authenticationInfo` | the one-time pairing code and the tokens of the paired device |
| `browsingActivity` | the address of a page that the user saves, and of a GitHub repository when the user opens the popup on its page |
| `websiteActivity` | the save itself, as a request to the server |
| `websiteContent` | the address of a link that the user saves, and the text of an X, Instagram or Threads post that the popup showed or the user selected |

The title is not sent, and neither is text that the user selects on any other page. [PRIVACY.md](PRIVACY.md) is the statement for users, and
the answers for the Chrome privacy form are in `store/listing.json`. The three have to agree.

## Not requested in this milestone

| Permission or grant | Reason |
| --- | --- |
| `host_permissions` | Pairing requests an optional exact HTTPS origin instead; no persistent page access is granted. |
| `cookies`, `history`, `tabs`, `webRequest`, `downloads` | Ratatoskr never captures provider sessions, browsing history, hidden traffic, or downloaded files. |
| `content_scripts` and registered scripts | The extension has no page presence. The one injection is the `scripting` row above; another use of it requires its own privacy review. |
| `commands`, `notifications` | Keyboard shortcuts and notifications are not implemented yet; each will be requested only with its user-visible feature. |
