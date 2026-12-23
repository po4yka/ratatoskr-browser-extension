# Developing Ratatoskr Browser Extension

> Status: Implemented  
> Last reviewed: 2026-12-23

The repository holds a Manifest V3 project with service-worker, popup, and options surfaces,
lint/typecheck/test/build tooling, a strict extension-pages CSP, deterministic Chromium
and Firefox MV3 packaging verified by golden and archive-smoke tests, deterministic store
listing generation, and `.github/workflows/ci.yml` running the gate below.
Device pairing, authenticated URL-only Platform capture submission, and operation polling are
implemented. Explicitly staged capture drafts are persisted in a bounded local queue with
idempotency and MV3 retry recovery. Quick save returns after durable queueing; tracked save stores
the accepted operation ID and recovers polling after worker restart.

## Toolchain

TypeScript 6 without a UI framework, esbuild through `scripts/build.mjs`, Vitest, ESLint with
`typescript-eslint`, and `web-ext lint` for the Firefox target. The Platform client in `src/capture/`,
`src/auth/` and `src/github/` is hand-written with runtime validation; no generated client exists. The
tests run in Node against the sources and the packages. There is no browser automation yet.

## Code size limits

`eslint.config.js` carries the size limits beside `package.json`, as
`ratatoskr-workspace/docs/QUALITY_GATES.md` requires: file length, function length, cyclomatic
complexity, and parameter count, all at severity `error`. The values are the fleet TypeScript
standard from that document; raising one is a measured change recorded there, never a silent bump.

`ratatoskr-workspace/docs/QUALITY_GATES.md` holds the numbers that the repositories use, the command that measured each one, and the limits that were rejected with the reason.

## Workflow

1. Require an explicit user action for every capture.
2. Request the smallest possible permission and host scope.
3. Minimize payload to URL, selected text, note, capture metadata, and explicit options.
4. Persist queue state before network work and use idempotency.
5. Test service-worker suspension/restart, hostile pages/messages, permission changes, offline retry, and data clearing.

No provider cookie or password is ever required.

## Commands

Install once per clone (Node LTS line pinned by `.nvmrc`):

```bash
npm ci
```

`.npmrc` pins `registry=https://registry.npmjs.org/` and `package-lock.json` resolves every package from that public registry, so `npm ci` works on any machine without a mirror or credentials; `tests/lockfile-registry.test.ts` fails on any other `resolved` host. A package-manager wrapper that rewrites registry URLs, such as an `npm` alias for the Safety CLI, will put its mirror back into the lockfile when you run `npm install`, so regenerate the lockfile with the unwrapped `npm` binary.

The product gate runs these commands:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run package
npm run package:smoke
npm run store-assets
npm run release:check
```

`npm run gate` chains those eight in order. Build output goes to `dist/chromium/` and
`dist/firefox/`; target archives and `SHA256SUMS` go to `release/`, and generated descriptions,
metadata, screenshots, and their checksum index go to `store-assets/`. Rebuilding unchanged source
reproduces byte-identical target outputs. Load Chromium from `dist/chromium/`; load Firefox's
temporary add-on from `dist/firefox/` during development. Store signing/upload and composed-profile
evidence are documented in `docs/RELEASE.md` and are distinct from the local product gate.
The Firefox target requires Firefox 142 or later so its optional-origin and data-collection
declarations are understood by both desktop and Android manifest validators.

`tests/gate-parity.test.ts` compares this command list with `package.json`, and a step in `ci.yml` compares it with the workflow, so the three cannot drift apart silently. `ci.yml` also runs `npm audit --omit=dev --audit-level=high`.

## What a clone needs before you plan a change

A change is planned with OpenSpec, which is a CLI a clone installs for itself. Use the version
`.github/workflows/openspec.yml` pins, so your terminal and the gate answer the same:

```bash
npm install --global @fission-ai/openspec@1.10.0
```

Cross-repository behaviour lives in a store, and registering one is per-machine state that no
repository can turn on for you — the same kind of step as `git config core.hooksPath .githooks`:

```bash
git clone git@github.com:po4yka/ratatoskr-workspace.git <path>
openspec store register <path> --id ratatoskr-workspace
```

`openspec doctor` reports whether both are in place.
