import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const workDir = mkdtempSync(join(tmpdir(), 'ratatoskr-release-upload-'));
const distDir = join(workDir, 'dist');
const releaseDir = join(workDir, 'release');
const listingDir = join(workDir, 'listing');
const commonArgs = [
  'scripts/release-upload.mjs',
  '--store',
  'all',
  '--dist-dir',
  distDir,
  '--release-dir',
  releaseDir,
  '--listing-dir',
  listingDir,
];

beforeAll(async () => {
  await execFileAsync('node', ['scripts/build.mjs', '--target', 'all', '--out-dir', distDir], {
    cwd: repoRoot,
  });
  await execFileAsync(
    'node',
    ['scripts/package.mjs', '--dist-dir', distDir, '--out-dir', releaseDir],
    { cwd: repoRoot },
  );
  await execFileAsync('node', ['scripts/generate-store-assets.mjs', '--out-dir', listingDir], {
    cwd: repoRoot,
  });
});

afterAll(() => rmSync(workDir, { recursive: true, force: true }));

const syntheticCredentials = {
  CWS_CLIENT_ID: 'id', CWS_CLIENT_SECRET: 'secret', CWS_EXTENSION_ID: 'item', CWS_PUBLISHER_ID: 'publisher', CWS_REFRESH_TOKEN: 'refresh',
};

async function publishChromium(responses: readonly object[]): Promise<{ code: number; requests: string[]; stderr: string; stdout: string }> {
  const requestLog = join(workDir, `requests-${Math.random()}.log`);
  writeFileSync(requestLog, '');
  const args = ['--import', './tests/fixtures/store-fetch.mjs', ...commonArgs.map((arg) => arg === 'all' ? 'chromium' : arg), '--execute', '--publish'];
  const result = await execFileAsync('node', args, {
    cwd: repoRoot,
    env: { PATH: process.env['PATH'] ?? '', ...syntheticCredentials, STORE_REQUEST_LOG: requestLog, STORE_RESPONSES: JSON.stringify(responses) },
  }).then(({ stderr, stdout }) => ({ code: 0, stderr, stdout }), (error: { code: number; stderr: string; stdout: string }) => error);
  return { code: result.code, requests: readFileSync(requestLog, 'utf8').trim().split('\n'), stderr: result.stderr, stdout: result.stdout };
}

describe('Chrome Web Store upload state', () => {
  const token = { access_token: 'synthetic' };
  const upload = 'POST /upload/v2/publishers/publisher/items/item:upload';
  const status = 'GET /v2/publishers/publisher/items/item:fetchStatus';
  const publish = 'POST /v2/publishers/publisher/items/item:publish';

  it('publishes only after an asynchronous upload has finished', async () => {
    const result = await publishChromium([
      token, { uploadState: 'IN_PROGRESS' }, { lastAsyncUploadState: 'IN_PROGRESS' }, { lastAsyncUploadState: 'SUCCEEDED' }, {},
    ]);
    expect(result.code).toBe(0);
    expect(result.requests).toEqual(['POST /token', upload, status, status, publish]);
  });

  it('fails without a publication when the store refuses the package', async () => {
    const result = await publishChromium([token, { uploadState: 'FAILED' }]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('FAILED');
    expect(result.requests).toEqual(['POST /token', upload]);
  });
});

describe('release upload boundary', () => {
  it('missing credentials lists exact names without a request', async () => {
    const execution = execFileAsync('node', [...commonArgs, '--execute'], {
      cwd: repoRoot,
      env: { PATH: process.env['PATH'] ?? '' },
    });
    await expect(execution).rejects.toMatchObject({ code: 2 });
    try {
      await execution;
    } catch (error) {
      const stderr = (error as { stderr: string }).stderr;
      const blocker = JSON.parse(stderr) as {
        stores: Array<{ missing_credentials: string[]; store: string }>;
      };
      expect(blocker.stores).toEqual([
        {
          store: 'chromium',
          missing_credentials: [
            'CWS_CLIENT_ID',
            'CWS_CLIENT_SECRET',
            'CWS_REFRESH_TOKEN',
            'CWS_PUBLISHER_ID',
            'CWS_EXTENSION_ID',
          ],
        },
        {
          store: 'firefox',
          missing_credentials: ['WEB_EXT_API_KEY', 'WEB_EXT_API_SECRET'],
        },
      ]);
      expect(stderr).not.toMatch(/ya29|user:[0-9]|client_secret=/);
    }
  });

  it('dry-run never mutates a store and exposes reviewed request shapes', async () => {
    const { stdout, stderr } = await execFileAsync('node', commonArgs, { cwd: repoRoot });
    expect(stderr).toBe('');
    const plan = JSON.parse(stdout) as {
      mode: string;
      stores: Array<{ request: { command?: string; upload_path?: string }; store: string }>;
    };
    expect(plan.mode).toBe('dry-run');
    expect(plan.stores).toEqual([
      {
        store: 'chromium',
        request: {
          upload_path: '/upload/v2/publishers/{CWS_PUBLISHER_ID}/items/{CWS_EXTENSION_ID}:upload',
          publish_path: '/v2/publishers/{CWS_PUBLISHER_ID}/items/{CWS_EXTENSION_ID}:publish',
        },
      },
      {
        store: 'firefox',
        request: {
          command: 'web-ext sign --channel listed --no-input --no-config-discovery --approval-timeout 0 --upload-source-code',
        },
      },
    ]);
  });
});
