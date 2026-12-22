# Contributing to Folio

## Browser edition

Run `npm run build:browser` to bundle the shared React UI, local workspace, PDF.js worker, OCR and sample files into dist/browser. Serve this directory from a dedicated HTTPS origin. Run `npm run test:standalone` against a temporary loopback server or `npm run test:standalone -- --live` against the public deployment using synthetic fixtures.

For a release, update package.json, package-lock.json and CHANGELOG.md together. Push a matching v-prefixed version tag on a reviewed commit. The release job consumes verified archives after the test suite passes.

## Local development

Use synthetic documents and an isolated database. Keep real financial data, access tokens and installation directories out of commits and screenshots.

- Start with Node 22.18+ and `npm ci`. Run `npm run check` before proposing a change.
- Keep GST checks in `src/lib/gst.ts`, extraction in `src/lib/extract.ts`, provider handling in `src/lib/model.ts` and exports in `src/lib/export.ts`. Add tests for accepted and rejected inputs. Use paise for amounts.
- Add numbered SQL migrations. Released migration checksums are immutable. Keep the Drizzle definitions in sync where the web app uses them. Include new source files in `scripts/release.mjs`.
- Run `npm run benchmark` after extraction changes. Investigate changed fields and planted errors. `npm run samples` regenerates synthetic files, so only use it for intentional fixture changes.
- Explain the user-visible change, migration impact and results in the pull request. For UI changes check desktop, narrow screens and keyboard navigation.

## Integration tests

Use a fresh `--demo` installation and an installed Google Chrome. Set `TEST_URL` to its loopback URL. Set `TEST_ADMIN_PASSWORD` and `TEST_PASSWORD` privately to the generated admin and accounts passwords. Run these commands once in order against that disposable installation.

```sh
node tests/permissions.mjs
npm run test:integration
npm run test:staff
npm run test:browser
```

These tests change the database. The browser run saves local evidence under `dist/evidence`. For `npm run test:onboarding` use a **separate new empty** installation, with its own TEST_URL and TEST_ADMIN_PASSWORD. The test creates a client, adds a staff account, changes its password, uploads a generated invoice and closes the tab before checking the result.

## Release checklist

Review dependencies and notices. Run checks, the benchmark and isolated browser suites. Run `npm run release`. Extract the resulting ZIP into a fresh directory and repeat the documented install. Verify a backup can be restored before upgrading an existing installation. Publish only reviewed source and release files. Enable private vulnerability reporting when creating the repository.
