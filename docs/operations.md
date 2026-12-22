# Running Folio

## Local installation

The [quick start](../README.md) uses Linux containers. Run Compose commands in that installation directory. Each new installer creates a random Compose project name and a separate PostgreSQL volume. Preserve .env and .folio with restricted file permissions. Never copy them into a public release. Changing COMPOSE_PROJECT_NAME points Compose at a different volume.

| Task | Command |
| --- | --- |
| Inspect services | `docker compose ps -a` |
| Check readiness | Open `/api/health` on the same host |
| Read recent events | `docker compose logs --tail 80 app worker migrate` |
| Stop without deleting records | `docker compose down` |
| Start or apply configuration | `docker compose up -d --no-build --wait` |
| Rebuild and migrate | `node scripts/install.mjs` |
| Recover the bootstrap administrator | `docker compose exec app node scripts/reset-admin.mjs` |

Recovery resets the admin password and signs out its sessions. Store the printed password privately and change it in Settings. Editing .folio/staff.json after the first import has no effect. The file contains bootstrap hashes. Protect it like a backup.

## Network and model settings

The web port binds to 127.0.0.1. For access from other machines, put a trusted HTTPS reverse proxy on the host. Use a dedicated origin, private access controls, request limits and an access gateway with MFA. Set `SECURE_COOKIE=true` in .env and recreate the services. Use the HTTPS address afterwards. Preserve the origin and host, forward Content-Length and allow multipart requests up to 11 MiB. Disable caching of authenticated requests and avoid logging search strings, request bodies, downloads or cookies. Set `FOLIO_PORT` to change the loopback port.

No remote provider is required. For model-assisted extraction set both `MODEL_URL` (OpenAI-compatible base including /v1) and `MODEL_NAME`. Set `MODEL_API_KEY` only if needed. Use HTTPS for remote providers. A local server on Docker Desktop could use `http://host.docker.internal:11434/v1` if it is reachable from the worker and supports strict JSON Schema. The client appends /chat/completions. Recreate the services after configuration changes.

The worker sends extracted invoice text to the configured endpoint. Check permissions, retention and provider terms before enabling it. The provider must return the purchase schema. Invalid, unsupported or timed-out responses fall back to labelled-text extraction. The review screen shows which method was used. A model can still return plausible, wrong data. Run `npm run test:model` with provider variables explicitly exported to test a synthetic document and inspect the method and exact match.

## Backups and recovery

Back up regularly, before updates and before removing a deployment. Use a private folder outside the source tree. In these commands replace ../folio-backup.dump with a unique, protected path. Copying a binary file avoids text conversion by older PowerShell versions.

```sh
docker compose exec -T database pg_dump -U folio -Fc -f /tmp/folio.dump folio
docker compose cp database:/tmp/folio.dump ../folio-backup.dump
docker compose exec -T database rm -f /tmp/folio.dump
```

Encrypt the dump and protect a separate copy of the configuration. Test restoration into a **new** database on a private, isolated instance. The following rehearsal uses a fresh managed installation, where the cluster administrator is folio_admin. Keep the source dump private and use only trusted dumps.

```sh
docker compose exec -T database createdb -U folio_admin -O folio restore_check
docker compose cp ../folio-backup.dump database:/tmp/restored.dump
docker compose exec -T database pg_restore --no-owner --exit-on-error -U folio -d restore_check /tmp/restored.dump
docker compose exec -T database psql -U folio -d restore_check -c "DELETE FROM sessions" -c "DELETE FROM worker_health" -c "SELECT count(*) FROM invoices" -c "SELECT count(*) FROM documents"
docker compose exec -T database rm -f /tmp/restored.dump
```

Compare counts and totals with the source snapshot. For recovery on the isolated instance, stop its app and worker. Change only the database name in that instance’s DATABASE_URL to restore_check. Rerun the installer and verify clients, documents, staff access, pending jobs and exports before switching traffic. Restoring an older snapshot can restore revoked access. Check staff assignments and reset affected passwords. A rehearsal leaves a second copy of all data, so protect it and retire it under the same retention policy.

## Upgrades

Quiesce writes and drain work. Back up and test a restore. Stop the previous deployment, retain its exact configuration and use the same project name and database volume with the new source. Inspect old Compose overrides before starting. Run the installer once and check migration logs. Migrations take a database lock and record checksums. Never edit a migration that has already run. For rollback use the previous source with a restored pre-upgrade database.

For legacy files, keep the original DATABASE_URL and .folio/staff.json. Accounts are imported only when the database staff table is empty. The new installation does not automatically downgrade an old privileged database role. Prefer a restore into a fresh managed installation with a restricted role. Existing demo records are not removed by disabling SEED_SAMPLES. Resolve any duplicate approved supplier references through the previous version before applying the new unique index.

## How work moves through Folio

The Next.js service authenticates staff, checks client grants, saves the file and job in a single transaction, and returns HTTP 202. PostgreSQL holds original file bytes encoded as base64, invoices, sessions, audit history and queue state. Inbox queries page results by client and year. Each job is claimed with a row lock and processed in a fresh child process. A worker accepts one file at a time. The conversion timeout is three minutes. After a crash an expired four-minute lease allows a new attempt. Completion checks the lease attempt, then commits the invoice, audit event and job state together.

The worker refreshes its heartbeat every ten seconds. Readiness requires a recent heartbeat, an enabled administrator and a reachable invoice table. Monitor HTTP 503s, failed jobs, oldest queue age, memory, disk use, backup age and database connection saturation. Example queue check for an operator with database access

```sql
SELECT state, count(*), min(created) AS oldest
FROM jobs WHERE state <> 'done' GROUP BY state;
```

To process more files concurrently on a host with sufficient memory, try `docker compose up -d --no-build --scale worker=2`. Measure before adding workers. Each worker has a 1400 MiB container limit. Allow for web traffic, PostgreSQL and file growth. A single-host deployment has no automated failover. Large deployments require separate capacity, recovery and isolation testing. Avoid public multi-firm use of a shared database.

## Native development

Use Node 22.18+ with npm and an empty PostgreSQL 16 database owned by a dedicated application role. Set DATABASE_URL privately to its connection URL before running `node scripts/install.mjs --native`. This writes local configuration, installs locked packages, migrates and builds the app. Run `npm run worker` in one terminal and `npm run start -- --hostname 127.0.0.1` in another. Use `npm run dev -- --hostname 127.0.0.1` for development. Native processes lack the Compose resource limits. Use a separate working tree for each installation.

## Troubleshooting and removal

- **Installer stopped** — Check Docker is running Linux containers, available disk, network access and port availability. Keep the generated configuration, fix the cause and rerun from the same directory.
- **Signed out** — Sessions expire after eight hours. Password or permission changes sign out existing sessions. After repeated bad logins wait a minute.
- **Upload stuck** — Check readiness and worker logs. A restarted worker may need to wait for an old lease. Retry after restoring service. For a failed scan, use a single clear JPEG or PNG, or an unlocked PDF.
- **No invoices** — Confirm the selected client, year and filters. A normal installation starts empty. The demo opens on FY 2026–27.
- **Removal** — Run `docker compose down` to stop the app. Only after verifying backups and the project name, `docker compose down --volumes` permanently deletes that deployment’s managed database. Remove the private installation directory separately. Native users should stop both processes and retire the dedicated database according to their retention policy.
