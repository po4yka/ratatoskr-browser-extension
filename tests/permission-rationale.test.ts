import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function loadManifest(): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL('../src/manifests/base.json', import.meta.url), 'utf8')) as Record<string, unknown>;
}

function loadRationale(): string {
  return readFileSync(new URL('../docs/PERMISSIONS.md', import.meta.url), 'utf8');
}

describe('minimal permission baseline', () => {
  it('requests only reviewed extension permissions and no persistent page access', () => {
    const manifest = loadManifest();

    expect(manifest['permissions']).toEqual(['activeTab', 'alarms', 'contextMenus', 'scripting', 'storage']);
    expect(manifest['host_permissions']).toEqual([]);
    expect(manifest['optional_host_permissions']).toEqual(['https://*/*']);
    expect(manifest).not.toHaveProperty('content_scripts');
  });

  it('documents every requested permission and excluded broad grant in the committed rationale table', () => {
    const rationale = loadRationale();

    expect(rationale).toContain('| Permission | Plan items | User-visible purpose | Why this is minimal |');
    for (const permission of ['activeTab', 'alarms', 'contextMenus', 'scripting', 'storage', 'optional_host_permissions']) {
      expect(rationale).toContain(`| \`${permission}\` |`);
    }
    for (const excluded of ['host_permissions', 'cookies', 'history', 'tabs', 'webRequest', 'downloads', 'content_scripts', 'commands', 'notifications']) {
      expect(rationale).toContain(`\`${excluded}\``);
    }
    expect(rationale).toContain('implementation-plan items 1–10');
    expect(rationale).toContain('browser_specific_settings.gecko.data_collection_permissions');
    expect(rationale).toContain('authenticationInfo');
    expect(rationale).toContain('browsingActivity');
    expect(rationale).toContain('websiteActivity');
    expect(rationale).toContain('websiteContent');
  });
});
