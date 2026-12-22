import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { XMLValidator } from "fast-xml-parser";
import { documentBytes, uniqueNumber } from "../scripts/documents";
import { checkDigit, type Draft } from "../src/lib/gst";
import type { invoices, events } from "../src/db/schema";
type Row = typeof invoices.$inferSelect;
type View = {
  list: { id: number; gstin: string }[];
  rows: Row[];
  history: (typeof events.$inferSelect)[];
  login?: boolean;
};
const base = process.env.TEST_URL || "http://127.0.0.1:3000";
const endpoint = base + "/api/workspace";
const current = "?client=1&year=2026";
let cookie = "";
const get = (q = current) => fetch(endpoint + q, { headers: { cookie } });
const view = async (q = current): Promise<View> => {
  const r = await get(q);
  assert.equal(r.status, 200);
  return r.json();
};
const post = (data: object, q = current) =>
  fetch(endpoint + q, {
    method: "POST",
    headers: { "X-Folio": "1", cookie, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
async function login(id: string, password?: string) {
  assert.ok(
    password,
    "Set TEST_PASSWORD and TEST_ADMIN_PASSWORD for a disposable seeded installation",
  );
  const response = await post({ action: "login", id, password });
  assert.equal(response.status, 200);
  const token = response.headers.get("set-cookie") || "";
  assert.ok(
    /HttpOnly/i.test(token) &&
      /SameSite=lax/i.test(token) &&
      /Max-Age=28800/i.test(token),
  );
  cookie = token.split(";")[0];
}
async function upload(
  bytes: Buffer,
  name: string,
  type = "application/pdf",
  q = current,
) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type }), name);
  return fetch(endpoint + q, {
    method: "POST",
    headers: { cookie, "X-Folio": "1" },
    body: form,
  });
}
async function waitForJob(q: string, id: number) {
  for (let i = 0; i < 180; i++) {
    const r = await get(q + "&job=" + id);
    assert.equal(r.status, 200);
    const job = await r.json();
    if (job.state === "failed" || job.state === "done") return job;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw Error("Worker did not finish upload " + id);
}
async function accepted(r: Response) {
  const queued = await r.json();
  assert.equal(r.status, 202, queued.error);
  const job = await waitForJob(new URL(r.url).search, queued.id);
  assert.equal(job.state, "done", job.error);
  return {
    id: job.invoice as number,
    status: job.status as string,
    errors: job.errors as string[],
  };
}
async function row(id: number) {
  const item = (await view()).rows.find((r) => r.id === id);
  assert.ok(item);
  return item;
}
function edit(r: Row, action: string, fields: Draft = r.fields) {
  return post({ action, version: r.version, id: r.id, fields });
}
test("Production API against a dedicated seeded test database", async (t) => {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
  await t.test("health, authentication and restricted grants", async () => {
    assert.equal((await fetch(base + "/api/health")).status, 200);
    assert.equal((await view()).login, true);
    assert.equal((await post({ action: "approve" })).status, 401);
    assert.equal(
      (await post({ action: "login", id: "accounts", password: "invalid" }))
        .status,
      400,
    );
    await login("accounts", process.env.TEST_PASSWORD);
    const result = await view();
    assert.equal(result.list.length, 1);
    assert.equal(result.list[0].gstin, "27AAACX9800K1Z0");
    assert.ok(result.rows.length >= 120);
    for (const q of [
      "?client=2",
      "?client=2&doc=121",
      "?client=1&doc=121&preview=1",
      "?client=1&doc=121",
      "?client=1&year=2025&doc=1",
    ])
      assert.equal((await get(q)).status, 400, q);
    for (const action of ["approve", "reject", "save", "reopen", "export"])
      for (const format of ["csv", "register", "xml"])
        assert.equal(
          (
            await post(
              { action, format, ids: [], month: "2026-12", id: 121 },
              "?client=2",
            )
          ).status,
          400,
        );
    assert.equal((await post({ action: "client" })).status, 400);
    assert.equal(
      (
        await upload(
          Buffer.from("test"),
          "x.pdf",
          "application/pdf",
          "?client=2",
        )
      ).status,
      400,
    );
    assert.equal((await post({ action: "logout" })).status, 200);
    assert.equal((await view()).login, true);
    await login("admin", process.env.TEST_ADMIN_PASSWORD);
    assert.ok((await view()).list.length >= 3);
    assert.ok((await view("?client=2")).rows.length >= 20);
    assert.ok((await view("?client=3")).rows.length >= 10);
  });
  await t.test(
    "SQL pagination, search, audit scope and invalid limits",
    async () => {
      const first = await view(current + "&limit=2");
      const next = await view(current + "&limit=2&page=1");
      assert.equal(first.rows.length, 2);
      assert.equal(next.rows.length, 2);
      assert(!first.rows.some((a) => next.rows.some((b) => a.id === b.id)));
      const hits = await view(
        current + "&limit=10&search=orb-2070&status=Needs%20review",
      );
      assert.equal(hits.rows.length, 1);
      assert.equal(hits.rows[0].fields.number, "ORB-2070");
      assert.equal((await get(current + "&limit=999999")).status, 400);
      assert.equal((await get(current + "&page=-1")).status, 400);
    },
  );
  const id = uniqueNumber(),
    bytes = await documentBytes(id, "pdf");
  await t.test(
    "empty, malformed, mismatched, oversized and over-page inputs",
    async () => {
      let retried = false;
      const pdf = await PDFDocument.create();
      const malformed = await fetch(endpoint + current, {
        method: "POST",
        headers: {
          cookie,
          "X-Folio": "1",
          "Content-Type": "multipart/form-data",
        },
        body: "incomplete",
      });
      assert.equal(malformed.status, 400);
      for (let i = 0; i < 11; i++) pdf.addPage();
      for (const r of [
        await upload(Buffer.from("%PDF-1.5 broken"), "broken.pdf"),
        await upload(Buffer.from("ffd8ff01", "hex"), "bad.jpg", "image/jpeg"),
        await upload(Buffer.from(await pdf.save()), "long.pdf"),
      ]) {
        assert.equal(r.status, 202);
        const job = await r.json();
        assert.equal(
          (await get("?client=2&year=2026&job=" + job.id)).status,
          400,
        );
        const result = await waitForJob(current, job.id);
        assert.equal(result.state, "failed");
        assert.match(result.error, /Could not read/);
        if (!retried) {
          retried = true;
          assert.equal(
            (await post({ action: "retry", id: job.id }, "?client=2")).status,
            400,
          );
          assert.equal(
            (await post({ action: "retry", id: job.id })).status,
            200,
          );
          assert.equal((await waitForJob(current, job.id)).state, "failed");
        }
        assert.equal(
          (await post({ action: "discard", id: job.id }, "?client=2")).status,
          400,
        );
        assert.equal(
          (await post({ action: "discard", id: job.id })).status,
          200,
        );
      }
      for (const r of [
        await upload(Buffer.alloc(0), "empty.pdf"),
        await upload(bytes, "wrong.jpg"),
        await upload(bytes, "wrong.pdf", "image/png"),
        await upload(bytes, "wrong.exe"),
        await upload(Buffer.from("text"), "bad.pdf"),
        await upload(Buffer.alloc(10485761), "large.pdf"),
      ])
        assert.equal(r.status, 400);
    },
  );
  let original: Row, second: Row;
  await t.test(
    "simultaneous upload, original bytes, preview, stale edit and audit",
    async () => {
      const created = await Promise.all(
        [1, 2].map(async () => accepted(await upload(bytes, id + ".pdf"))),
      );
      const [first, next] = created.sort((a, b) => a.id - b.id);
      assert.equal(first.status, "Ready");
      assert.match(next.errors.join(" "), /Duplicate/);
      original = await row(first.id);
      second = await row(next.id);
      assert.deepEqual(
        Buffer.from(
          await (await get(current + "&doc=" + first.id)).arrayBuffer(),
        ),
        bytes,
      );
      const preview = await get(current + "&doc=" + first.id + "&preview=1");
      assert.equal(preview.headers.get("content-type"), "image/png");
      assert.ok((await preview.arrayBuffer()).byteLength > 5000);
      assert.equal((await edit(original, "reopen")).status, 400);
      assert.equal((await edit(second, "approve")).status, 400);
      assert.equal(
        (await edit(original, "approve", { ...original.fields, total: null }))
          .status,
        400,
      );
      assert.equal(
        (
          await edit(original, "save", {
            ...original.fields,
            supplier: "Cedar Paper",
          })
        ).status,
        200,
      );
      assert.equal((await edit(original, "approve")).status, 400);
      const state = await view();
      assert.ok(
        state.history.some(
          (h) =>
            h.action === "Edited" &&
            h.detail.includes("Cedar Paper Works") &&
            h.detail.includes("→") &&
            h.actor.includes("admin"),
        ),
      );
      original = await row(first.id);
      assert.equal(
        (
          await edit(original, "approve", {
            ...original.fields,
            supplier: "Cedar Paper Works",
          })
        ).status,
        200,
      );
      original = await row(first.id);
      assert.equal(original.status, "Approved");
      assert.equal((await edit(original, "save")).status, 400);
    },
  );
  await t.test(
    "approved-only batch, XML, financial year and monthly reconciliation",
    async () => {
      for (const format of ["csv", "xml", "register"]) {
        const month = "2026-10";
        const req = {
          action: "export",
          format,
          ids: [original.id, second.id],
          month,
        };
        assert.equal(
          (await post({ ...req, expectedCount: 2, expectedPaise: 0 })).status,
          400,
        );
        const r = await post(req);
        assert.equal(r.status, 200);
        const body = await r.text();
        assert.ok(body.includes(id));
        if (format === "xml") {
          assert.equal(XMLValidator.validate(body), true);
          assert.equal(body.match(/<VOUCHER /g)?.length, 1);
        } else
          assert.equal(body.split("\r\n").length, format === "csv" ? 2 : 3);
        assert.equal((await post({ ...req, ids: [second.id] })).status, 400);
        assert.equal((await post(req, "?client=1&year=2025")).status, 400);
        assert.equal((await post({ ...req, month: "2026-13" })).status, 400);
      }
      const rows = (await view()).rows.filter(
        (r) => r.status === "Approved" && r.fields.date.startsWith("2026-10"),
      );
      const register = await (
        await post({
          action: "export",
          format: "register",
          month: "2026-10",
          ids: [],
        })
      ).text();
      const totals = register
        .split("\r\n")
        .at(-1)!
        .split(",")
        .slice(-6)
        .map((v) => Number(v.replaceAll('"', "")));
      const expected = (
        ["taxable", "cgst", "sgst", "igst", "round", "total"] as const
      ).map(
        (k) =>
          rows.reduce((sum, r) => sum + Math.round(r.fields[k]! * 100), 0) /
          100,
      );
      assert.deepEqual(totals, expected);
    },
  );
  await t.test(
    "reopen, reject, duplicate promotion and identity edit",
    async () => {
      assert.equal((await edit(original, "reopen")).status, 200);
      assert.equal((await edit(await row(original.id), "reject")).status, 200);
      assert.equal((await row(second.id)).status, "Ready");
      assert.equal((await edit(await row(original.id), "reopen")).status, 200);
      assert.equal((await row(second.id)).status, "Needs review");
      const reopened = await row(original.id);
      assert.equal(
        (
          await edit(reopened, "save", {
            ...reopened.fields,
            number: uniqueNumber(),
          })
        ).status,
        200,
      );
      assert.equal((await row(second.id)).status, "Ready");
      assert.equal((await edit(await row(second.id), "approve")).status, 200);
      const prior = await accepted(
        await upload(
          await documentBytes(id, "pdf", 2025),
          "prior.pdf",
          "application/pdf",
          "?client=1&year=2025",
        ),
      );
      assert.ok(!prior.errors.some((s) => s.includes("Duplicate")));
      const other = await accepted(
        await upload(bytes, "other.pdf", "application/pdf", "?client=2"),
      );
      assert.ok(
        other.errors.some((s) => s.includes("Buyer")) &&
          !other.errors.some((s) => s.includes("Duplicate")),
      );
    },
  );
  await t.test(
    "new digital multipage, photographed images and scanned PDF",
    async () => {
      for (const [kind, mime] of [
        ["multipage", "application/pdf"],
        ["png", "image/png"],
        ["jpg", "image/jpeg"],
        ["scan", "application/pdf"],
      ] as const) {
        const name = uniqueNumber(),
          doc = await documentBytes(name, kind);
        const item = await accepted(
          await upload(
            doc,
            name + "." + (mime === "application/pdf" ? "pdf" : kind),
            mime,
          ),
        );
        const saved = await row(item.id);
        assert.equal(saved.fields.total, 1180);
        if (kind !== "multipage") {
          assert.equal(saved.status, "Needs review");
          assert(saved.errors.some((e) => e.includes("scanned field")));
          assert.equal((await edit(saved, "approve")).status, 400);
        }
        assert.match(
          saved.method,
          kind === "multipage" ? /PDF text/ : /Tesseract OCR/,
        );
        if (kind === "multipage")
          assert.equal(
            (await get(current + "&doc=" + item.id + "&preview=2")).headers.get(
              "X-Pages",
            ),
            "2",
          );
      }
      const repeated = await accepted(
        await upload(readFileSync("data/samples/001-INV-2084.pdf"), "copy.pdf"),
      );
      assert.match(repeated.errors.join(" "), /Duplicate/);
    },
  );
  await t.test(
    "admin creates isolated empty client and logs action",
    async () => {
      const base =
        "27AAATX" +
        String(randomBytes(2).readUInt16BE() % 10000).padStart(4, "0") +
        "K1Z";
      const result = await post({
        action: "client",
        name: "Synthetic QA",
        gstin: base + checkDigit(base),
      });
      assert.equal(result.status, 200);
      const client = await result.json();
      const empty = await view("?client=" + client.id);
      assert.equal(empty.rows.length, 0);
      assert.equal(empty.history[0].action, "Client created");
      assert.equal((await post({ action: "logout" })).status, 200);
    },
  );
});
