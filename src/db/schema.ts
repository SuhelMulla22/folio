import {
  pgTable,
  text,
  serial,
  jsonb,
  integer,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import type { Draft } from "../lib/gst";
export const clients = pgTable("clients", {
  id: serial().primaryKey(),
  name: text().notNull(),
  gstin: text().notNull().unique(),
  owner: text().notNull(),
});
export const files = pgTable("documents", {
  id: serial().primaryKey(),
  name: text().notNull(),
  mime: text().notNull(),
  content: text().notNull(),
});
export const invoices = pgTable(
  "invoices",
  {
    id: serial().primaryKey(),
    client: integer()
      .notNull()
      .references(() => clients.id),
    year: integer().notNull(),
    document: integer()
      .notNull()
      .references(() => files.id),
    fields: jsonb().$type<Draft>().notNull(),
    errors: jsonb().$type<string[]>().notNull(),
    status: text().notNull(),
    method: text().notNull(),
    version: integer().notNull().default(1),
    created: timestamp().defaultNow().notNull(),
  },
  (t) => [index("inbox").on(t.client, t.year)],
);
export const events = pgTable("events", {
  id: serial().primaryKey(),
  client: integer().notNull(),
  year: integer().notNull(),
  actor: text().notNull(),
  action: text().notNull(),
  detail: text().notNull(),
  created: timestamp().defaultNow().notNull(),
});
export const sessions = pgTable("sessions", {
  token: text().primaryKey(),
  actor: text().notNull(),
  credential: text(),
  expires: timestamp().notNull(),
});
