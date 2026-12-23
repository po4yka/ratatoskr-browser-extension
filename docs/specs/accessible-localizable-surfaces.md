# Accessible and localizable surfaces

What the popup and the options page guarantee for keyboard users, assistive technology and translation.

## Accessibility

- Each page declares its language and has one main landmark and a heading order.
- Labels and descriptions are linked to their controls, related choices are grouped, controls are native and work with the keyboard, dialogs have names, and focus is visible.
- State changes are announced in a polite live region with a short localized text. Focus stays where it is, unless a dialog closes.
- A dialog takes the focus when it opens and returns it to the button that opened it when it closes. Cancelling closes it without any action.
- A destructive action never depends on colour, a pointer or timing alone.

Tests: `tests/accessibility-checklist.test.ts`, `tests/destructive-confirmations.test.ts`.

## Localization

- The text of the manifest, the popup, the options page, confirmations, states, errors, the queue, operations and accessibility labels comes from stable message IDs in `src/_locales/en/messages.json`, which both packages contain.
- Status text with parameters uses the catalog message with substitutions, and the page shows it as text, never as HTML. Code does not build the sentence.
- Popup, options and manifest sources hold no English or Russian interface sentence as a fallback. A required message that is missing fails the check.
- A new locale needs only a new catalog, without a change to behaviour code.
- Not in the catalog yet: the three context-menu titles, and the retry and failure fragments of a queue line. They are English in `src/background/context-menu.ts` and `src/options/queue-view.ts`.

Tests: `tests/localization-readiness.test.ts`.
