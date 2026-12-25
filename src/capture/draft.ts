import { formatWireTimestamp } from '../protocol/wire-timestamp';
import { acceptsPostText, cleanPostText } from './post-text';

export type CaptureEntryPoint = 'popup' | 'page-menu' | 'link-menu' | 'selection-menu';
export type CaptureKind = 'page' | 'link' | 'selection';
export type SocialCaptureProvider = 'x' | 'instagram' | 'threads';

export interface SocialCaptureProvenance {
  readonly acquisition: 'browser_extension';
  readonly capturedAt: string;
  readonly provider: SocialCaptureProvider;
  readonly savedAuthority: 'explicit_user_capture';
  /** The text of the post that the user saw or selected. Instagram and Threads only. */
  readonly text?: string;
}

export interface GitHubRepositoryIntent {
  readonly previewUrl: string;
}

export interface TabContext {
  readonly title?: string;
  readonly url?: string;
}

interface PageDraftInput {
  readonly entryPoint: 'popup' | 'page-menu';
  readonly tab: TabContext;
}

interface LinkDraftInput {
  readonly entryPoint: 'link-menu';
  readonly linkUrl: string;
  readonly tab: TabContext;
}

interface SelectionDraftInput {
  /** The selection is in a field that the user edits, so it is a form value and never leaves the browser. */
  readonly editable?: boolean;
  readonly entryPoint: 'selection-menu';
  readonly selectionText: string;
  readonly tab: TabContext;
}

export type CaptureDraftInput = PageDraftInput | LinkDraftInput | SelectionDraftInput;

export interface CaptureDraft {
  readonly captureKind: CaptureKind;
  readonly entryPoint: CaptureEntryPoint;
  readonly github?: GitHubRepositoryIntent;
  readonly sourcePageUrl: string;
  readonly title: string;
  readonly url: string;
  readonly selectionText?: string;
  readonly social?: SocialCaptureProvenance;
}

export type DraftState =
  | { readonly draft: CaptureDraft; readonly status: 'ready' | 'staged' | 'queued' | 'submitted' }
  | { readonly message: string; readonly status: 'error' };

export class CaptureDraftError extends Error {}

// The permalink grammar of XR-021 CONTRACTS.md R3-15: each pattern is the lane service's own (or its
// stricter subset), so a link the lane would refuse is captured through the generic URL lane instead.
const socialRoutes: readonly {
  readonly hosts: ReadonlySet<string>;
  readonly path: RegExp;
  readonly provider: SocialCaptureProvider;
}[] = [
  { hosts: new Set(['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']), path: /^\/[A-Za-z0-9_]{1,15}\/status\/[0-9]{1,19}\/?$/, provider: 'x' },
  { hosts: new Set(['instagram.com', 'www.instagram.com']), path: /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/[A-Za-z0-9_-]{1,64}\/?$/, provider: 'instagram' },
  { hosts: new Set(['threads.net', 'www.threads.net', 'threads.com', 'www.threads.com']), path: /^\/@[A-Za-z0-9._]{1,30}\/post\/[A-Za-z0-9_-]{1,128}\/?$/, provider: 'threads' },
];

export function createDraft(input: CaptureDraftInput): CaptureDraft {
  const sourcePageUrl = requireHttpUrl(input.tab.url, 'The active page cannot be captured.');
  const title = input.tab.title?.trim() || 'Untitled page';

  if (input.entryPoint === 'link-menu') {
    return {
      captureKind: 'link',
      entryPoint: input.entryPoint,
      sourcePageUrl,
      title,
      url: requireHttpUrl(input.linkUrl, 'The selected link cannot be captured.'),
      ...githubCapture(input.linkUrl),
      ...socialCapture(input.linkUrl),
    };
  }

  if (input.entryPoint === 'selection-menu') return selectionDraft(input, { sourcePageUrl, title });

  return {
    captureKind: 'page',
    entryPoint: input.entryPoint,
    sourcePageUrl,
    title,
    url: sourcePageUrl,
    ...githubCapture(sourcePageUrl),
    ...socialCapture(sourcePageUrl),
  };
}

function selectionDraft(input: SelectionDraftInput, page: { readonly sourcePageUrl: string; readonly title: string }): CaptureDraft {
  const selectionText = input.selectionText.trim();
  if (selectionText === '') {
    throw new CaptureDraftError('Select text before saving it to Ratatoskr.');
  }
  const draft: CaptureDraft = {
    captureKind: 'selection',
    entryPoint: input.entryPoint,
    ...page,
    url: page.sourcePageUrl,
    ...githubCapture(page.sourcePageUrl),
    ...socialCapture(page.sourcePageUrl),
  };
  return acceptsPostText(draft.social?.provider) && input.editable !== true ? withPostText(draft, selectionText) : { ...draft, selectionText };
}

/** Adds the text of the post to a draft of its permalink. A draft of anything else, or an empty text, changes nothing. */
export function withPostText(draft: CaptureDraft, value: string): CaptureDraft {
  const text = cleanPostText(value);
  return draft.social === undefined || !acceptsPostText(draft.social.provider) || text === ''
    ? draft : { ...draft, social: { ...draft.social, text } };
}

export function withoutPostText(draft: CaptureDraft): CaptureDraft {
  if (draft.social?.text === undefined) return draft;
  const { acquisition, capturedAt, provider, savedAuthority } = draft.social;
  return { ...draft, social: { acquisition, capturedAt, provider, savedAuthority } };
}

/**
 * Recognizes only the repository-root URL shape accepted by the shared GitHub preview contract.
 * The returned URL is for preview routing; the draft keeps the original captured URL unchanged.
 */
export function classifyGithubRepository(value: string): GitHubRepositoryIntent | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (!isGithubRepositoryOrigin(url)) return undefined;
  const match = /^\/([A-Za-z0-9][A-Za-z0-9_.-]{0,99})\/([A-Za-z0-9][A-Za-z0-9_.-]{0,99})\/?$/.exec(url.pathname);
  return match === null ? undefined : { previewUrl: `https://github.com/${match[1]}/${match[2]}` };
}

function isGithubRepositoryOrigin(url: URL): boolean {
  return [
    url.protocol === 'https:',
    url.hostname.toLowerCase() === 'github.com',
    url.username === '',
    url.password === '',
    url.port === '',
    url.search === '',
    url.hash === '',
  ].every(Boolean);
}

/**
 * Identifies only public post permalinks that the owning social service has agreed to receive.
 * The input string is never normalized or rewritten: Platform owns canonicalization.
 */
export function classifySocialCapture(value: string): { readonly provider: SocialCaptureProvider } | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:') {
    return undefined;
  }
  const route = socialRoutes.find((candidate) => candidate.hosts.has(url.hostname.toLowerCase())
    && candidate.path.test(url.pathname));
  return route === undefined ? undefined : { provider: route.provider };
}

export function createReadyState(draft: CaptureDraft): DraftState {
  return { draft, status: 'ready' };
}

export function stageDraft(state: DraftState): DraftState {
  return state.status === 'ready'
    ? { draft: state.draft, status: 'staged' }
    : markDraftError('Only a ready draft can be staged.');
}

export function markDraftSubmitted(state: DraftState): DraftState {
  return state.status === 'staged'
    ? { draft: state.draft, status: 'submitted' }
    : markDraftError('Only a staged draft can be marked as submitted.');
}

export function markDraftQueued(state: DraftState): DraftState {
  return state.status === 'staged'
    ? { draft: state.draft, status: 'queued' }
    : markDraftError('Only a staged draft can be queued.');
}

export function markDraftError(message: string): DraftState {
  return { message, status: 'error' };
}

function requireHttpUrl(value: string | undefined, message: string): string {
  if (value === undefined) {
    throw new CaptureDraftError(message);
  }

  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new CaptureDraftError(message);
    }
    return value;
  } catch {
    throw new CaptureDraftError(message);
  }
}

function socialCapture(url: string): { readonly social: SocialCaptureProvenance } | Record<never, never> {
  const route = classifySocialCapture(url);
  return route === undefined
    ? {}
    : {
      social: {
        acquisition: 'browser_extension',
        capturedAt: formatWireTimestamp(new Date()),
        provider: route.provider,
        savedAuthority: 'explicit_user_capture',
      },
    };
}

function githubCapture(url: string): { readonly github: GitHubRepositoryIntent } | Record<never, never> {
  const github = classifyGithubRepository(url);
  return github === undefined ? {} : { github };
}
