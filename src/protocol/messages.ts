import { hasOnlyKeys, isContentContextMessage, isRecord, type UnknownRecord } from './validation';

export const PROTOCOL_VERSION = 1 as const;

export interface ContentContext {
  readonly selectionText?: string;
  readonly title: string;
  readonly url: string;
}

export interface ContentContextMessage {
  readonly context: ContentContext;
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'content-context';
}

export interface ContentContextRequest {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'content-context.request';
}

export interface ContentContextAccepted {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'content-context.accepted';
}

export type ProtocolErrorCode = 'credential-access-denied' | 'github-unavailable' | 'invalid-message' | 'queue-unavailable' | 'unexpected-sender' | 'unknown-message' | 'unsupported-protocol-version';

export interface ProtocolError {
  readonly code: ProtocolErrorCode;
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly type: 'protocol.error';
}

export type WorkerReply = ContentContextAccepted | ProtocolError;
export type ContentScriptReply = ContentContextMessage | ProtocolError;

export interface RuntimeSender {
  readonly id?: string | undefined;
  readonly tab?: { readonly id?: number | undefined } | undefined;
  readonly url?: string | undefined;
}

export function createContentContextMessage(context: ContentContext): ContentContextMessage {
  return { context, protocolVersion: PROTOCOL_VERSION, type: 'content-context' };
}

export function createContentContextRequest(): ContentContextRequest {
  return { protocolVersion: PROTOCOL_VERSION, type: 'content-context.request' };
}

export function handleWorkerMessage(rawMessage: unknown, context: WorkerMessageContext): WorkerReply {
  const decoded = decodeWorkerIncomingMessage(rawMessage);
  if (!decoded.ok) {
    return protocolError(decoded.code);
  }

  // Only a content script sends this message, and its sender has a tab.
  if (context.sender.id !== context.extensionId || context.sender.tab?.id === undefined) {
    return protocolError('unexpected-sender');
  }

  return { protocolVersion: PROTOCOL_VERSION, type: 'content-context.accepted' };
}

export function decodeContentScriptRequest(rawMessage: unknown): ContentContextRequest | ProtocolError {
  const header = decodeHeader(rawMessage);
  if (!header.ok) {
    return protocolError(header.code);
  }
  if (header.value.type !== 'content-context.request' || !hasOnlyKeys(header.value.record, ['protocolVersion', 'type'])) {
    return protocolError(header.value.type === 'content-context.request' ? 'invalid-message' : 'unknown-message');
  }
  return { protocolVersion: PROTOCOL_VERSION, type: 'content-context.request' };
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled protocol message: ${JSON.stringify(value)}`);
}

function decodeWorkerIncomingMessage(rawMessage: unknown): DecodeResult<ContentContextMessage> {
  const header = decodeHeader(rawMessage);
  if (!header.ok) {
    return header;
  }

  switch (header.value.type) {
    case 'content-context':
      return isContentContextMessage(header.value.record) ? success(header.value.record) : failure('invalid-message');
    case 'device.credentials.read':
      return failure('credential-access-denied');
    default:
      return failure('unknown-message');
  }
}

function decodeHeader(rawMessage: unknown): DecodeResult<{ readonly record: UnknownRecord; readonly type: string }> {
  if (!isRecord(rawMessage) || !('protocolVersion' in rawMessage) || !('type' in rawMessage)) {
    return failure('invalid-message');
  }
  if (rawMessage.protocolVersion !== PROTOCOL_VERSION) {
    return failure('unsupported-protocol-version');
  }
  if (typeof rawMessage.type !== 'string') {
    return failure('invalid-message');
  }
  return success({ record: rawMessage, type: rawMessage.type });
}

function protocolError(code: ProtocolErrorCode): ProtocolError {
  return { code, protocolVersion: PROTOCOL_VERSION, type: 'protocol.error' };
}

type DecodeResult<T> = { readonly ok: true; readonly value: T } | { readonly code: ProtocolErrorCode; readonly ok: false };

export interface WorkerMessageContext {
  readonly extensionId: string;
  readonly sender: RuntimeSender;
}

function success<T>(value: T): DecodeResult<T> {
  return { ok: true, value };
}

function failure(code: ProtocolErrorCode): DecodeResult<never> {
  return { code, ok: false };
}
