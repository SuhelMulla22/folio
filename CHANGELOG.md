# Changes

## 1.1.0 · 22 December 2026

- Fresh installations start with one administrator and an empty database. Sample data is opt-in with `--demo`.
- Manage client assignments, staff suspension and credential changes in Settings. First migration imports legacy accounts and ends existing sessions.
- Track uploads in PostgreSQL and process them in a separate worker. Review failed uploads, retry them or remove them from the inbox.
- Page, sort and search invoices on the server. Enforce a unique approved supplier reference per client and financial year.
- Route new scans to human review even when the extracted amounts balance. Require explicit confirmation before approval.
- Added migration tracking, worker health checks, recovery instructions and end-to-end tests for account and first-run workflows.
- Changed the upload API to return HTTP 202 and a job ID. Integrations must poll the scoped workspace with `job` until completion.
- Added an Apache-2.0 license for original source and a public source release checklist.

## 1.0.0

Initial invoice workspace, local extraction, sample generator, GST review, audit history and approved ledger exports.
