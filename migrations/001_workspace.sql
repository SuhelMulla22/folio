-- Compatible with the tables created by the original Drizzle schema.
CREATE TABLE IF NOT EXISTS clients (
 id serial PRIMARY KEY, name text NOT NULL, gstin text UNIQUE NOT NULL, owner text NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
 id serial PRIMARY KEY, name text NOT NULL, mime text NOT NULL, content text NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
 id serial PRIMARY KEY, client integer NOT NULL REFERENCES clients, year integer NOT NULL,
 document integer NOT NULL REFERENCES documents, fields jsonb NOT NULL, errors jsonb NOT NULL,
 status text NOT NULL, method text NOT NULL, version integer NOT NULL DEFAULT 1,
 created timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS events (
 id serial PRIMARY KEY, client integer NOT NULL, year integer NOT NULL, actor text NOT NULL,
 action text NOT NULL, detail text NOT NULL, created timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 token text PRIMARY KEY, actor text NOT NULL, credential text, expires timestamp NOT NULL
);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS credential text;
CREATE INDEX IF NOT EXISTS inbox ON invoices (client, year);
CREATE INDEX IF NOT EXISTS inbox_status ON invoices (client, year, status, id DESC);
CREATE INDEX IF NOT EXISTS invoice_identity ON invoices (client, year, upper(trim(fields->>'gstin')), upper(trim(fields->>'number')));
CREATE UNIQUE INDEX IF NOT EXISTS approved_identity ON invoices (client, year, upper(trim(fields->>'gstin')), upper(trim(fields->>'number'))) WHERE status='Approved';
CREATE INDEX IF NOT EXISTS activity ON events(client,year,id DESC);
CREATE INDEX IF NOT EXISTS session_actor ON sessions(actor);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);

CREATE TABLE staff (
 id text PRIMARY KEY, name text NOT NULL, access text[] NOT NULL, hash text NOT NULL,
 enabled boolean NOT NULL DEFAULT true, attempts int NOT NULL DEFAULT 0,
 window_end timestamptz, updated timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE staff_events (
 id bigserial PRIMARY KEY, actor text NOT NULL, subject text NOT NULL,
 action text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE jobs (
 id serial PRIMARY KEY, client integer NOT NULL REFERENCES clients, year int NOT NULL,
 actor text NOT NULL, submitted_by text NOT NULL, document int UNIQUE NOT NULL REFERENCES documents,
 state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','processing','failed','done')),
 attempts int NOT NULL DEFAULT 0, lease_until timestamptz, error text,
 invoice int UNIQUE REFERENCES invoices, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_waiting ON jobs(id) WHERE state IN ('queued','processing');
CREATE INDEX jobs_scope ON jobs(client,year,id DESC) WHERE state <> 'done';
CREATE TABLE worker_health (id text PRIMARY KEY, seen timestamptz NOT NULL);
