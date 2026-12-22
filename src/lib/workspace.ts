import { db } from "@/db";
import { clients, events, files, invoices, sessions } from "@/db/schema";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "crypto";
import { readFile } from "fs/promises";
import { draftSchema, sameBill, validate, type Draft } from "./gst";
export class UserError extends Error {}
import { pool } from "@/db";
import { promisify } from "node:util";
import { z } from "zod";
const derive = promisify(scrypt);
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const staffId = z.string().regex(/^[a-z][a-z0-9_-]{1,30}$/);
type Staff = {
  id: string;
  name: string;
  access: string[];
  hash: string;
  enabled: boolean;
  attempts: number;
};
export async function verify(id: string, password: string) {
  if (!staffId.safeParse(id).success || !password || password.length > 256)
    throw new UserError("Invalid login.");
  const {
    rows: [person],
  } = await pool.query<Staff>(
    `UPDATE staff SET
  attempts=case when window_end>now() then least(attempts+1,9) else 1 end,
  window_end=case when window_end>now() then window_end else now()+interval '1 minute' end
  WHERE id=$1 AND enabled RETURNING id,name,access,hash,enabled,attempts`,
    [id],
  );
  if (person?.attempts > 8)
    throw new UserError("Too many attempts. Try again in one minute.");
  const [salt, hash] = person?.hash.split(":") ?? [
    "0".repeat(32),
    "0".repeat(128),
  ];
  const candidate = (await derive(password, salt, 64)) as Buffer;
  if (!timingSafeEqual(candidate, Buffer.from(hash, "hex")) || !person)
    throw new UserError("Invalid login.");
  await pool.query("UPDATE staff SET attempts=0 WHERE id=$1 AND hash=$2", [
    id,
    person.hash,
  ]);
  return person;
}
export async function newHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return (
    salt + ":" + ((await derive(password, salt, 64)) as Buffer).toString("hex")
  );
}
export async function sign(id: string, password: string, logout = false) {
  const jar = await cookies();
  const token = jar.get("folio")?.value;
  const opts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.SECURE_COOKIE === "true",
    path: "/",
  };
  if (logout) {
    if (token)
      await db.delete(sessions).where(eq(sessions.token, digest(token)));
    jar.set("folio", "", { ...opts, maxAge: 0 });
    return;
  }
  const person = await verify(id, password);
  if (token) await db.delete(sessions).where(eq(sessions.token, digest(token)));
  const key = randomBytes(32).toString("hex");
  await db.insert(sessions).values({
    token: digest(key),
    credential: digest(person.hash),
    actor: id,
    expires: new Date(Date.now() + 28800000),
  });
  jar.set("folio", key, { ...opts, maxAge: 28800 });
}
export async function identity() {
  const token = (await cookies()).get("folio")?.value;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(eq(sessions.token, digest(token)), gt(sessions.expires, new Date())),
    );
  if (!session) return null;
  const {
    rows: [person],
  } = await pool.query<Staff>(
    "SELECT id,name,access,hash FROM staff WHERE id=$1 AND enabled",
    [session.actor],
  );
  if (!person) return null;
  if (session.credential !== digest(person.hash)) return null;
  return { name: person.name, access: person.access, id: session.actor };
}
export type Actor = NonNullable<Awaited<ReturnType<typeof identity>>>;
export async function allowed(user: Actor) {
  return db
    .select()
    .from(clients)
    .where(
      user.access.includes("*")
        ? undefined
        : inArray(clients.gstin, user.access),
    )
    .orderBy(clients.id);
}
export async function seed() {
  if (
    process.env.SEED_SAMPLES !== "true" ||
    (await db.select().from(clients).limit(1)).length
  )
    return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(732112)`);
    if ((await tx.select().from(clients).limit(1)).length) return;
    const rows: {
      client: number;
      file: string;
      buyer: string;
      year: number;
      sha256: string;
      fields: Draft;
      problems: string[];
      method: string;
    }[] = JSON.parse(await readFile("data/manifest.json", "utf8"));
    if (rows.length !== 150 || new Set(rows.map((r) => r.file)).size !== 150)
      throw Error("Incomplete samples");
    for (const [idx, name] of [
      "Acme Industries",
      "Horizon Foods",
      "Nexa Retail",
    ].entries()) {
      const list = rows.filter((r) => r.client === idx);
      const [client] = await tx
        .insert(clients)
        .values({ owner: "system", name, gstin: list[0].buyer })
        .returning();
      const seen: Draft[] = [];
      for (const [i, r] of list.entries()) {
        if (
          !/^[\w.-]+\.(pdf|jpg)$/.test(r.file) ||
          r.year !== 2026 ||
          r.buyer !== client.gstin
        )
          throw Error("Invalid sample");
        const bytes = await readFile("data/samples/" + r.file);
        if (createHash("sha256").update(bytes).digest("hex") !== r.sha256)
          throw Error("Sample digest mismatch");
        const fields = draftSchema.parse(r.fields);
        const problems = validate(
          fields,
          client.gstin,
          r.year,
          seen.some((f) => sameBill(f, fields)),
        );
        seen.push(fields);
        const [doc] = await tx
          .insert(files)
          .values({
            name: r.file,
            mime: r.file.endsWith("pdf") ? "application/pdf" : "image/jpeg",
            content: bytes.toString("base64"),
          })
          .returning({ id: files.id });
        const status = problems.length
          ? "Needs review"
          : i % 4 === 2
            ? "Ready"
            : "Approved";
        await tx.insert(invoices).values({
          client: client.id,
          year: 2026,
          fields,
          document: doc.id,
          errors: problems,
          status,
          method: r.method,
          created: new Date(Date.UTC(2026, 11, 18, 9, -i * 60 * 24)),
        });
      }
      await tx.insert(events).values({
        client: client.id,
        year: 2026,
        actor: "System",
        action: "Sample import",
        detail: `${list.length} synthetic invoices loaded, including example approvals.`,
      });
    }
  });
}
