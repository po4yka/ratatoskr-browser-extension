import type { CaptureDraft, CaptureKind, DraftState } from '../capture/draft';
import { message, type MessageKey } from '../i18n/messages';
import { QueueCapacityError } from '../queue/retention';

const feedbackAlarmName = 'menu-feedback';
const feedbackDurationMs = 60_000;

const githubHints = {
  link: 'menuCaptureGithubLink', page: 'menuCaptureGithubPage', selection: 'menuCaptureGithubSelection',
} as const satisfies Record<CaptureKind, MessageKey>;

// A menu command has no page of its own, so the toolbar button shows its result.
export async function captureFromMenu(state: DraftState, enqueue: (draft: CaptureDraft) => Promise<unknown>): Promise<boolean> {
  const failure = await captureFailure(state, enqueue);
  await showResult(failure === undefined ? { badge: '✓', title: 'menuCaptureQueued' } : { badge: '!', title: failure });
  return failure === undefined;
}

export function registerMenuFeedbackAlarm(): void {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === feedbackAlarmName) void setButton('', message('extensionName'));
  });
}

async function captureFailure(state: DraftState, enqueue: (draft: CaptureDraft) => Promise<unknown>): Promise<MessageKey | undefined> {
  if (state.status === 'error') return 'menuCaptureUnsupported';
  // A repository goes through the popup only, because each GitHub action needs its preview or confirmation.
  if (state.draft.github !== undefined) return githubHints[state.draft.captureKind];
  try {
    await enqueue(state.draft);
    return undefined;
  } catch (error) {
    if (!(error instanceof QueueCapacityError)) return 'menuCaptureFailed';
    return error.limit === 'items' ? 'menuCaptureQueueFull' : 'menuCaptureTooLarge';
  }
}

async function showResult(result: { readonly badge: string; readonly title: MessageKey }): Promise<void> {
  // An alarm also clears the result when the worker has stopped in the meantime.
  chrome.alarms.create(feedbackAlarmName, { when: Date.now() + feedbackDurationMs });
  await setButton(result.badge, message(result.title));
}

async function setButton(badge: string, title: string): Promise<void> {
  await Promise.all([chrome.action.setBadgeText({ text: badge }), chrome.action.setTitle({ title })]);
}
