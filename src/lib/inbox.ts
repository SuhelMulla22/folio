import {
  getTableColumns,
  and,
  asc,
  desc,
  eq,
  sql,
  count,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import { invoices, events, files } from "@/db/schema";
import { UserError } from "./workspace";
import { queue } from "./jobs";

const columns = {
  supplier: sql`lower(fields->>'supplier')`,
  number: sql`lower(fields->>'number')`,
  date: sql`fields->>'date'`,
  total: sql`(fields->>'total')::numeric`,
};
export async function inbox(client: number, year: number, q: URLSearchParams) {
  const scope = and(eq(invoices.client, client), eq(invoices.year, year));
  const filters: (SQL | undefined)[] = [scope];
  const limit = Number(q.get("limit") ?? 200),
    page = Number(q.get("page") ?? 0);
  const search = q.get("search")?.trim(),
    status = q.get("status"),
    month = q.get("month");
  if (
    !Number.isInteger(page) ||
    page < 0 ||
    page > 1000000 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 200 ||
    (search?.length ?? 0) > 140
  )
    throw new UserError("Invalid pagination or search.");
  if (status) filters.push(eq(invoices.status, status));
  if (month) filters.push(sql`left(fields->>'date',7)=${month}`);
  if (search)
    filters.push(
      sql`strpos(lower(concat_ws(' ',fields->>'supplier',fields->>'gstin',fields->>'number')),lower(${search}))>0`,
    );
  const sort = q.get("sort") || "";
  const by = Object.hasOwn(columns, sort)
    ? (q.get("direction") === "desc" ? desc : asc)(
        columns[sort as keyof typeof columns],
      )
    : sql`CASE WHEN method LIKE 'Upload%' THEN -invoices.id ELSE invoices.id END`;
  const where = and(...filters);
  const historyScope = and(eq(events.client, client), eq(events.year, year));
  const audit = q.get("tab") === "audit";
  const [rows, history, counts, stats, jobs] = await Promise.all([
    db
      .select({ ...getTableColumns(invoices), filename: files.name })
      .from(invoices)
      .innerJoin(files, eq(invoices.document, files.id))
      .where(where)
      .orderBy(by, desc(invoices.id))
      .limit(limit)
      .offset(audit ? 0 : page * limit),
    db
      .select()
      .from(events)
      .where(historyScope)
      .orderBy(desc(events.id))
      .limit(audit ? limit : 30)
      .offset(audit ? page * limit : 0),
    audit
      ? db.select({ total: count() }).from(events).where(historyScope)
      : db.select({ total: count() }).from(invoices).where(where),
    db
      .select({
        status: invoices.status,
        month: sql<string>`left(fields->>'date',7)`,
        n: count(),
        value: sql<string>`coalesce(sum((fields->>'total')::numeric),0)`,
      })
      .from(invoices)
      .where(scope)
      .groupBy(invoices.status, sql`left(fields->>'date',7)`),
    queue(client, year),
  ]);
  return { rows, history, total: counts[0].total, stats, jobs };
}
