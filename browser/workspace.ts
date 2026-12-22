import {
  draftSchema,
  schema,
  gstError,
  sameBill,
  validate,
  needsScanReview,
  scanReviewMessage,
  type Draft,
} from "../src/lib/gst";
import { csv, tally } from "../src/lib/export";
import { extractLocal, preview } from "./documents";

export const browserOnly = true;
type Scope = { client: number; year: number };
type Row = Scope & {
  id: number;
  fields: Draft;
  method: string;
  filename: string;
  source: string;
  errors: string[];
  status: string;
  version: number;
};
type Client = { id: number; name: string; gstin: string };
type Entry = Scope & {
  id: number;
  action: string;
  actor: string;
  detail: string;
  created: string;
};
const list: Client[] = [],
  rows: Row[] = [],
  history: Entry[] = [];
const json = (body: unknown, status = 200) => Response.json(body, { status });
const inScope = (s: Scope, r: Scope) =>
  s.client === r.client && s.year === r.year;
const log = (scope: Scope, action: string, detail: string) =>
  history.unshift({
    client: scope.client,
    year: scope.year,
    id: history.length + 1,
    action,
    detail,
    actor: "Browser session",
    created: new Date().toISOString(),
  });
const clients = ["Acme Industries", "Horizon Foods", "Nexa Retail"];
let localBytes = 0;
function checks(row: Row) {
  const duplicate = rows.some(
    (r) =>
      inScope(row, r) &&
      row.id !== r.id &&
      r.status !== "Rejected" &&
      (r.status === "Approved" || r.id < row.id) &&
      sameBill(row.fields, r.fields),
  );
  const errors = validate(
    row.fields,
    list[row.client - 1].gstin,
    row.year,
    duplicate,
  );
  if (needsScanReview(row.method)) errors.push(scanReviewMessage);
  return errors;
}
function recompute(row: Row) {
  row.errors = checks(row);
  row.status = row.errors.length ? "Needs review" : "Ready";
}
async function start() {
  const response = await fetch("./samples.json");
  if (!response.ok)
    throw Error("Sample files unavailable. Reload to try again.");
  const samples: {
    file: string;
    buyer: string;
    client: number;
    fields: Draft;
    method: string;
  }[] = await response.json();
  for (const s of samples) {
    const client = s.client + 1;
    if (!list[s.client])
      list[s.client] = { name: clients[s.client], id: client, gstin: s.buyer };
    const row: Row = {
      client,
      year: 2026,
      id: rows.length + 1,
      fields: draftSchema.parse(s.fields),
      method: s.method,
      filename: s.file,
      source: "./samples/" + encodeURIComponent(s.file),
      version: 1,
      status: "Ready",
      errors: [],
    };
    recompute(row);
    if (!row.errors.length && row.id % 4 !== 3) row.status = "Approved";
    rows.push(row);
  }
  for (const c of list)
    log(
      { client: c.id, year: 2026 },
      "Sample import",
      "Synthetic invoices and example approvals",
    );
}
let ready: Promise<void> | undefined;
const params = (url: string) => new URL(url, location.origin).searchParams;
function findDoc(q: URLSearchParams) {
  return rows.find(
    (r) =>
      r.id === Number(q.get("doc")) &&
      r.client === Number(q.get("client")) &&
      r.year === Number(q.get("year")),
  );
}
export const originalUrl = (url: string) => findDoc(params(url))?.source || "";
function inbox(scope: Scope, q: URLSearchParams) {
  const client = list[scope.client - 1];
  const scoped = rows.filter((r) => inScope(scope, r));
  const stats = new Map<
    string,
    { month: string; status: string; n: number; value: number }
  >();
  for (const r of scoped) {
    const month = r.fields.date.slice(0, 7),
      key = r.status + month;
    const group = stats.get(key) ?? { month, status: r.status, n: 0, value: 0 };
    group.n++;
    group.value += r.fields.total || 0;
    stats.set(key, group);
  }
  const query = q.get("search")?.trim().toLowerCase() ?? "";
  const selected = scoped.filter(
    ({ status, fields: f }) =>
      (!q.get("status") || q.get("status") === status) &&
      f.date.startsWith(q.get("month") || "") &&
      [f.supplier, f.gstin, f.number].join(" ").toLowerCase().includes(query),
  );
  const sort = q.get("sort"),
    sign = q.get("direction") === "desc" ? -1 : 1;
  selected.sort((a, b) => {
    if (sort === "total")
      return sign * ((a.fields.total ?? 0) - (b.fields.total ?? 0));
    if (sort === "date" || sort === "supplier" || sort === "number")
      return sign * a.fields[sort].localeCompare(b.fields[sort]);
    return (
      (a.method.startsWith("Upload") ? -a.id : a.id) -
      (b.method.startsWith("Upload") ? -b.id : b.id)
    );
  });
  const events = history.filter((e) => inScope(scope, e));
  const audit = q.get("tab") === "audit";
  const offset = Number(q.get("page") || 0) * 10;
  return json({
    name: "Local session",
    admin: true,
    login: false,
    demo: false,
    list,
    client,
    year: scope.year,
    stats: Array.from(stats.values()),
    rows: selected.slice(offset, offset + 10),
    history: events.slice(offset, offset + 10),
    jobs: [],
    total: audit ? events.length : selected.length,
  });
}
async function addFile(scope: Scope, file: File) {
  if (!file.size || file.size > 10485760 || localBytes + file.size > 52428800)
    throw Error(
      "Use files up to 10 MiB, with at most 50 MiB in one browser session.",
    );
  const header = Array.from(
    new Uint8Array(await file.slice(0, 8).arrayBuffer()),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  const valid =
    (file.type === "application/pdf" &&
      header.startsWith("255044462d") &&
      /\.pdf$/i.test(file.name)) ||
    (file.type === "image/png" &&
      header === "89504e470d0a1a0a" &&
      /\.png$/i.test(file.name)) ||
    (file.type === "image/jpeg" &&
      header.startsWith("ffd8ff") &&
      /\.jpe?g$/i.test(file.name));
  if (!valid)
    throw Error("Choose a PDF, JPEG or PNG with the matching extension.");
  const extracted = await extractLocal(file).catch(() => {
    throw Error(
      "Could not read the file. Try a clear scan or an unlocked PDF of up to ten pages.",
    );
  });
  const row: Row = {
    ...scope,
    ...extracted,
    source: URL.createObjectURL(file),
    filename: file.name,
    id: rows.length + 1,
    version: 1,
    status: "Ready",
    errors: [],
  };
  recompute(row);
  rows.unshift(row);
  localBytes += file.size;
  log(scope, "Opened", "#" + row.id + " · " + file.name);
  return json({ id: row.id });
}
function mutate(scope: Scope, body: string) {
  const input = JSON.parse(body);
  const { action } = input;
  if (action === "client") {
    const gstin = String(input.gstin).trim().toUpperCase(),
      name = String(input.name).trim();
    if (!name || gstError(gstin))
      throw Error(gstError(gstin) || "Enter a client name.");
    if (list.some((c) => c.gstin === gstin))
      throw Error("This GSTIN is already in your client list.");
    const client = { id: list.length + 1, name, gstin };
    list.push(client);
    log({ ...scope, client: client.id }, "Client created", name);
    return json(client);
  }
  const scoped = rows.filter((r) => inScope(scope, r));
  if (action === "export") {
    const invoices = scoped
      .filter(
        (r) =>
          r.status === "Approved" &&
          (!input.ids.length || input.ids.includes(r.id)) &&
          r.fields.date.startsWith(input.month || ""),
      )
      .map((r) => schema.parse(r.fields));
    if (
      !invoices.length ||
      invoices.length !== input.expectedCount ||
      invoices.reduce((sum, r) => sum + Math.round(r.total * 100), 0) !==
        input.expectedPaise
    )
      throw Error("Check the approved count and total before exporting.");
    const xml = input.format === "xml";
    log(
      scope,
      "Exported " + input.format,
      invoices.length + " approved purchases",
    );
    return new Response(
      xml ? tally(invoices) : csv(invoices, input.format === "register"),
      { headers: { "Content-Type": xml ? "application/xml" : "text/csv" } },
    );
  }
  const row = scoped.find((r) => r.id === input.id);
  if (!row || row.version !== input.version)
    throw Error("Close the review and open the latest version.");
  if ((action === "reopen") !== ["Approved", "Rejected"].includes(row.status))
    throw Error("Check the invoice status.");
  const fields = ["save", "approve"].includes(action)
    ? draftSchema.parse(input.fields)
    : row.fields;
  const candidate = { ...row, fields };
  recompute(candidate);
  if (action === "approve") {
    if (input.scanChecked)
      candidate.errors = candidate.errors.filter(
        (e) => e !== scanReviewMessage,
      );
    if (candidate.errors.length) throw Error(candidate.errors.join(" "));
    candidate.status = "Approved";
  } else if (action === "reject") candidate.status = "Rejected";
  const detail = (Object.keys(fields) as (keyof Draft)[])
    .filter((k) => JSON.stringify(row.fields[k]) !== JSON.stringify(fields[k]))
    .map(
      (k) =>
        k +
        " · " +
        JSON.stringify(row.fields[k]) +
        " → " +
        JSON.stringify(fields[k]),
    );
  Object.assign(row, candidate);
  row.version++;
  for (const r of scoped)
    if (r !== row && !["Approved", "Rejected"].includes(r.status)) recompute(r);
  log(
    scope,
    action === "save"
      ? "Edited"
      : action === "reopen"
        ? "Reopened"
        : row.status,
    ["#" + row.id, fields.number, ...detail].join(" · "),
  );
  return json({ status: row.status });
}
export async function workspaceRequest(url: string, init?: RequestInit) {
  try {
    ready ??= start();
    await ready;
    const q = params(url);
    const scope = {
      client: Number(q.get("client") || 1),
      year: Number(q.get("year") || 2026),
    };
    if (q.has("doc")) {
      const row = findDoc(q);
      if (!row) throw Error("Document unavailable.");
      const res = await fetch(row.source);
      if (!res.ok) throw Error("Document unavailable.");
      return await preview(await res.blob(), Number(q.get("preview") || 1));
    }
    if (init?.body instanceof FormData)
      return await addFile(scope, init.body.get("file") as File);
    if (typeof init?.body === "string") return mutate(scope, init.body);
    return inbox(scope, q);
  } catch (e) {
    return json(
      {
        error:
          e instanceof Error
            ? e.message
            : "Please check the selected file and try again.",
      },
      400,
    );
  }
}
