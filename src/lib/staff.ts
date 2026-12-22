import { z } from "zod";
import { randomBytes } from "node:crypto";
import { pool } from "@/db";
import { UserError, verify, newHash, staffId, type Actor } from "./workspace";

export async function team(user: Actor) {
  if (!user.access.includes("*"))
    throw new UserError("Administrator required.");
  const people = await pool.query(
    "SELECT id,name,access,enabled FROM staff ORDER BY id",
  );
  const events = await pool.query(
    "SELECT actor,subject,action,created FROM staff_events ORDER BY id DESC LIMIT 25",
  );
  return { people: people.rows, events: events.rows };
}
const change = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("password"),
    current: z.string().max(256),
    password: z.string().min(14).max(256),
  }),
  z.object({
    action: z.literal("member"),
    create: z.boolean(),
    id: staffId,
    name: z.string().trim().min(1).max(80),
    access: z.array(z.string().length(15)).min(1).max(500),
  }),
  z.object({ action: z.literal("reset"), id: staffId }),
  z.object({ action: z.literal("enabled"), id: staffId, enabled: z.boolean() }),
]);
export async function manage(user: Actor, body: unknown) {
  const input = change.safeParse(body);
  if (!input.success)
    throw new UserError(
      "Check the username, display name, client assignments and password length.",
    );
  const op = input.data;
  const self = op.action === "password";
  if (!self && !user.access.includes("*"))
    throw new UserError("Administrator required.");
  const id = self ? user.id : op.id;
  if (!self && id === user.id)
    throw new UserError("Use your own password settings.");
  const previous = self ? await verify(id, op.current) : null;
  if (self && op.password === op.current)
    throw new UserError("Choose a different password.");
  const password = self ? op.password : randomBytes(18).toString("base64url");
  const hash =
    op.action === "enabled" || (op.action === "member" && !op.create)
      ? null
      : await newHash(password);
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const {
      rows: [existing],
    } = await tx.query("SELECT access,hash FROM staff WHERE id=$1 FOR UPDATE", [
      id,
    ]);
    if (!self && existing?.access.includes("*"))
      throw new UserError("Administrator access is protected.");
    if (!existing && op.action !== "member")
      throw new UserError("Staff member unavailable.");
    let detail: string,
      issue = false;
    if (op.action === "member") {
      if (op.create && existing)
        throw new UserError(
          "Username already exists. Choose another or edit the existing account.",
        );
      if (!op.create && !existing)
        throw new UserError("Staff member unavailable.");
      const grants = [...new Set(op.access)];
      const count = await tx.query(
        "SELECT id FROM clients WHERE gstin=ANY($1::text[])",
        [grants],
      );
      if (count.rowCount !== grants.length)
        throw new UserError("Select registered clients.");
      if (existing)
        await tx.query(
          "UPDATE staff SET name=$1,access=$2,updated=now() WHERE id=$3",
          [op.name, grants, id],
        );
      else {
        const created = await tx.query(
          "INSERT INTO staff(id,name,access,hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
          [id, op.name, grants, hash],
        );
        if (!created.rowCount) throw new UserError("Username already exists.");
        issue = true;
      }
      detail =
        (existing ? "Changed assignments to " : "Created with access to ") +
        grants.join(", ");
    } else if (op.action === "enabled") {
      await tx.query("UPDATE staff SET enabled=$1,updated=now() WHERE id=$2", [
        op.enabled,
        id,
      ]);
      detail = op.enabled ? "Access restored" : "Access suspended";
    } else {
      if (previous && previous.hash !== existing.hash)
        throw new UserError("Sign in again.");
      await tx.query(
        "UPDATE staff SET hash=$1,attempts=0,updated=now() WHERE id=$2",
        [hash, id],
      );
      detail = self ? "Password changed" : "Password reset";
      issue = !self;
    }
    await tx.query("DELETE FROM sessions WHERE actor=$1", [id]);
    await tx.query(
      "INSERT INTO staff_events(actor,subject,action) VALUES($1,$2,$3)",
      [user.id, id, detail],
    );
    await tx.query("COMMIT");
    return issue ? { password } : { ok: true };
  } catch (e) {
    await tx.query("ROLLBACK");
    throw e;
  } finally {
    tx.release();
  }
}
