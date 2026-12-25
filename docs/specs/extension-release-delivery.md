# Extension release delivery

Store material, store publication and the evidence of a composed-workspace run. The commands and the operator steps are in [`docs/RELEASE.md`](../RELEASE.md).

## Store material

- `npm run store-assets` generates the Chromium and Firefox descriptions, metadata, the answers for the Chrome privacy form and a checksum index from `store/listing.json`, and copies the committed screenshots and promo tile. The same inputs give byte-identical output.
- Permission and privacy claims in the listing agree with both packaged manifests. Generation fails when the permission claims differ.
- The summary is the short description of the manifest. The listing says that a server is needed that the text of an X, Instagram or Threads post is sent after the popup showed it, and that text selected on any other page stays in the browser.
- The licence of the listing is the licence in `LICENSE`. Firefox gets it as a custom licence with the full text, because the predefined list of Mozilla has no BSD-3-Clause.
- Both listings link to [`docs/PRIVACY.md`](../PRIVACY.md).
- The tests check the dimensions, the format, the locale, the permission claims and the prohibited claims.

Tests: `tests/store-listing-assets.test.ts`, `tests/store-listing-claims.test.ts`.

## Publication

- The default mode is a dry run. It runs the packaged smoke, checks that each target has its built manifest and listing metadata, and prints the store requests that it would make. It changes nothing in a store.
- Packaging fails when the versions of the two targets differ.
- Signing and upload run only with an explicit `--execute`. Publication of a Chromium upload needs `--publish` as well.
- A Chromium upload counts only when the store reports the state `SUCCEEDED`. The command polls every 5 seconds, at most 60 times, while the store processes the package. Any other state fails, and nothing is published.
- A Firefox upload carries the source archive of the committed revision. The command does not wait for the review.
- Secrets come only from the process environment. They are never printed or stored.
- If a credential for a selected store is missing, the command sends no request, exits with code 2 and prints a JSON blocker. The blocker names each store and the exact missing credential names, never a value.

Tests: `tests/release-upload.test.ts`.

## Hosted workflows

- CI on pull requests and on `main` has read-only repository permissions and no reference to a store secret.
- Publication runs only in `release.yml`, which starts by hand and uses the protected `extension-stores` environment. It never runs from a pull request.
- Each job builds and verifies the packages before the store step. Each store step gets only the secrets of its own store.

Tests: `tests/release-workflow-policy.test.ts`.

## Composed-workspace smoke

- `npm run workspace:smoke` checks a Platform origin that the operator names, in a workspace environment with its own task namespace, with synthetic credentials only.
- The origin is HTTPS, or HTTP on loopback, and carries no path, query or fragment.
- `observe` records both artifact digests, the workspace revision and profile, the namespace, the public origin and the result of each check: public status, capabilities and packaged targets. It does not record the revision of the extension repository.
- `finalize` adds the teardown result. The record becomes `passed` only when the teardown passed, names the same namespace and left zero resources.
- A missing profile, a wrong workspace revision, an unreachable origin, a failed check or an incomplete teardown gives a `blocked` record or an error that names the cause, and a failing exit code.
- A run against a fixture or a mock has `kind: fixture` and never counts as composed evidence. `finalize` can still give such a record the status `passed`, so read both fields.

Tests: `tests/workspace-smoke.test.ts`.
