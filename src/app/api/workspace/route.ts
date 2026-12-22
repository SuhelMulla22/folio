import { needsScanReview, scanReviewMessage } from "@/lib/gst";
import { isDeepStrictEqual } from "node:util";
import { db } from "@/db";
import { clients, events, files, invoices } from "@/db/schema";
import {
  allowed,
  identity,
  seed,
  sign,
  UserError,
  type Actor,
} from "@/lib/workspace";
import { and, eq, sql, inArray, or } from "drizzle-orm";
import { gstError, schema, draftSchema, sameBill, validate } from "@/lib/gst";
import { preview } from "@/lib/extract";
import { csv, tally } from "@/lib/export";
import { ZodError } from "zod";
import { inbox } from "@/lib/inbox";
import { financialYear } from "@/lib/period";
import { manage, team } from "@/lib/staff";
import { enqueue, jobResult, resolveJob } from "@/lib/jobs";
const defaultYear = () =>
  process.env.SEED_SAMPLES === "true" ? 2026 : financialYear();
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function requireThat(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new UserError(msg);
}
function error(e: unknown) {
  if (e instanceof SyntaxError)
    return json({ error: "Invalid JSON request." }, 400);
  if (e instanceof UserError) return json({ error: e.message }, 400);
  if (e instanceof ZodError)
    return json(
      {
        error:
          "Invalid fields. Use positive amounts with at most two decimals and check text lengths.",
      },
      400,
    );
  console.error("Workspace failure", e instanceof Error ? e.name : "unknown");
  return json(
    { error: "Operation failed. Check the database and try again." },
    500,
  );
}
async function scope(req: Request, user: Actor) {
  const q = new URL(req.url).searchParams;
  const list = await allowed(user);
  const client = q.get("client")
    ? list.find((c) => c.id === Number(q.get("client")))
    : list[0];
  const year = Number(q.get("year") || defaultYear());
  requireThat(
    client && Number.isInteger(year) && year >= 2000 && year <= 2100,
    "Client or year unavailable.",
  );
  const where = and(eq(invoices.client, client.id), eq(invoices.year, year));
  return {
    where,
    client,
    list,
    year,
    q,
    log: { actor: user.name + " (" + user.id + ")", client: client.id, year },
  };
}
export async function GET(req: Request) {
  try {
    const user = await identity();
    if (!user) return json({ login: true });
    await seed();
    if (new URL(req.url).searchParams.has("team"))
      return json(await team(user));
    const base = {
      name: user.name,
      username: user.id,
      admin: user.access.includes("*"),
      demo: process.env.SEED_SAMPLES === "true",
      year: defaultYear(),
    };
    if (!(await allowed(user)).length)
      return json({
        ...base,
        list: [],
        rows: [],
        history: [],
        stats: [],
        jobs: [],
        total: 0,
      });
    const { client, list, year, where, q } = await scope(req, user);
    if (q.has("job")) {
      const id = Number(q.get("job"));
      requireThat(Number.isSafeInteger(id) && id > 0, "Invalid upload.");
      return json(await jobResult(client.id, year, id));
    }
    if (q.has("doc")) {
      requireThat(
        /^[1-9]\d{0,8}$/.test(q.get("doc") || ""),
        "Invalid document.",
      );
      if (q.has("preview"))
        requireThat(
          /^([1-9]|10)$/.test(q.get("preview") || ""),
          "Invalid page.",
        );
      const [doc] = await db
        .select({ file: files })
        .from(invoices)
        .innerJoin(files, eq(files.id, invoices.document))
        .where(and(where, eq(invoices.id, Number(q.get("doc")))));
      requireThat(doc, "Document unavailable.");
      if (q.has("preview") && doc.file.mime === "application/pdf") {
        const { png, pages } = await preview(
          Buffer.from(doc.file.content, "base64"),
          Number(q.get("preview")),
        ).catch(() => {
          throw new UserError("Page unavailable.");
        });
        return new Response(new Uint8Array(png), {
          headers: {
            "Cache-Control": "private,no-store",
            "Content-Type": "image/png",
            "X-Pages": String(pages),
          },
        });
      }
      return new Response(Buffer.from(doc.file.content, "base64"), {
        headers: {
          "Content-Type": doc.file.mime,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private,no-store",
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "Content-Disposition": `attachment; filename="${doc.file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
        },
      });
    }
    return json({
      ...base,
      client,
      list,
      year,
      ...(await inbox(client.id, year, q)),
    });
  } catch (e) {
    return error(e);
  }
}
export async function POST(req: Request) {
  try {
    requireThat(req.headers.get("X-Folio") === "1", "Invalid request.");
    requireThat(
      req.headers.has("content-length") &&
        Number(req.headers.get("content-length")) < 11 * 1024 * 1024,
      "Supply a content length and limit each file to 10 MiB.",
    );
    const multi = req.headers
      .get("content-type")
      ?.startsWith("multipart/form-data");
    requireThat(
      !req.headers.get("sec-fetch-site") ||
        ["same-origin", "none"].includes(req.headers.get("sec-fetch-site")!),
      "Cross-site request denied.",
    );
    if (!multi)
      requireThat(
        req.headers.get("content-type")?.startsWith("application/json") &&
          Number(req.headers.get("content-length")) <= 512 * 1024,
        "Use JSON up to 512 KiB.",
      );
    const input = multi ? { action: "upload" } : await req.json();
    requireThat(
      input && typeof input === "object" && !Array.isArray(input),
      "Invalid request.",
    );
    requireThat(typeof input.action === "string", "Invalid action.");
    const action = input.action;
    if (action === "login") {
      requireThat(
        typeof input.id === "string" && typeof input.password === "string",
        "Invalid login.",
      );
      await sign(String(input.id), String(input.password));
      return json({ ok: true });
    }
    const user = await identity();
    if (!user) return json({ error: "Sign in again." }, 401);
    if (action === "logout") {
      await sign("", "", true);
      return json({ ok: true });
    }
    if (["password", "member", "enabled", "reset"].includes(action))
      return json(await manage(user, input));
    if (action === "client") {
      requireThat(user.access.includes("*"), "Administrator required.");
      requireThat(
        typeof input.name === "string" && typeof input.gstin === "string",
        "Enter a client name and GSTIN.",
      );
      const name = input.name.trim(),
        gstin = String(input.gstin).trim().toUpperCase();
      requireThat(
        name && name.length <= 80 && !gstError(gstin),
        gstError(gstin) || "Enter a valid client name.",
      );
      const year = Number(
        new URL(req.url).searchParams.get("year") || defaultYear(),
      );
      requireThat(
        Number.isInteger(year) && year >= 2000 && year <= 2100,
        "Invalid financial year.",
      );
      const c = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(clients)
          .values({ name, gstin, owner: user.id })
          .onConflictDoNothing()
          .returning();
        requireThat(created, "A client with this GSTIN already exists.");
        await tx.insert(events).values({
          client: created.id,
          year,
          actor: user.id,
          action: "Client created",
          detail: name,
        });
        return created;
      });
      return json(c);
    }
    const { where, year, client, log } = await scope(req, user);
    if (action === "retry" || action === "discard") {
      await resolveJob(log, input.id, action === "retry");
      return json({ ok: true });
    }
    if (action === "export") {
      const { format, month, ids } = input;
      requireThat(
        ["csv", "xml", "register"].includes(format) &&
          Array.isArray(ids) &&
          ids.length <= 5000 &&
          ids.every(
            (id: number) =>
              Number.isSafeInteger(id) && id > 0 && id <= 2147483647,
          ),
        "Invalid export.",
      );
      if (format === "register" || month)
        requireThat(
          typeof month === "string" &&
            /^\d{4}-(0[1-9]|1[012])$/.test(month) &&
            month >= year + "-04" &&
            month < year + 1 + "-04",
          "Select a month within this financial year.",
        );

      const matches = await db
        .select({ id: invoices.id, fields: invoices.fields })
        .from(invoices)
        .where(
          and(
            where,
            eq(invoices.status, "Approved"),
            ids.length ? inArray(invoices.id, ids) : undefined,
            month ? sql`left(fields->>'date',7)=${month}` : undefined,
          ),
        )
        .orderBy(invoices.id)
        .limit(5001);
      requireThat(
        matches.length <= 5000,
        "Limit the export to 5,000 invoices using a month or selection.",
      );
      const list = matches.map((r) => schema.parse(r.fields));
      requireThat(list.length, "No approved invoices match this export.");
      if (
        input.expectedCount !== undefined ||
        input.expectedPaise !== undefined
      ) {
        requireThat(
          input.expectedCount === list.length &&
            input.expectedPaise ===
              list.reduce((sum, row) => sum + Math.round(row.total * 100), 0),
          "The approved count or total changed. Refresh the inbox and review the export again.",
        );
      }
      await db.insert(events).values({
        ...log,
        action: "Exported " + format,
        detail: `${list.length} approved invoices ${month || ""} · IDs ${matches.map((r) => r.id).join(", ")}`,
      });
      return new Response(
        format === "xml" ? tally(list) : csv(list, format === "register"),
        {
          headers: {
            "Content-Type": format === "xml" ? "application/xml" : "text/csv",
            "Cache-Control": "no-store",
          },
        },
      );
    }

    if (multi) {
      const form = await req.formData().catch(() => {
        throw new UserError("Invalid file upload.");
      });
      const file = form.get("file");
      requireThat(
        form.getAll("file").length === 1,
        "Send one file per request.",
      );
      requireThat(
        file instanceof File && file.size <= 10485760 && file.size,
        "Choose a non-empty file up to 10 MiB.",
      );
      return json(await enqueue(log, user.id, file), 202);
    }
    requireThat(
      Number.isSafeInteger(input.id) &&
        input.id > 0 &&
        input.id <= 2147483647 &&
        ["approve", "save", "reject", "reopen"].includes(action),
      "Invoice unavailable.",
    );
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(${client.id}::int,${year}::int)`,
      );
      const [old] = await tx
        .select()
        .from(invoices)
        .where(and(where, eq(invoices.id, input.id)));
      requireThat(old, "Invoice unavailable.");
      requireThat(
        input.version === old.version,
        "Another reviewer changed this invoice. Reload before editing.",
      );
      requireThat(
        (action === "reopen") === ["Rejected", "Approved"].includes(old.status),
        "Only approved or rejected invoices can be reopened. Reopen before editing.",
      );
      const fields = draftSchema.parse(
        action === "reject" || action === "reopen" ? old?.fields : input.fields,
      );
      // Only fetch the two identities affected by an edit. Scope and lock are shared with the worker.
      const identityMatch = (f: typeof fields) =>
        f.gstin.trim() && f.number.trim()
          ? sql`upper(trim(fields->>'gstin'))=${f.gstin.trim().toUpperCase()} AND upper(trim(fields->>'number'))=${f.number.trim().toUpperCase()}`
          : undefined;
      const rows = await tx
        .select()
        .from(invoices)
        .where(
          and(
            where,
            or(
              eq(invoices.id, old.id),
              identityMatch(old.fields),
              identityMatch(fields),
            ),
          ),
        );
      const duplicate = rows.some(
        (r) =>
          r.id !== old.id &&
          r.status !== "Rejected" &&
          sameBill(r.fields, fields) &&
          (r.status === "Approved" || r.id < old.id),
      );
      const errors = validate(fields, client.gstin, year, duplicate);
      const scan = needsScanReview(old.method);
      if (action === "approve") {
        requireThat(!scan || input.scanChecked === true, scanReviewMessage);
        requireThat(!errors.length, errors.join(" "));
      } else if (scan && action !== "reject") errors.push(scanReviewMessage);
      const status =
        action === "reject"
          ? "Rejected"
          : action === "approve"
            ? "Approved"
            : errors.length
              ? "Needs review"
              : "Ready";
      const invoiceId = old.id;
      await tx
        .update(invoices)
        .set({ fields, status, errors, version: old.version + 1 })
        .where(and(where, eq(invoices.id, old.id)));
      {
        const updated = rows.map((r) =>
          r.id === old.id ? { ...r, fields, status } : r,
        );
        for (const item of updated) {
          if (
            item.id === old.id ||
            ["Approved", "Rejected"].includes(item.status) ||
            (!sameBill(item.fields, old.fields) &&
              !sameBill(item.fields, fields))
          )
            continue;
          const repeated = updated.some(
            (r) =>
              r.id !== item.id &&
              r.status !== "Rejected" &&
              (r.status === "Approved" || r.id < item.id) &&
              sameBill(r.fields, item.fields),
          );
          const checks = validate(item.fields, client.gstin, year, repeated);
          if (needsScanReview(item.method)) checks.push(scanReviewMessage);
          if (JSON.stringify(checks) !== JSON.stringify(item.errors))
            await tx
              .update(invoices)
              .set({
                errors: checks,
                version: item.version + 1,
                status: checks.length ? "Needs review" : "Ready",
              })
              .where(and(where, eq(invoices.id, item.id)));
        }
      }
      const changes = (Object.keys(fields) as (keyof typeof fields)[])
        .filter((k) => !isDeepStrictEqual(old.fields[k], fields[k]))
        .map(
          (k) =>
            `${k}: ${JSON.stringify(old.fields[k])} → ${JSON.stringify(fields[k])}`,
        );
      await tx.insert(events).values({
        ...log,
        action:
          action === "save"
            ? "Edited"
            : action === "reopen"
              ? "Reopened"
              : status,
        detail: [
          "#" + invoiceId,
          fields.number || "Missing reference",
          ...(scan && action === "approve"
            ? ["Reviewer confirmed scan against original"]
            : []),
          ...changes,
        ].join(" · "),
      });
      return json({ id: invoiceId, status, errors });
    });
  } catch (e) {
    return error(e);
  }
}
