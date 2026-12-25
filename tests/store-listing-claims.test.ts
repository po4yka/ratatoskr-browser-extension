import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), 'ratatoskr-store-claims-'));

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

interface Listing {
  readonly description: readonly string[];
  readonly license: string;
  readonly privacy: {
    readonly data: Record<string, string>;
    readonly justifications: Record<string, string>;
    readonly policyUrl: string;
    readonly singlePurpose: string;
  };
  readonly summary: string;
}

interface FirefoxMetadata {
  readonly description: Record<string, string>;
  readonly version: { readonly custom_license: { readonly name: Record<string, string>; readonly text: Record<string, string> }; readonly license?: string };
}

const listing = readJson<Listing>(join(repoRoot, 'store/listing.json'));
const licenseText = readFileSync(join(repoRoot, 'LICENSE'), 'utf8');

beforeAll(() => { execFileSync('node', ['scripts/generate-store-assets.mjs', '--out-dir', outDir], { cwd: repoRoot }); });
afterAll(() => rmSync(outDir, { force: true, recursive: true }));

describe('store listing claims', () => {
  it('names the licence of the LICENSE file', () => {
    const title = licenseText.split('\n')[0];
    expect(title).toBe('BSD 3-Clause License');
    expect(listing.license).toBe(title?.replace(/ License$/, '').replaceAll(' ', '-'));
  });

  it('sends the licence text to Mozilla, whose predefined list has no BSD-3-Clause', () => {
    const { version } = readJson<FirefoxMetadata>(join(outDir, 'firefox/en-US/metadata.json'));
    expect(version.license).toBeUndefined();
    expect(version.custom_license).toEqual({ name: { 'en-US': listing.license }, text: { 'en-US': licenseText } });
  });

  it('gives both stores the short description of the manifest', () => {
    const messages = readJson<{ extensionDescription: { message: string } }>(join(repoRoot, 'src/_locales/en/messages.json'));
    expect(listing.summary).toBe(messages.extensionDescription.message);
    // The Chrome manifest limit is 132 characters.
    expect(listing.summary.length).toBeLessThanOrEqual(132);
  });

  it('says which text is sent, that other selected text stays in the browser, and that a server is needed', () => {
    const description = listing.description.join('\n');
    expect(listing.summary).not.toMatch(/select/i);
    expect(description).toMatch(/reads the text of that post.*shows it to you.*you can leave it out/i);
    expect(description).toMatch(/on any other page, selected text stays in the browser/i);
    expect(listing.privacy.data['Website content']).toMatch(/text of an X, Instagram or Threads post/);
    expect(description).toMatch(/needs your own Ratatoskr server/i);
  });

  it('justifies exactly the permissions of the manifest in the Chrome privacy form', () => {
    const manifest = readJson<{ optional_host_permissions: string[]; permissions: string[] }>(join(repoRoot, 'src/manifests/base.json'));
    expect(Object.keys(listing.privacy.justifications)).toEqual([...manifest.permissions, ...manifest.optional_host_permissions]);

    const form = readFileSync(join(outDir, 'chromium/en-US/privacy-practices.txt'), 'utf8');
    for (const text of [listing.privacy.singlePurpose, listing.privacy.policyUrl, ...Object.values(listing.privacy.justifications), ...Object.values(listing.privacy.data)]) {
      expect(form).toContain(text);
    }
  });

  it('links to the privacy statement of this repository', () => {
    const path = listing.privacy.policyUrl.replace('https://github.com/po4yka/ratatoskr-browser-extension/blob/main/', '');
    expect(path).toBe('docs/PRIVACY.md');
    expect(existsSync(join(repoRoot, path))).toBe(true);
  });

  it('ships the committed browser screenshots unchanged', () => {
    for (const target of ['chromium', 'firefox']) {
      for (const name of ['01-explicit-capture.png', '02-options.png']) {
        const generated = readFileSync(join(outDir, target, 'en-US/screenshots', name));
        expect(generated.equals(readFileSync(join(repoRoot, 'store/screenshots', target, name)))).toBe(true);
        expect([generated.readUInt32BE(16), generated.readUInt32BE(20)]).toEqual([1280, 800]);
      }
    }
    const tile = readFileSync(join(outDir, 'chromium/en-US/promo-440x280.png'));
    expect([tile.readUInt32BE(16), tile.readUInt32BE(20)]).toEqual([440, 280]);
  });
});
