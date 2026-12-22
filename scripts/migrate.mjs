import "dotenv/config";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(732113)");
  await client.query(
    "CREATE TABLE IF NOT EXISTS folio_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied timestamptz NOT NULL DEFAULT now())",
  );
  for (const name of readdirSync("migrations")
    .filter((n) => /^\d+_.*\.sql$/.test(n))
    .sort()) {
    const source = readFileSync("migrations/" + name, "utf8").replaceAll(
      "\r\n",
      "\n",
    );
    const checksum = createHash("sha256").update(source).digest("hex");
    const applied = await client.query(
      "SELECT checksum FROM folio_migrations WHERE name=$1",
      [name],
    );
    if (applied.rowCount) {
      if (applied.rows[0].checksum !== checksum)
        throw Error("Migration changed after deployment: " + name);
      continue;
    }
    await client.query(source);
    await client.query(
      "INSERT INTO folio_migrations(name,checksum) VALUES($1,$2)",
      [name, checksum],
    );
    console.log("Applied", name);
  }
  if (!(await client.query("SELECT 1 FROM staff LIMIT 1")).rowCount) {
    const file = ".folio/staff.json";
    const source =
      process.env.STAFF_JSON ||
      (existsSync(file) && readFileSync(file, "utf8"));
    if (!source)
      throw Error("Missing first-run staff credentials. Run the installer.");
    const users = Object.entries(JSON.parse(source));
    if (!users.some(([, v]) => v.access.includes("*")))
      throw Error("Administrator required");
    for (const [id, u] of users) {
      if (
        !/^[a-z][a-z0-9_-]{1,30}$/.test(id) ||
        !u.name ||
        !Array.isArray(u.access) ||
        !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(u.hash)
      )
        throw Error("Invalid bootstrap account");
      await client.query(
        "INSERT INTO staff(id,name,access,hash) VALUES($1,$2,$3,$4)",
        [id, u.name, u.access, u.hash],
      );
    }
    await client.query("DELETE FROM sessions");
    console.log("Initial staff imported");
  }
  await client.query("COMMIT");
  console.log("Database ready");
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  await client.end();
}
