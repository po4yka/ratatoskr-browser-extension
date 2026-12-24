import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const targets = ['chromium', 'firefox'];

function parseOutDir(args) {
  if (args.length !== 2 || args[0] !== '--out-dir' || args[1] === undefined) {
    throw new Error('usage: generate-store-assets.mjs --out-dir <path>');
  }
  return resolve(repoRoot, args[1]);
}

function write(path, asset) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, asset.bytes);
  asset.written.push(path);
}

function readJson(path) {
  return JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));
}

function json(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
}

function descriptionText(listing) {
  return `${listing.description.join('\n\n')}\n`;
}

// AMO has no predefined BSD-3-Clause licence, so the version carries the licence text itself.
function firefoxMetadata(listing) {
  const localized = (value) => ({ [listing.locale]: value });
  return {
    categories: listing.categories,
    description: localized(descriptionText(listing)),
    summary: localized(listing.summary),
    version: {
      approval_notes: listing.firefoxReviewerNotes,
      custom_license: { name: localized(listing.license), text: localized(readFileSync(join(repoRoot, 'LICENSE'), 'utf8')) },
    },
  };
}

// The Chrome Web Store has no API for its privacy form, so the owner copies these answers into the dashboard.
function privacyPractices(privacy) {
  const entries = (values) => Object.entries(values).map(([name, text]) => `${name}\n${text}`);
  return `${[
    `Single purpose\n${privacy.singlePurpose}`,
    'PERMISSION JUSTIFICATION', ...entries(privacy.justifications),
    `Remote code\n${privacy.remoteCode}`,
    'DATA USAGE (tick these types and no other)', ...entries(privacy.data),
    `Privacy policy URL\n${privacy.policyUrl}`,
  ].join('\n\n')}\n`;
}

const outDir = parseOutDir(process.argv.slice(2));
const listing = readJson('store/listing.json');
const manifest = readJson('src/manifests/base.json');
if (JSON.stringify(listing.permissions) !== JSON.stringify(manifest.permissions)) throw new Error('listing permission claims differ from manifest');
rmSync(outDir, { recursive: true, force: true });
const written = [];
for (const target of targets) {
  const localeDir = join(outDir, target, listing.locale);
  write(join(localeDir, 'description.txt'), { bytes: Buffer.from(descriptionText(listing)), written });
  const screenshotDir = join(repoRoot, 'store/screenshots', target);
  for (const name of readdirSync(screenshotDir).sort()) {
    write(join(localeDir, 'screenshots', name), { bytes: readFileSync(join(screenshotDir, name)), written });
  }
  const metadata = target === 'firefox' ? firefoxMetadata(listing) : { name: listing.name, summary: listing.summary };
  write(join(localeDir, 'metadata.json'), { bytes: json(metadata), written });
}
write(join(outDir, 'chromium', listing.locale, 'promo-440x280.png'), { bytes: readFileSync(join(repoRoot, 'store/promo/chromium-440x280.png')), written });
write(join(outDir, 'chromium', listing.locale, 'privacy-practices.txt'), { bytes: Buffer.from(privacyPractices(listing.privacy)), written });
const sums = written.map((path) => `${createHash('sha256').update(readFileSync(path)).digest('hex')}  ${relative(outDir, path).replaceAll('\\', '/')}`).sort().join('\n');
writeFileSync(join(outDir, 'SHA256SUMS'), `${sums}\n`);
console.log(`generated ${written.length} deterministic store assets in ${outDir}`);
