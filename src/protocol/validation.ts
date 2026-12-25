import { classifyGithubRepository, classifySocialCapture, type CaptureDraft, type SocialCaptureProvider } from '../capture/draft';
import { acceptsPostText, cleanPostText, postTextFits } from '../capture/post-text';
import { isCanonicalWireTimestamp } from './wire-timestamp';
import type { ContentContext, ContentContextMessage, PopupStageDraftMessage, ProtocolError } from './messages';

export type UnknownRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOnlyKeys(record: UnknownRecord, keys: readonly string[]): boolean {
  return Object.keys(record).length === keys.length && hasAllowedKeys(record, keys);
}

export function hasAllowedKeys(record: UnknownRecord, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(record).every((key) => allowed.has(key));
}

export function isCaptureDraft(value: unknown): value is CaptureDraft {
  if (!isRecord(value) || !hasAllowedKeys(value, ['captureKind', 'entryPoint', 'github', 'selectionText', 'social', 'sourcePageUrl', 'title', 'url'])) {
    return false;
  }
  return hasValidDraftKind(value) && hasValidDraftStrings(value) && hasValidDraftGithub(value) && hasValidDraftSocial(value);
}

export function isContentContext(value: unknown): value is ContentContext {
  return isRecord(value)
    && hasAllowedKeys(value, ['selectionText', 'title', 'url'])
    && isString(value.title)
    && isString(value.url)
    && (value.selectionText === undefined || isString(value.selectionText));
}

export function isPopupStageDraftMessage(value: unknown): value is PopupStageDraftMessage {
  return isRecord(value) && hasOnlyKeys(value, ['draft', 'protocolVersion', 'type']) && isCaptureDraft(value.draft);
}

export function isContentContextMessage(value: unknown): value is ContentContextMessage {
  return isRecord(value) && hasOnlyKeys(value, ['context', 'protocolVersion', 'type']) && isContentContext(value.context);
}

export function isProtocolError(value: unknown): value is ProtocolError {
  return isRecord(value)
    && hasOnlyKeys(value, ['code', 'protocolVersion', 'type'])
    && isOneOf(value.code, ['credential-access-denied', 'github-unavailable', 'invalid-message', 'queue-unavailable', 'unexpected-sender', 'unknown-message', 'unsupported-protocol-version']);
}

function hasValidDraftKind(value: UnknownRecord): boolean {
  return isOneOf(value.captureKind, ['link', 'page', 'selection'])
    && isOneOf(value.entryPoint, ['link-menu', 'page-menu', 'popup', 'selection-menu']);
}

function hasValidDraftStrings(value: UnknownRecord): boolean {
  return isString(value.sourcePageUrl)
    && isString(value.title)
    && isString(value.url)
    && (value.selectionText === undefined || isString(value.selectionText));
}

function hasValidDraftSocial(value: UnknownRecord): boolean {
  if (value.social === undefined) return true;
  if (!isRecord(value.social)
    || !hasAllowedKeys(value.social, ['acquisition', 'capturedAt', 'provider', 'savedAuthority', 'text'])) {
    return false;
  }
  const provider = classifySocialCapture(value.url as string)?.provider;
  return hasValidPostText(value.social.text, { entryPoint: value.entryPoint, provider }) && hasValidProvenance(value.social, provider);
}

function hasValidProvenance(social: UnknownRecord, provider: SocialCaptureProvider | undefined): boolean {
  return provider !== undefined && provider === social.provider
    && social.acquisition === 'browser_extension'
    && social.savedAuthority === 'explicit_user_capture'
    && isCanonicalWireTimestamp(social.capturedAt);
}

function hasValidPostText(text: unknown, source: { readonly entryPoint: unknown; readonly provider: SocialCaptureProvider | undefined }): boolean {
  if (text === undefined) return true;
  return acceptsPostText(source.provider) && isOneOf(source.entryPoint, ['popup', 'selection-menu'])
    && isString(text) && text !== '' && cleanPostText(text) === text && postTextFits(text);
}

function hasValidDraftGithub(value: UnknownRecord): boolean {
  const route = classifyGithubRepository(value.url as string);
  if (route === undefined) return value.github === undefined;
  return isRecord(value.github)
    && hasOnlyKeys(value.github, ['previewUrl'])
    && value.github.previewUrl === route.previewUrl;
}

function isOneOf(value: unknown, values: readonly string[]): value is string {
  return typeof value === 'string' && values.includes(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}
