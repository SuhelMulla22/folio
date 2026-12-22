# Security and data handling

The browser edition fetches code, sample data and OCR assets from the hosting origin. Local documents stay in the active tab. This edition has no staff login, durable audit history or server backup. Use synthetic examples on public hosts. For sensitive data use a reviewed installation on a trusted origin and a managed device.

Deploy one instance per trusted firm. Keep the web listener on loopback unless you have configured and tested a private HTTPS gateway. Use a dedicated hostname, restrict access at the network boundary and require MFA at the gateway. Keep the database on a private network. The local deployment has no built-in MFA, malware scanning, encrypted database volume or public sign-up.

Staff can read, change, approve and export invoices for their assigned clients. Administrators and infrastructure operators are trusted with every client. Client authorization is enforced in the application. Database operators can modify records and audit history. Assignments and password changes end current sessions. They cannot retract documents already viewed or downloaded.

Protect the Docker socket, terminal history, backups, `.env`, `.folio`, database, browser downloads and private invoices. Use encrypted storage and backups, set retention rules and review access regularly. Originals, invoice data, rejected documents and field-change history persist in PostgreSQL. There is no automatic invoice deletion policy. Configure the optional model only when the firm authorizes sharing extracted invoice text with that endpoint.

Treat uploads as untrusted. Restrict uploads to known staff, scan files before intake and keep dependencies patched. File signatures and resource limits do not guarantee a file is safe. Conversion runs in a separate process. PDF preview rendering still runs inside the web service.

## Report a problem

Use GitHub private vulnerability reporting in the repository’s Security tab when available. If it is unavailable, request a private channel from the maintainer without posting sensitive details. Include the affected version and synthetic reproduction steps. Never send invoices, database dumps, keys, passwords or session cookies in public issues.
