#!/bin/sh
# Executed by the postgres entrypoint for a new managed cluster only.
if [ -n "$APP_PASSWORD" ]; then
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv app_password APP_PASSWORD
CREATE ROLE folio LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
GRANT USAGE, CREATE ON SCHEMA public TO folio;
SQL
fi
