import "dotenv/config";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { pool } from "../src/db";
import {
  draftSchema,
  validate,
  type Draft,
  needsScanReview,
  scanReviewMessage,
} from "../src/lib/gst";
const instance = randomUUID();
let stop = false;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    stop = true;
  });
type Job = {
  id: number;
  client: number;
  year: number;
  actor: string;
  document: number;
  attempts: number;
};
type Result = { fields: Draft; method: string };
async function heartbeat() {
  await pool.query(
    "INSERT INTO worker_health(id,seen) VALUES($1,now()) ON CONFLICT(id) DO UPDATE SET seen=now()",
    [instance],
  );
}
async function claim(): Promise<Job | undefined> {
  // A lease number fences a late worker off after a crash or timeout.
  const {
    rows: [job],
  } =
    await pool.query<Job>(`UPDATE jobs SET state='processing',attempts=attempts+1,lease_until=now()+interval '4 minutes'
 WHERE id=(SELECT id FROM jobs WHERE state='queued' OR (state='processing' AND lease_until<now())
 ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,client,year,actor,document,attempts`);
  return job;
}
async function convert(job: Job): Promise<Result> {
  const {
    rows: [file],
  } = await pool.query("SELECT content,mime FROM documents WHERE id=$1", [
    job.document,
  ]);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(PATH|HOME|USERPROFILE|TEMP|TMP|SYSTEMROOT|MODEL_URL|MODEL_NAME|MODEL_API_KEY)$/i.test(
        key,
      ),
    ),
  );
  return new Promise((resolve, reject) => {
    const child = fork("scripts/convert.ts", [], {
      env: { ...env, NODE_ENV: "production" },
      execArgv: ["--import", "tsx", "--max-old-space-size=512"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 180000);
    child.once("error", reject);
    child.once("exit", () => {
      clearTimeout(timer);
      reject(Error("Conversion interrupted"));
    });
    child.once("message", (r: Result) => resolve(r));
    child.send(file);
  });
}
async function complete(job: Job, result: Result) {
  const fields = draftSchema.parse(result.fields);
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const owned = await tx.query(
      "SELECT id FROM jobs WHERE id=$1 AND state='processing' AND attempts=$2 FOR UPDATE",
      [job.id, job.attempts],
    );
    if (!owned.rowCount) {
      await tx.query("ROLLBACK");
      return;
    }
    await tx.query("SELECT pg_advisory_xact_lock($1,$2)", [
      job.client,
      job.year,
    ]);
    const {
      rows: [client],
    } = await tx.query("SELECT gstin FROM clients WHERE id=$1", [job.client]);
    const duplicate = Boolean(
      fields.gstin.trim() &&
      fields.number.trim() &&
      (
        await tx.query(
          `SELECT id FROM invoices WHERE client=$1 AND year=$2 AND status<>'Rejected'
  AND upper(trim(fields->>'gstin'))=$3 AND upper(trim(fields->>'number'))=$4 LIMIT 1`,
          [
            job.client,
            job.year,
            fields.gstin.trim().toUpperCase(),
            fields.number.trim().toUpperCase(),
          ],
        )
      ).rowCount,
    );
    const errors = validate(fields, client.gstin, job.year, duplicate);
    if (needsScanReview("Upload · " + result.method))
      errors.push(scanReviewMessage);
    const {
      rows: [invoice],
    } = await tx.query(
      `INSERT INTO invoices(client,year,document,fields,errors,status,method)
  VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        job.client,
        job.year,
        job.document,
        JSON.stringify(fields),
        JSON.stringify(errors),
        errors.length ? "Needs review" : "Ready",
        "Upload · " + result.method,
      ],
    );
    await tx.query(
      "INSERT INTO events(client,year,actor,action,detail) VALUES($1,$2,$3,'Uploaded',$4)",
      [
        job.client,
        job.year,
        job.actor,
        "#" +
          invoice.id +
          " · " +
          (fields.number || "Missing reference") +
          " · Upload #" +
          job.id,
      ],
    );
    await tx.query(
      "UPDATE jobs SET state='done',invoice=$1,lease_until=null WHERE id=$2",
      [invoice.id, job.id],
    );
    await tx.query("COMMIT");
    console.log(
      JSON.stringify({
        event: "processed",
        job: job.id,
        invoice: invoice.id,
        issues: errors.length,
      }),
    );
  } catch (e) {
    await tx.query("ROLLBACK");
    throw e;
  } finally {
    tx.release();
  }
}
async function processOne(job: Job) {
  let result: Result;
  try {
    if (job.attempts > 3) throw Error("Too many restarts");
    result = await convert(job);
  } catch {
    await pool.query(
      "UPDATE jobs SET state='failed',error=$1,lease_until=null WHERE id=$2 AND attempts=$3 AND state='processing'",
      [
        "Could not read the file. Use an unlocked PDF of up to 10 pages or a clear JPEG or PNG up to 24 MP.",
        job.id,
        job.attempts,
      ],
    );
    console.warn(JSON.stringify({ event: "conversion_failed", job: job.id }));
    return;
  }
  await complete(job, result);
}
async function maintain() {
  await pool.query("DELETE FROM sessions WHERE expires<=now()");
  await pool.query(
    "DELETE FROM worker_health WHERE seen<now()-interval '1 day'",
  );
}
async function main() {
  await heartbeat();
  const pulse = setInterval(
    () => heartbeat().catch(() => console.error("Heartbeat failed")),
    10000,
  );
  const cleanup = setInterval(
    () => maintain().catch(() => console.error("Maintenance failed")),
    3600000,
  );
  try {
    while (!stop) {
      try {
        const job = await claim();
        if (job) await processOne(job);
        else await wait(650);
      } catch (e) {
        console.error(
          "Job transaction failed",
          e instanceof Error ? e.name : "unknown",
        );
        await wait(3000);
      }
    }
  } finally {
    clearInterval(pulse);
    clearInterval(cleanup);
    await pool.query("DELETE FROM worker_health WHERE id=$1", [instance]);
    await pool.end();
  }
}
main().catch(() => {
  console.error("Worker stopped. Check database and migrations.");
  process.exitCode = 1;
});
