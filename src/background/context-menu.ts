import {
  createDraft,
  createReadyState,
  markDraftError,
  stageDraft,
  type CaptureDraftInput,
  type DraftState,
  type TabContext,
} from '../capture/draft';

export interface MenuDefinition {
  readonly contexts: readonly string[];
  readonly id: string;
  readonly title: string;
}

export interface MenuClickInfo {
  readonly editable?: boolean;
  readonly linkUrl?: string;
  readonly menuItemId: string;
  readonly selectionText?: string;
}

export interface ContextMenusApi {
  create(definition: MenuDefinition): void;
  onClicked: {
    addListener(listener: (info: MenuClickInfo, tab: TabContext) => void): void;
  };
}

const captureMenus: readonly MenuDefinition[] = [
  { contexts: ['page'], id: 'capture-page', title: 'Save page to Ratatoskr' },
  { contexts: ['link'], id: 'capture-link', title: 'Save link to Ratatoskr' },
  { contexts: ['selection'], id: 'capture-selection', title: 'Save selected text to Ratatoskr' },
];

// The browser keeps the entries while the worker is stopped, so they are created on installation only.
export function createCaptureMenuEntries(api: Pick<ContextMenusApi, 'create'>): void {
  for (const menu of captureMenus) {
    api.create(menu);
  }
}

// The browser does not keep a listener, so this runs synchronously at every start of the worker.
export function listenForCaptureMenus(
  api: Pick<ContextMenusApi, 'onClicked'>,
  onStaged: (state: DraftState) => void,
): void {
  api.onClicked.addListener((info, tab) => {
    const input = draftInputForMenu(info, tab);
    if (input === undefined) {
      return;
    }
    try {
      onStaged(stageDraft(createReadyState(createDraft(input))));
    } catch (error) {
      onStaged(markDraftError(errorMessage(error)));
    }
  });
}

function draftInputForMenu(info: MenuClickInfo, tab: TabContext): CaptureDraftInput | undefined {
  switch (info.menuItemId) {
    case 'capture-page':
      return { entryPoint: 'page-menu', tab };
    case 'capture-link':
      return { entryPoint: 'link-menu', linkUrl: info.linkUrl ?? '', tab };
    case 'capture-selection':
      return { editable: info.editable === true, entryPoint: 'selection-menu', selectionText: info.selectionText ?? '', tab };
    default:
      return undefined;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The capture draft could not be staged.';
}
