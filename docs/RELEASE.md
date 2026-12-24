# Extension release and composed-smoke runbook

The release boundary has four independent results: deterministic packages, generated listing
material, a composed-profile smoke, and store upload/publication. Never use one as evidence for
another.

## Deterministic local preparation

```sh
npm run build
npm run package
npm run package:smoke
npm run store-assets
npm run release:check
```

This produces Chromium and Firefox MV3 archives plus checksum indexes under ignored output
directories. `release:check` validates both archives and listing inputs without contacting a store.

## What only the owner can do

Everything else is in the repository. `npm run store-assets` writes the texts and images that the steps
below name to `store-assets/`.

### Once, for GitHub

1. Create the environment `extension-stores` in the repository settings. Allow only the branch `main`, and
   add yourself as a required reviewer.
2. Add the seven secrets below to that environment, not to the repository.

### Once, for the Chrome Web Store

1. Register a developer account, pay its fee, turn on two-step verification, and verify the contact address.
2. Add a new item in the dashboard and upload `release/ratatoskr-browser-extension-<version>-chromium.zip`.
   The API updates only an item that exists, so the first upload is by hand.
3. Fill in the listing from `store-assets/chromium/en-US/`: `description.txt`, both files in
   `screenshots/`, and `promo-440x280.png`. Choose the category.
4. Fill in the privacy tab from `privacy-practices.txt`, and certify the data use yourself.
5. Give the reviewer access to a test server, or say in the test instructions that captures only queue
   without one.
6. In a Google Cloud project, turn on the Chrome Web Store API and create an OAuth client. Get a refresh
   token for the scope `https://www.googleapis.com/auth/chromewebstore`.

| Secret | Value |
|---|---|
| `CWS_CLIENT_ID` | ID of the OAuth client |
| `CWS_CLIENT_SECRET` | secret of the OAuth client |
| `CWS_REFRESH_TOKEN` | refresh token of the account that owns the item |
| `CWS_PUBLISHER_ID` | publisher ID from the account page of the dashboard |
| `CWS_EXTENSION_ID` | ID of the item from step 2 |

### Once, for Firefox Add-ons

1. Create an account on addons.mozilla.org, turn on two-factor authentication, and accept the distribution
   agreement.
2. Create API credentials on the page "Manage API Keys".

| Secret | Value |
|---|---|
| `WEB_EXT_API_KEY` | JWT issuer |
| `WEB_EXT_API_SECRET` | JWT secret |

The first run of the workflow creates the listing with its description, category, licence and notes for
the reviewer. Then add in the developer hub what the command does not send: the images in
`store-assets/firefox/en-US/screenshots/`, and the link to [PRIVACY.md](PRIVACY.md) as the privacy policy.

### For each release

1. Raise `version` in `package.json` and in `src/manifests/base.json`. A store refuses a version that it
   already has.
2. Start `release.yml` by hand on `main`, and approve the environment. The two store jobs are independent:
   a job without its secrets fails with exit code 2 and sends nothing.
3. Leave `publish_chromium` off to only upload a draft. Turn it on to send the draft to review, which works
   only after the listing and the privacy tab are complete.
4. Firefox submits the version for review at once. The job does not wait for the result, and Mozilla sends
   it by email.

## Upload commands

Values of credentials belong only in the protected `extension-stores` environment or in the process
environment of the owner. Never put them in files, arguments, logs, diagnostics or committed evidence.
The setup contracts are the official [Chrome Web Store API guide](https://developer.chrome.com/docs/webstore/using-api)
and [Mozilla web-ext signing guide](https://extensionworkshop.com/documentation/develop/getting-started-with-web-ext/).

```sh
npm run release:upload -- --store chromium --execute
npm run release:upload -- --store chromium --execute --publish
npm run release:upload -- --store firefox --execute
```

Chromium upload and publish are separate authorizations. The command waits until the store has processed
the package, for at most five minutes, and fails when the store refuses it. Firefox gets the source of the
bundled package as an archive of the committed revision, so run it from a clean checkout. With missing
credentials the command exits 2 before any network mutation and prints a JSON blocker with names only.

## Screenshots

`store/screenshots/` holds real screenshots of the packaged extension at 1280 x 800, with a synthetic page
and no paired device. Take them again when the popup or the options page changes: load `dist/<target>` in
the browser, set the window to that size, and open the popup from the toolbar.

## Composed profile

While the exact task-namespaced workspace profile is running, observe its public Platform origin:

```sh
npm run workspace:smoke -- observe \
  --origin <loopback-origin> \
  --synthetic-credential <profile-fixture-credential> \
  --release-dir release \
  --workspace-root <workspace-checkout> \
  --workspace-revision <full-sha> \
  --profile integration/compose/web-operational.yaml \
  --namespace <unique-task-namespace> \
  --kind composed \
  --output release-evidence/pending.json
```

After namespaced Compose teardown, write a JSON teardown result with the same `namespace`,
`status: "passed"`, and `remaining_resources: 0`, then finalize:

```sh
npm run workspace:smoke -- finalize \
  --pending release-evidence/pending.json \
  --teardown-evidence release-evidence/teardown.json \
  --output release-evidence/composed.json
```

An absent profile, mismatched workspace revision, unreachable origin, failed assertion, or incomplete
teardown stays `blocked`. The reviewed evidence summary records exact revisions and artifact digests.
