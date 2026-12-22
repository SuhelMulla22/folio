import "dotenv/config";
import pg from "pg";
import { randomBytes, scryptSync } from "node:crypto";
if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const salt = randomBytes(16).toString("hex"),
  password = randomBytes(18).toString("base64url");
await db.connect();
try {
  await db.query("BEGIN");
  const result = await db.query(
    "UPDATE staff SET hash=$1,attempts=0,enabled=true,updated=now() WHERE id='admin' AND '*'=ANY(access)",
    [salt + ":" + scryptSync(password, salt, 64).toString("hex")],
  );
  if (result.rowCount !== 1) throw Error("No bootstrap administrator");
  await db.query("DELETE FROM sessions WHERE actor='admin'");
  await db.query(
    "INSERT INTO staff_events(actor,subject,action) VALUES('operator','admin','Emergency password reset')",
  );
  await db.query("COMMIT");
  console.log("Store privately — admin password: " + password);
} finally {
  await db.end();
}
