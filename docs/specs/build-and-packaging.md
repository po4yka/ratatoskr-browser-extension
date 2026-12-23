# Build and packaging

How the extension is built, packaged and checked, and what a package may contain. The permission baseline is in [minimal-permission-baseline.md](minimal-permission-baseline.md), and store delivery is in [extension-release-delivery.md](extension-release-delivery.md).

## Build output

- `npm run build` writes one directory per browser: `dist/chromium/` and `dist/firefox/`. Each one loads unpacked in its browser.
- Each directory holds a Manifest V3 manifest named for Ratatoskr, and every service worker, popup, options, localization, style and icon file that the manifest references.

Tests: `tests/cross-browser-build.test.ts`, `tests/build-artifacts.test.ts`.

## Manifests

- Both manifests come from `src/manifests/base.json` plus one explicit delta, `chromium.json` or `firefox.json`.
- Permissions, host access, CSP, action, options page and icons are the same in both targets. A delta never sets them.
- The deltas hold only compatibility settings: the Chromium service worker entry, and for Firefox the background script, the Gecko ID, the minimum version `142.0` and the data-collection disclosure.
- A delta must not add a permission, a host permission, an externally connectable surface, remote code or capture behaviour without a reviewed permission and security baseline.
- The extension-pages CSP is exactly `script-src 'self'; object-src 'self'`. It never allows `unsafe-eval`, `unsafe-inline` or a remote origin, so extension pages run no remote or evaluated code.

Tests: `tests/manifest.test.ts`, `tests/manifest-csp.test.ts`, `tests/cross-browser-manifest.test.ts`.

## Packages

- `npm run package` writes one archive per target and `SHA256SUMS` to `release/`.
- The same source gives byte-identical archives and checksums in every run. Entry order, entry timestamps and metadata are fixed, so neither the clock nor file-system metadata changes the result.

Tests: `tests/package-determinism.test.ts`.

## Packaged smoke

`npm run package:smoke` reads both archives and prints the digest that it inspected for each. A successful zip command is not proof. The smoke fails on:

- a file that the manifest references and the archive lacks;
- an entry with an absolute path, a `..` traversal or a backslash;
- a source map, a `.ts` file or anything under `node_modules/`;
- permissions, host permissions or a CSP that differ from the baseline;
- a manifest whose target identity differs from the archive name;
- a release without exactly one Chromium and one Firefox archive, or a `SHA256SUMS` that does not match them.

Tests: `tests/packaged-extension-smoke.test.ts`.

## Gate and lockfile

- `DEVELOPMENT.md` lists the exact gate commands. A test compares the list with the `gate` script in `package.json`: the same steps in the same order, and each one a defined script.
- Every `resolved` URL in `package-lock.json` starts with `https://registry.npmjs.org/` and has an `integrity`. `.npmrc` pins `registry=https://registry.npmjs.org/`, so `npm ci` works on any machine that reaches the public registry.

Tests: `tests/gate-parity.test.ts`, `tests/lockfile-registry.test.ts`.
