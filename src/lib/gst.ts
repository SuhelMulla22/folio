import { z } from "zod";
// PostgreSQL text and XML 1.0 must both be able to represent draft values.
const text = z.string().refine(
  (s) =>
    ![...s].some((c) => {
      const n = c.codePointAt(0)!;
      return (
        (n < 32 && ![9, 10, 13].includes(n)) ||
        (n >= 0xd800 && n <= 0xdfff) ||
        n === 0xfffe ||
        n === 0xffff
      );
    }),
  "Unsupported control character",
);
const money = z.number().min(0).max(1e10).multipleOf(0.01);
export const schema = z.strictObject({
  supplier: text.max(140),
  gstin: text.max(30),
  buyer: text.max(30),
  number: text.max(60),
  date: text.max(20),
  pos: text.max(20),
  taxable: money,
  cgst: money,
  sgst: money,
  igst: money,
  round: z.number().min(-1e6).max(1e6).multipleOf(0.01),
  total: money,
  lines: z
    .array(
      z.strictObject({
        description: text.max(200),
        qty: z.number().min(0).max(1e7).multipleOf(0.001),
        price: money,
        rate: z.number().min(0).max(100).multipleOf(0.01),
        amount: money,
      }),
    )
    .max(250),
});
// Persist blanks in drafts. Exports and approval require complete numeric fields.
const line = schema.shape.lines.element;
export const draftSchema = schema.extend({
  taxable: money.nullable(),
  cgst: money.nullable(),
  sgst: money.nullable(),
  igst: money.nullable(),
  round: schema.shape.round.nullable(),
  total: money.nullable(),
  lines: z
    .array(
      line.extend({
        qty: line.shape.qty.nullable(),
        price: money.nullable(),
        rate: line.shape.rate.nullable(),
        amount: money.nullable(),
      }),
    )
    .max(250),
});
export type Draft = z.infer<typeof draftSchema>;
export type Invoice = z.infer<typeof schema>;
export const paise = (n: number) => Math.round(n * 100);
export function checkDigit(base: string) {
  const sum = [...base].reduce((total, c, i) => {
    const n = parseInt(c, 36) * (1 + (i % 2));
    return total + Math.floor(n / 36) + (n % 36);
  }, 0);
  return ((36 - (sum % 36)) % 36).toString(36).toUpperCase();
}
const state = /^(0[1-9]|1\d|2[0-4679]|3[0-8])$/;
export function gstError(s: string) {
  if (!s) return "GSTIN is missing";
  if (/[O]/.test(s.slice(7, 11)))
    return "Invalid GSTIN format. Check O versus 0 in the four digits against the original";
  if (
    !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[A-Z0-9]$/.test(s) ||
    !state.test(s.slice(0, 2))
  )
    return "Invalid GSTIN format or state code";
  if (checkDigit(s.slice(0, 14)) !== s[14])
    return "GSTIN checksum failed. Compare all characters, including O and 0, against the original";
  return "";
}
export function sameBill(a: Draft, b: Draft) {
  return (
    !!a.gstin.trim() &&
    !!a.number.trim() &&
    a.gstin.trim().toUpperCase() === b.gstin.trim().toUpperCase() &&
    a.number.trim().toUpperCase() === b.number.trim().toUpperCase()
  );
}
export function validate(
  draft: Draft,
  client: string,
  year: number,
  duplicate = false,
) {
  const checked = schema.safeParse(draft);
  const errors: string[] = checked.success
    ? []
    : checked.error.issues.map(({ path }) => {
        const name =
          path[0] === "lines" && path.length > 1
            ? `Line ${Number(path[1]) + 1} ${String(path[2])}`
            : String(path[0]);
        return `Check ${name} against the source. Enter a valid value, including explicit zeros.`;
      });
  // Missing values block only calculations that depend on them.
  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success) return errors;
  const f = parsed.data;
  const fail = (msg: string) => errors.push(msg);
  if (!f.supplier.trim()) fail("Supplier name is missing.");
  for (const key of ["gstin", "buyer"] as const) {
    const msg = gstError(f[key]);
    if (msg) fail(`${key === "buyer" ? "Buyer" : "Supplier"}: ${msg}.`);
  }
  if (f.buyer !== client) fail("Buyer GSTIN does not match this client.");
  if (!state.test(f.pos) || f.pos !== client.slice(0, 2))
    fail(
      "Place of supply must match the client state for standard domestic purchases.",
    );
  if (!/^[a-zA-Z0-9/-]{1,16}$/.test(f.number))
    fail(
      "Use 1–16 letters, digits, slashes or hyphens for the invoice number.",
    );
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(f.date) ||
    isNaN(Date.parse(f.date)) ||
    new Date(f.date).toISOString().slice(0, 10) !== f.date ||
    f.date < year + "-04-01" ||
    f.date >= year + 1 + "-04-01"
  )
    fail("Enter a valid invoice date within this financial year.");
  if (duplicate)
    fail(
      "Duplicate invoice number for this supplier in this financial year. Reject the extra copy.",
    );
  let base = 0,
    tax = 0;
  const amountsKnown = f.lines.every((l) => l.amount !== null);
  const taxKnown = amountsKnown && f.lines.every((l) => l.rate !== null);
  if (!f.lines.length) fail("Add at least one invoice line.");
  f.lines.forEach((line, i) => {
    if (!line.description.trim() || !line.qty)
      fail(`Line ${i + 1}: enter description and quantity.`);
    if (line.amount === null) return;
    base += paise(line.amount);
    if (line.rate !== null)
      tax += Math.round(
        (paise(line.amount) * Math.round(line.rate * 100)) / 10000,
      );
    if (line.qty === null || line.price === null) return;
    // Thousandths of a unit times integer paise, half-up to a paisa.
    const scaled =
      BigInt(Math.round(line.qty * 1000)) * BigInt(paise(line.price));
    if (Number((scaled + BigInt(500)) / BigInt(1000)) !== paise(line.amount))
      fail(`Line ${i + 1}: quantity × price does not match the amount.`);
  });
  if (amountsKnown && f.taxable !== null && base !== paise(f.taxable))
    fail(
      `Line amounts sum to ₹${(base / 100).toFixed(2)}, not the taxable value.`,
    );
  if (
    f.round !== null &&
    (Math.abs(paise(f.round)) > 50 ||
      (f.round && f.total !== null && paise(f.total) % 100))
  )
    fail("Round-off must be within ₹0.50 and result in whole rupees.");
  if (f.cgst === null || f.sgst === null || f.igst === null) return errors;
  const c = paise(f.cgst),
    s = paise(f.sgst),
    ig = paise(f.igst);
  if (state.test(f.gstin.slice(0, 2)) && state.test(f.pos)) {
    if (f.gstin.slice(0, 2) === f.pos) {
      if (ig || Math.abs(c - s) > 1 || (tax > 1 && (!c || !s)))
        fail("Intra-state supply requires equal CGST and SGST, not IGST.");
    } else if (c || s || (tax && !ig))
      fail("Inter-state supply requires IGST instead of CGST and SGST.");
  }
  if (taxKnown && Math.abs(c + s + ig - tax) > 1)
    fail(
      `Line rates imply ₹${(tax / 100).toFixed(2)} tax. Check the tax amounts.`,
    );
  if (f.round === null || f.total === null || f.taxable === null) return errors;
  const expected = paise(f.taxable) + c + s + ig + paise(f.round);
  if (expected !== paise(f.total) || !f.total) {
    const diff = paise(f.total) - expected;
    fail(
      `Invoice total must be positive and equal taxable value + taxes + round-off (₹${(expected / 100).toFixed(2)}).${diff ? " The entered amount is ₹" + (Math.abs(diff) / 100).toFixed(2) + (diff > 0 ? " higher." : " lower.") : ""}`,
    );
  }
  return errors;
}

export function needsScanReview(method: string) {
  return method.startsWith("Upload · Tesseract OCR");
}
export const scanReviewMessage =
  "Compare every scanned field with the original, especially 0 and O in invoice numbers and GSTINs.";
