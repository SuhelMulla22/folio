# Folio

[![Web app tests](https://github.com/SuhelMulla22/folio/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SuhelMulla22/folio/actions/workflows/ci.yml)

**[Open Folio in your browser](https://folio-gst.hummingox16.chatgpt.site)** · [Downloads](https://github.com/SuhelMulla22/folio/releases) · [Deployment guide](docs/operations.md)

A purchase invoice inbox for Indian accounting teams. Drop in PDFs or scans, compare doubtful entries with the originals, and export approved purchases by client and financial year.

![Folio invoice inbox with synthetic purchases, review counts and filters](docs/inbox.png)

## Choose an edition

| | Browser | Self-hosted |
| --- | --- | --- |
| Start | [Open a tab](https://folio-gst.hummingox16.chatgpt.site) | Run the installer below |
| Data | In memory until reload or close | PostgreSQL, one firm per deployment |
| Processing | Local PDF reading and English OCR | Background jobs, OCR and optional language model |
| People | One person, no login | Shared inbox, staff accounts and client assignments |
| Review and export | GST checks, CSV, register and XML | The same checks and formats with persistent audit history |

**Try a review in one minute.** Choose **SE-2083** in the browser edition. Compare the supplier GSTIN with the original and inspect the checksum warning. Close it, open **ORB-2082**, verify the fields and approve. Select the approved row and export it. The examples are synthetic. Use **Clients** to add a workspace for another GSTIN. Each browser tab has a 50 MiB total file limit. Export your results before reloading.

## Start locally

Use Node.js 22 LTS (22.18 or newer), Docker running Linux containers and Docker Compose 2.20 or later. The first build needs internet access to download images and npm packages. Open a terminal in the extracted source directory and run

```sh
node scripts/install.mjs
```

Save the generated **admin** password in a password manager when it appears. Open [Folio](http://127.0.0.1:3000) or the address printed by the installer. The installer generates private configuration, builds the app, applies migrations and waits for the web server, database and worker. Keep `.env` and `.folio` private. Run this command from a trusted terminal where output is not shared.

**Trying it first?** In a separate fresh directory run `node scripts/install.mjs --demo` instead. This creates an admin and an **accounts** user for one client. The first signed-in visit imports 150 synthetic documents across three clients using stored extraction results. New uploads always go through the worker. Use a different port if another instance is running. In PowerShell set `$env:FOLIO_PORT='3100'` before installation, or prefix the command with `FOLIO_PORT=3100` on Linux. Keep that setting in the installation’s .env for subsequent starts. Never store real invoices in a demo installation.

## Process a purchase

1. Sign in as **admin**, choose **Add client** and enter the registered name and GSTIN. In **Settings**, create a separate account for each colleague and select the clients they can open. Share each generated password privately. Staff can change it in Settings.
2. Select the client and April–March financial year. Drop one or more PDF, JPEG or PNG files into **Invoice inbox**. Use one invoice per file. Each file can be up to 10 MiB. PDFs can have up to 10 pages. Images are limited to 24 megapixels and 10,000 pixels per side.
3. Wait for the upload confirmation before closing the tab. Extraction continues in the background. Retry failed files or remove them and upload a clearer copy. The queue accepts up to 200 unfinished files per client, including failed files across years.
4. Open **Review queue** to inspect errors. Compare the supplier, buyer, date, amounts and every line against the original. New OCR uploads stay in review until you check the scan against the original and explicitly confirm it at approval. Inspect easily confused characters such as 0 and O in references. Enter explicit zeros for absent tax components after checking. Save partial corrections, reject extra copies or approve when checks pass. A **Ready** invoice still needs human approval.
5. Use **Approved** or **Exports** for CSV, a monthly purchase register with totals, or Tally purchase voucher XML. Confirm the period and count in the export dialog. Without a selection the export covers all approved invoices for the chosen period, regardless of the inbox search. Limit exports to 5,000 invoices. Review changes and exports in **Audit log**.

For Tally, prepare the supplier ledgers and **Purchase**, **Input CGST**, **Input SGST**, **Input IGST** and **Round Off**. Test XML in a disposable company with your ledger names and voucher settings before importing into live books. Re-importing the same export can create duplicate vouchers.

## What to check before using real records

Folio checks common domestic purchases where the buyer’s state is the place of supply. It checks GSTIN format and checksum, client, dates, supplier references, tax split, arithmetic and rounding. It does not query registration status, determine the applicable rate, file returns or cover every special supply, credit note or reverse-charge case. The local parser works best with labelled fields and description, quantity, price, rate and amount columns. Verify every transcription.

The [offline benchmark](ACCURACY.md) measures generated layouts. It includes photographed-style images with recognition errors. Evaluate representative, authorized documents before adopting Folio. Review [deployment, data handling, recovery and upgrades](docs/operations.md) and [security boundaries](SECURITY.md) before allowing any network access.

## Development

```sh
npm ci
npm run check
npm run build:browser
npm run test:standalone
npm run benchmark
npm run release
```

The check runs TypeScript, ESLint, automated tests and a production build. The benchmark reprocesses all fixtures and rewrites the manifest and report. The release task validates the lockfile, sample hashes and benchmark consistency, then writes a versioned source ZIP and SHA-256 checksum under `dist/`. See [contributing](CONTRIBUTING.md) for browser and database tests.

[Operations](docs/operations.md) · [Release notes](CHANGELOG.md) · [Apache License 2.0](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
