import { assertNever, type ContentScriptReply } from '../src/protocol/messages';

export function handleEveryContentScriptReply(message: ContentScriptReply): string {
  switch (message.type) {
    case 'content-context':
      return message.context.url;
    case 'protocol.error':
      return message.code;
    default:
      return assertNever(message);
  }
}
