import type { SocialCaptureProvider } from './draft';

// `PostText` of ratatoskr-contracts measures its limit in UTF-8 bytes.
export const maxPostTextBytes = 65_536;

export function acceptsPostText(provider: SocialCaptureProvider | undefined): boolean {
  return provider === 'instagram' || provider === 'threads';
}

/** Keeps tabs and line breaks, and removes what the contract refuses. Returns '' for a text with nothing to show. */
export function cleanPostText(value: string): string {
  const text = value
    // eslint-disable-next-line no-control-regex -- the control characters are what this removes
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '')
    .replace(/\p{Surrogate}/gu, '')
    .trim();
  return /[^\s\p{Cf}]/u.test(text) ? text : '';
}

export function postTextFits(text: string): boolean {
  return new TextEncoder().encode(text).byteLength <= maxPostTextBytes;
}
