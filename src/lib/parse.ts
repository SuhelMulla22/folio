import { draftSchema } from "./gst";
export function parseText(text: string) {
  const rows = text
    .split(/\n/)
    .map((r) => r.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  if (rows.some((row) => row.length > 4000))
    throw Error("Unsupported text row");
  const value = (label: string) => {
    const re = new RegExp(
      "^(?:" + label + ")(?:\\s*[:#=–]\\s*|\\s*-\\s+|\\s+)(.+)$",
      "i",
    );
    return (
      rows
        .map((r) => r.match(re)?.[1])
        .find(Boolean)
        ?.trim() || ""
    );
  };
  const amount = (label: string) => {
    const raw = value(label)
      .replace(/,/g, "")
      .match(/(?:^|\s|₹)(-?\d+(?:\.\d{1,2})?)\s*$/)?.[1];
    return raw === undefined ? null : Number(raw);
  };
  const registration = (label: string) => {
    const raw = value(label).toUpperCase();
    const compact = raw.replaceAll(" ", "");
    return compact.length === 15 ? compact : raw.split(" ")[0];
  };
  const date = value("(?:invoice |bill )?date|dated")
    .replace(/[./]/g, "-")
    .replace(
      /^(\d{1,2})-(\d{1,2})-(\d{4}).*$/,
      (_, d, m, y) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`,
    )
    .slice(0, 10);
  const lines = [];
  for (const row of rows) {
    const m = row
      .replace(/[,|]/g, "")
      .match(
        /^(?:Item\s*:?\s+)?(.+?)\s+(\d+\.?\d*)\s+(\d+\.?\d*)\s+(\d+\.?\d*)%?\s+(\d+\.?\d*)$/i,
      );
    if (m) {
      const numeric = (key: "qty" | "price" | "rate" | "amount", raw: string) =>
        draftSchema.shape.lines.element.shape[key].safeParse(+raw).data ?? null;
      lines.push({
        description:
          draftSchema.shape.lines.element.shape.description.safeParse(m[1])
            .data ?? "",
        qty: numeric("qty", m[2]),
        price: numeric("price", m[3]),
        rate: numeric("rate", m[4]),
        amount: numeric("amount", m[5]),
      });
    }
  }
  const candidate = {
    supplier: value(
      "(?:supplier(?: name)?|seller|vendor)(?! gstin)|sold by|from",
    ),
    gstin: registration("supplier gstin|seller gstin|GSTIN(?:/UIN)?"),
    buyer: registration("buyer gstin|recipient gstin|customer gstin"),
    number: (
      value("(?:invoice|bill|inv) ?(?:no\\.?|number)") ||
      rows
        .find((r) => /^(invoice|bill|inv) *#/i.test(r))
        ?.split("#")[1]
        ?.trim() ||
      ""
    ).split(" ")[0],
    date,
    pos: value("place of supply|POS|state code").match(/\d{2}/)?.[0] || "",
    taxable: amount("(?:total )?taxable(?: value| amount)?|sub ?total"),
    cgst: amount("CGST|central tax"),
    sgst: amount("SGST|state tax"),
    igst: amount("IGST|integrated tax"),
    round: amount("round[ -]?off"),
    total: amount(
      "grand total|invoice total|total amount|invoice value|total(?! taxable| tax\\b| gst\\b)",
    ),
    lines,
  };
  // Keep an invoice reviewable when OCR produced an invalid header value.
  // Never truncate a list of lines or infer a missing tax as zero.
  for (const key of [
    "supplier",
    "gstin",
    "buyer",
    "number",
    "date",
    "pos",
  ] as const) {
    if (!draftSchema.shape[key].safeParse(candidate[key]).success)
      candidate[key] = "";
  }
  for (const key of [
    "taxable",
    "cgst",
    "sgst",
    "igst",
    "round",
    "total",
  ] as const) {
    if (!draftSchema.shape[key].safeParse(candidate[key]).success)
      candidate[key] = null;
  }
  return draftSchema.parse(candidate);
}
