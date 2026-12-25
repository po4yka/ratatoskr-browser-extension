# Minimal permission baseline

The browser permissions that the extension requests, and the rule for adding one. [`docs/PERMISSIONS.md`](../PERMISSIONS.md) holds the reason for each entry.

## Baseline

- The manifest requests exactly `activeTab`, `alarms`, `contextMenus`, `scripting` and `storage`.
- `alarms` wakes the worker for three things: a due retry of a capture that the user saved, the removal of old queue entries, and the removal of a menu result from the toolbar button. No alarm starts page access.
- `scripting` runs one packaged function, once, when the user opens the popup on an X, Instagram or Threads post. See [post-text-capture.md](post-text-capture.md).
- There are no persistent host permissions, no optional API permissions and no static content scripts.
- The only host pattern is the optional `https://*/*`. The options page uses it to ask for the one exact Ratatoskr origin that the user pairs with.

Tests: `tests/manifest.test.ts`.

## Rationale table

- `docs/PERMISSIONS.md` maps every requested permission to its implementation-plan items, the purpose that the user sees, and the reason why a broader grant is not used.
- It lists these as not requested: persistent host access, `cookies`, `history`, `tabs`, `webRequest`, `downloads`, content scripts, `commands` and notifications.

Tests: `tests/permission-rationale.test.ts`.

## Adding a permission

A new permission or host pattern needs its own reviewed change. The change names the capability that the user sees, and explains why `activeTab` or an explicit action cannot provide it. Until that rationale is committed, the feature must not add the permission.
