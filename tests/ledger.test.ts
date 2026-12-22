import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { PDFDocument } from "pdf-lib";
import {
  draftSchema,
  checkDigit,
  gstError,
  schema,
  sameBill,
  validate,
  type Invoice,
  paise,
} from "../src/lib/gst";
import { extract, preview, parseText } from "../src/lib/extract";
import { csv, tally } from "../src/lib/export";
import { z } from "zod";
const samples: {
  truth: Invoice;
  fields: Invoice;
  file: string;
  issue: string;
  client: number;
}[] = JSON.parse(readFileSync("data/manifest.json", "utf8"));
const f = samples[0].truth;
test("An incomplete draft still shows independent rule failures", () => {
  const messages = validate(
    {
      ...samples[1].truth,
      round: null,
      pos: "29",
      lines: [{ ...f.lines[0], qty: 9 }],
    },
    f.buyer,
    2026,
    true,
  ).join(" ");
  for (const match of [
    /round/,
    /checksum/,
    /Place of supply/,
    /Duplicate/,
    /quantity/,
  ])
    assert.match(messages, match);
});
test("Label order, compact invoice reference, signed round-off and OCR spacing", () => {
  const result = parseText(
    [
      "Supplier GSTIN: 27AAACX0009K 1ZH",
      "Supplier: Silver",
      "Invoice #112",
      "Total taxable value: 100.25",
      "Round off -0.25",
      "Grand total: 100",
      "Parts 1 100.999 18 101",
    ].join("\n"),
  );
  assert.equal(result.gstin, "27AAACX0009K1ZH");
  assert.equal(result.supplier, "Silver");
  assert.equal(result.number, "112");
  assert.equal(result.round, -0.25);
  assert.equal(result.total, 100);
  assert.equal(result.taxable, 100.25);
  assert.equal(result.lines[0].price, null);
});
const errors = (changes: Partial<Invoice>) =>
  validate({ ...f, ...changes }, f.buyer, 2026).join("; ");
test("GSTIN: format and independent check digit vector", () => {
  assert.equal(checkDigit("27AAACB1234C1Z"), "F");
  assert.equal(gstError("27AAACB1234C1ZF"), "");
  assert.match(gstError("27AAACB1234C1ZA"), /checksum/);
  assert.match(gstError("99INVALID"), /format/);
});
test("Buyer, state and financial year boundaries", () => {
  assert.match(errors({ buyer: f.gstin }), /Buyer/);
  assert.match(errors({ pos: "24" }), /Place/);
  for (const date of ["2026-03-31", "2027-04-01", "2027-02-29"])
    assert.match(errors({ date }), /date/);
  for (const date of ["2026-04-01", "2027-03-31"])
    assert.equal(errors({ date }), "");
});
test("Tax and arithmetic", () => {
  assert.equal(errors({}), "");
  assert.match(errors({ cgst: 0, sgst: 0, igst: 7416 }), /Intra-state/);
  assert.match(errors({ gstin: samples[7].truth.gstin }), /Inter-state/);
  assert.match(errors({ cgst: 1 }), /rates/);
  assert.match(errors({ total: f.total + 1 }), /total/);
  assert.match(errors({ taxable: 5 }), /Line amounts/);
  assert.match(errors({ lines: [{ ...f.lines[0], qty: 7 }] }), /quantity/);
  assert.match(errors({ round: 0.51 }), /Round-off/);
  assert.equal(
    errors({
      taxable: 100.1,
      lines: [
        { qty: 1, price: 100.1, rate: 18, amount: 100.1, description: "paper" },
      ],
      cgst: 9.01,
      sgst: 9.01,
      total: 118,
      round: -0.12,
    }),
    "",
  );
});
test("Schema and invoice identity", () => {
  assert.equal(schema.safeParse({ ...f, total: 1.001 }).success, false);
  assert.equal(schema.safeParse({ ...f, approved: true }).success, false);
  assert.ok(sameBill(f, { ...f, number: f.number.toLowerCase() }));
  assert.ok(!sameBill(f, { ...f, gstin: f.buyer }));
  assert.match(errors({ number: "bad number" }), /invoice number/);
});
test("Every planted error is detected without using manifest flags for validation", () => {
  const seen = new Map<number, Invoice[]>();
  let count = 0;
  for (const r of samples) {
    const prior = seen.get(r.client) || [];
    const issues = validate(
      schema.parse(r.fields),
      r.truth.buyer,
      2026,
      prior.some((a) => sameBill(a, r.fields)),
    );
    if (r.issue) {
      count++;
      const rule: Record<string, RegExp> = {
        checksum: /checksum/,
        total: /Invoice total/,
        split: /state supply/,
        duplicate: /Duplicate/,
      };
      assert.match(issues.join(" "), rule[r.issue], r.file);
    }
    seen.set(r.client, [...prior, r.fields]);
  }
  assert.equal(count, 31);
  assert.equal(samples.length, 150);
});
test("Tally envelope, voucher structure, ledger signs and zero balance", () => {
  const list = samples
    .map((s) => s.truth)
    .filter((f) => !validate(f, f.buyer, 2026).length);
  const xml = tally(list);
  assert.equal(XMLValidator.validate(xml), true);
  const parsed = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
  }).parse(xml);
  const entry = z.object({
    LEDGERNAME: z.string().min(1),
    ISDEEMEDPOSITIVE: z.enum(["Yes", "No"]),
    ISPARTYLEDGER: z.enum(["Yes", "No"]),
    AMOUNT: z.string().regex(/^-?\d+\.\d\d$/),
  });
  const voucher = z.object({
    "@_VCHTYPE": z.literal("Purchase"),
    "@_ACTION": z.literal("Create"),
    DATE: z.string().regex(/^\d{8}$/),
    REFERENCE: z.string().min(1),
    PARTYLEDGERNAME: z.string(),
    PARTYGSTIN: z.string().length(15),
    VOUCHERTYPENAME: z.literal("Purchase"),
    "ALLLEDGERENTRIES.LIST": z.array(entry).min(2),
  });
  const envelope = z
    .object({
      HEADER: z.object({
        TALLYREQUEST: z.literal("Import"),
        TYPE: z.literal("Data"),
        ID: z.literal("Vouchers"),
      }),
      BODY: z.object({
        DATA: z.object({
          TALLYMESSAGE: z
            .array(z.object({ VOUCHER: voucher }))
            .length(list.length),
        }),
      }),
    })
    .parse(parsed.ENVELOPE);
  for (const { VOUCHER: v } of envelope.BODY.DATA.TALLYMESSAGE) {
    let sum = 0;
    for (const line of v["ALLLEDGERENTRIES.LIST"]) {
      sum += paise(+line.AMOUNT);
      assert.equal(line.ISDEEMEDPOSITIVE, +line.AMOUNT < 0 ? "Yes" : "No");
    }
    assert.equal(sum, 0);
  }
  assert.match(tally([{ ...f, supplier: "A & B" }]), /A &amp; B/);
});
test("Register totals and spreadsheet formula escaping", () => {
  const rows = csv([f, { ...f, supplier: "=1+1" }], true);
  assert.match(rows, /"'\=1\+1"/);
  assert.ok(rows.endsWith('"97232.00"'));
});
test("PDF text, preview image, OCR scan and scanned PDF", async () => {
  const bytes = (i: number) => readFileSync("data/samples/" + samples[i].file);
  assert.deepEqual((await extract(bytes(0), true, null)).fields, f);
  assert.ok((await preview(bytes(0), 1)).png.length > 10000);
  assert.equal(
    (await extract(bytes(7), false, null)).fields.total,
    samples[7].truth.total,
  );
  const pdf = await PDFDocument.create();
  pdf
    .addPage([600, 800])
    .drawImage(await pdf.embedJpg(bytes(7)), { width: 600, height: 800 });
  assert.equal(
    (await extract(Buffer.from(await pdf.save()), true, null)).fields.total,
    samples[7].truth.total,
  );
});

test("Supported state codes and normalization", () => {
  for (const code of ["00", "25", "28", "39", "97", "99"]) {
    const base = code + "AAACB1234C1Z";
    assert.match(gstError(base + checkDigit(base)), /state/);
  }
  for (const code of ["01", "26", "27", "29", "37", "38"]) {
    const base = code + "AAACB1234C1Z";
    assert.equal(gstError(base + checkDigit(base)), "");
  }
  assert.match(gstError(""), /missing/);
  assert.ok(
    sameBill(f, {
      ...f,
      number: "  " + f.number.toLowerCase() + " ",
      gstin: f.gstin.toLowerCase(),
    }),
  );
  assert.ok(!sameBill({ ...f, number: "" }, { ...f, number: "" }));
});
test("Fractional quantities, positive rounding, zero rate and precision bounds", () => {
  const item = {
    description: "paper",
    qty: 1.005,
    price: 1,
    amount: 1.01,
    rate: 0,
  };
  assert.equal(
    errors({
      lines: [item, { ...item, qty: 1, price: 0.5, amount: 0.5 }],
      taxable: 1.51,
      cgst: 0,
      sgst: 0,
      round: 0.49,
      total: 2,
    }),
    "",
  );
  for (const total of [-1, Infinity, NaN, 1e11, 1.005])
    assert.equal(schema.safeParse({ ...f, total }).success, false);
  assert.match(errors({ total: 0 }), /positive/);
  assert.match(errors({ total: f.total + 100 }), /100.00 higher/);
  assert.match(errors({ lines: [{ ...item, qty: 0 }] }), /quantity/);
  assert.match(errors({ cgst: 0, sgst: 0, igst: 1 }), /Intra-state/);
  assert.match(errors({ lines: [] }), /at least one/);
});
test("Quoted CSV and XML references survive punctuation", () => {
  const supplier = ' A & B, "C"\nD';
  assert.ok(csv([{ ...f, supplier }], false).includes('" A & B, ""C""\nD"'));
  for (const text of ["-42", "+1", "@sum", "\t=CMD"])
    assert.ok(csv([{ ...f, supplier: text }], false).includes("'" + text));
  const xml = tally([{ ...f, supplier, number: 'R<&"' }]);
  assert.equal(XMLValidator.validate(xml), true);
  assert.ok(xml.includes("R&lt;&amp;&quot;"));
});

test("Unreadable values remain blank for review without losing valid fields", () => {
  const draft = parseText(
    "Supplier: " +
      "x".repeat(141) +
      "\nInvoice No.: INV-42\nTaxable: 999999999999999\nGrand Total: ₹1,235.40",
  );
  assert.equal(draft.number, "INV-42");
  assert.equal(draft.supplier, "");
  assert.equal(draft.total, 1235.4);
  assert.equal(draft.taxable, null);
  assert.equal(
    draftSchema.safeParse({ ...draft, supplier: "Bad\u0000value" }).success,
    false,
  );
});
