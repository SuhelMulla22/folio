import { pool } from "@/db";
import { UserError } from "./workspace";
type Scope = { client: number; year: number; actor: string };
export async function enqueue(scope: Scope, owner: string, file: File) {
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    await tx.query("SELECT pg_advisory_xact_lock(732114,$1)", [scope.client]);
    const pending = await tx.query(
      "SELECT count(*) AS n FROM jobs WHERE client=$1 AND state<>'done'",
      [scope.client],
    );
    if (Number(pending.rows[0].n) >= 200)
      throw new UserError(
        "This client has 200 unfinished files. Wait or clear failed files.",
      );
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime =
      bytes.subarray(0, 5).toString() === "%PDF-"
        ? "application/pdf"
        : bytes.subarray(0, 3).toString("hex") === "ffd8ff"
          ? "image/jpeg"
          : bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
            ? "image/png"
            : "";
    if (
      !mime ||
      !(
        mime === "application/pdf"
          ? /\.pdf$/i
          : mime === "image/jpeg"
            ? /\.jpe?g$/i
            : /\.png$/i
      ).test(file.name) ||
      (file.type && file.type !== mime)
    )
      throw new UserError(
        "Choose a PDF, PNG or JPEG with matching file type and extension.",
      );
    const {
      rows: [doc],
    } = await tx.query(
      "INSERT INTO documents(name,mime,content) VALUES($1,$2,$3) RETURNING id",
      [file.name.slice(-200), mime, bytes.toString("base64")],
    );
    const {
      rows: [job],
    } = await tx.query(
      "INSERT INTO jobs(client,year,actor,submitted_by,document) VALUES($1,$2,$3,$4,$5) RETURNING id,state",
      [scope.client, scope.year, scope.actor, owner, doc.id],
    );
    await tx.query("COMMIT");
    return job;
  } catch (e) {
    await tx.query("ROLLBACK");
    throw e;
  } finally {
    tx.release();
  }
}
export async function queue(client: number, year: number) {
  const jobs = await pool.query(
    "SELECT j.id,d.name,j.state,j.error,j.created,j.attempts FROM jobs j JOIN documents d ON d.id=j.document WHERE j.client=$1 AND j.year=$2 AND j.state<>'done' ORDER BY j.id",
    [client, year],
  );
  return jobs.rows;
}
export async function jobResult(client: number, year: number, id: number) {
  const {
    rows: [job],
  } = await pool.query(
    "SELECT j.id,j.state,j.error,j.invoice,i.status,i.errors FROM jobs j LEFT JOIN invoices i ON j.invoice=i.id AND i.client=j.client AND i.year=j.year WHERE j.client=$1 AND j.year=$2 AND j.id=$3",
    [client, year, id],
  );
  if (!job) throw new UserError("Upload unavailable.");
  return job;
}
export async function resolveJob(
  { client, year, actor }: Scope,
  id: number,
  retry: boolean,
) {
  if (!Number.isSafeInteger(id)) throw new UserError("Invalid upload.");
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const args = [client, year, id];
    const result = await tx.query(
      (retry
        ? "UPDATE jobs SET attempts=0,state='queued',error=null"
        : "DELETE FROM jobs") +
        " WHERE client=$1 AND year=$2 AND id=$3 AND state='failed' RETURNING document",
      args,
    );
    if (!result.rowCount)
      throw new UserError("Only failed uploads can be retried or removed.");
    if (!retry)
      await tx.query("DELETE FROM documents WHERE id=$1", [
        result.rows[0].document,
      ]);
    await tx.query(
      "INSERT INTO events(client,year,actor,action,detail) VALUES($1,$2,$3,$4,$5)",
      [
        client,
        year,
        actor,
        retry ? "Upload retried" : "Failed file removed",
        "Upload #" + id,
      ],
    );
    await tx.query("COMMIT");
  } catch (e) {
    await tx.query("ROLLBACK");
    throw e;
  } finally {
    tx.release();
  }
}
