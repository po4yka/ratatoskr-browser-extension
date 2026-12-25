import { createDraft, createReadyState, markDraftError, markDraftQueued, type CaptureDraft, type DraftState } from '../capture/draft';
import { localizeDocument, message } from '../i18n/messages';
import { createPopupSubmitMessage, decodeCaptureQueuedReply } from '../protocol/article-submission';
import { createCaptureStatusMessage, decodeCaptureStatusReply, type CaptureStatusReply } from '../protocol/capture-status';
import { decodeOptionsReply, optionsMessages } from '../protocol/options-control';
import { popupElements, selectMode, selectedMode } from './elements';
import { connectGithubPanel } from './github-panel';
import { localizedOperationMessage, operationIsTerminal, retryableOperation } from './operation-panel';
import { connectPostTextPanel } from './post-text';
import { tabContext } from './tab-context';

localizeDocument();
const elements = popupElements();
const githubPanel = connectGithubPanel();
const postText = connectPostTextPanel();
let state: DraftState | undefined;
let saving = false;
let delivery: { readonly captureId: string; readonly mode: 'quick' | 'tracked' } | undefined;

if (elements !== undefined) {
  elements.form.addEventListener('submit', (event) => { event.preventDefault(); void saveFrom('ready', selectedMode(elements)); });
  elements.retry.addEventListener('click', () => delivery === undefined ? undefined : void saveFrom('queued', delivery.mode));
  void initialize();
}

async function initialize(): Promise<void> {
  await loadPreference();
  await loadActiveTab();
}

async function loadPreference(): Promise<void> {
  if (elements === undefined) return;
  try {
    const reply = decodeOptionsReply(await chrome.runtime.sendMessage(optionsMessages.readPreference()));
    selectMode(elements, reply.type === 'capture.preference' ? reply.preference.defaultCaptureMode : 'quick');
  } catch {
    selectMode(elements, 'quick');
  }
}

// The first save makes the one capture of this popup. Only the retry after a failed operation makes a new one.
async function saveFrom(status: 'queued' | 'ready', mode: 'quick' | 'tracked'): Promise<void> {
  if (elements === undefined || saving || state?.status !== status || state.draft.github !== undefined) return;
  saving = true;
  elements.save.disabled = true;
  elements.retry.hidden = true;
  const draft = postText.settle(state.draft);
  try {
    const reply = decodeCaptureQueuedReply(await chrome.runtime.sendMessage(createPopupSubmitMessage(draft, mode)));
    if (reply.type !== 'capture.queued') throw new Error('queue-unavailable');
    delivery = { captureId: reply.captureId, mode: reply.mode };
    render(markDraftQueued(createReadyState(draft)));
    startTracking(reply);
  } catch {
    render(markDraftError(message('popupErrorDelivery')));
  } finally {
    saving = false;
  }
}

async function loadActiveTab(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const draft = createDraft({ entryPoint: 'popup', tab: tabContext(tab) });
    await postText.load(draft, tab?.id);
    render(createReadyState(draft));
  } catch {
    render(markDraftError(message('popupErrorActiveTab')));
  }
}

function render(nextState: DraftState): void {
  if (elements === undefined) return;
  state = nextState;
  const draft = nextState.status === 'error' ? undefined : nextState.draft;
  elements.root.dataset.state = nextState.status;
  const saveable = nextState.status === 'ready' && draft?.github === undefined;
  elements.save.disabled = !saveable;
  for (const mode of elements.modes) mode.disabled = !saveable;
  renderDraft(draft);
  githubPanel?.present(draft, nextState.status === 'ready');
  elements.status.textContent = stateMessage(nextState);
}

function renderDraft(draft: CaptureDraft | undefined): void {
  if (elements === undefined) return;
  elements.title.value = draft?.title ?? message('commonUnavailable');
  elements.url.value = draft?.url ?? message('commonUnavailable');
  elements.selection.value = draft?.selectionText ?? chrome.i18n.getMessage('popupNoSelection');
}

function stateMessage(nextState: DraftState): string {
  switch (nextState.status) {
    case 'ready': return message(nextState.draft.github === undefined ? 'popupStateReady' : 'popupStateRepositoryReady');
    case 'queued': return message('popupStateQueued');
    case 'submitted': return message('popupStateSubmitted');
    case 'error': return nextState.message;
  }
}

async function refreshTrackedStatus(): Promise<void> {
  if (delivery?.mode !== 'tracked') return;
  try {
    const reply = decodeCaptureStatusReply(await chrome.runtime.sendMessage(createCaptureStatusMessage(delivery.captureId)));
    if (reply.type === 'capture.status') {
      renderOperation(reply);
      if (!operationIsTerminal(reply.operation?.status)) window.setTimeout(() => void refreshTrackedStatus(), 2_000);
    }
  } catch {
    window.setTimeout(() => void refreshTrackedStatus(), 2_000);
  }
}

function renderOperation(reply: CaptureStatusReply): void {
  if (elements === undefined || reply.mode !== 'tracked') return;
  const operation = reply.operation;
  elements.operationPanel.hidden = false;
  elements.operationProgress.value = localizedOperationMessage(operation);
  elements.retry.hidden = !retryableOperation(operation);
  elements.openReader.hidden = operation?.readerLink === undefined;
  if (operation?.readerLink !== undefined) elements.openReader.href = operation.readerLink;
}

function startTracking(reply: { readonly captureId: string; readonly mode: 'quick' | 'tracked' }): void {
  if (reply.mode !== 'tracked') return;
  renderOperation({ captureId: reply.captureId, mode: reply.mode, protocolVersion: 1, queueStatus: 'queued', type: 'capture.status' });
  void refreshTrackedStatus();
}
