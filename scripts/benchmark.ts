import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { extract } from "../src/lib/extract";
import { validate, sameBill, type Invoice, type Draft } from "../src/lib/gst";

type RecordRow = {
  file: string;
  truth: Invoice;
  buyer: string;
  year: number;
  client: number;
  issue: string;
  layout: string;
};
const rules: Record<string, RegExp> = {
  checksum: /checksum/,
  split: /state supply/,
  total: /Invoice total/,
  duplicate: /Duplicate/,
};
async function main() {
  const source: RecordRow[] = JSON.parse(
    readFileSync("data/manifest.json", "utf8"),
  );
  const results: (RecordRow & {
    fields: Draft | null;
    method: string;
    problems: string[];
    sha256?: string;
  })[] = [];
  const seen = new Map<string, Draft[]>();
  for (const { file, truth, buyer, year, client, issue, layout } of source) {
    const base = { file, truth, buyer, year, client, issue, layout };
    try {
      const bytes = readFileSync("data/samples/" + file);
      const { fields, method } = await extract(
        bytes,
        file.endsWith(".pdf"),
        null,
      );
      const key = client + "/" + year;
      const prior = seen.get(key) ?? [];
      const problems = validate(
        fields,
        buyer,
        year,
        prior.some((f) => sameBill(f, fields)),
      );
      prior.push(fields);
      seen.set(key, prior);
      results.push({
        ...base,
        fields,
        method,
        problems,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    } catch (e) {
      console.error(file, e instanceof Error ? e.message : "Could not read");
      results.push({
        ...base,
        fields: null,
        method: "Failed",
        problems: ["Extraction failed"],
      });
    }
  }
  const keys = Object.keys(source[0].truth) as (keyof Invoice)[];
  const summary = (list: typeof results) => {
    const fields = Object.fromEntries(
      keys.map((k) => [
        k,
        list.filter(
          (r) => r.fields && isDeepStrictEqual(r.truth[k], r.fields[k]),
        ).length,
      ]),
    );
    return {
      attempted: list.length,
      processed: list.filter((r) => r.fields).length,
      exact: list.filter((r) => isDeepStrictEqual(r.truth, r.fields)).length,
      correct: Object.values(fields).reduce((a, b) => a + b, 0),
      fields,
    };
  };
  const all = summary(results);
  const groups = Object.fromEntries(
    ["standard", "bill", "photo", "scan", "digital"].map((k) => [
      k,
      summary(
        results.filter((r) =>
          k === "digital"
            ? ["standard", "bill"].includes(r.layout)
            : r.layout === k,
        ),
      ),
    ]),
  );
  const planted = results.filter((r) => r.issue);
  const caught = planted.filter((r) =>
    r.problems.some((p) => rules[r.issue].test(p)),
  ).length;
  const extras = results
    .filter((r) => !r.issue && r.problems.length)
    .map((r) => r.file);
  const mismatches = results
    .filter((r) => !isDeepStrictEqual(r.fields, r.truth))
    .map((r) => ({
      file: r.file,
      keys: keys.filter((k) => !isDeepStrictEqual(r.fields?.[k], r.truth[k])),
    }));
  const evidence = {
    mode: "offline",
    all,
    groups,
    planted: planted.length,
    caught,
    extras,
    mismatches,
  };
  writeFileSync("data/manifest.json", JSON.stringify(results, null, 2));
  writeFileSync("data/benchmark.json", JSON.stringify(evidence, null, 2));
  const fraction = (n: number, d: number) =>
    `${n}/${d} (${((100 * n) / d).toFixed(2)}%)`;
  const report = [
    "# Offline extraction benchmark",
    "",
    `${all.attempted} attempted, ${all.processed} processed, ${all.attempted - all.processed} failed. Full records ${fraction(all.exact, all.attempted)}. Top-level fields ${fraction(all.correct, all.attempted * keys.length)}.`,
    "",
    "Field | Exact matches",
    "---|---:",
    ...keys.map((k) => k + " | " + fraction(all.fields[k], all.attempted)),
    "",
    "Layout | Full records | Supplier GSTIN | All fields",
    "---|---:|---:|---:",
    ...Object.entries(groups).map(([name, g]) =>
      [
        name,
        fraction(g.exact, g.attempted),
        fraction(g.fields.gstin, g.attempted),
        fraction(g.correct, g.attempted * keys.length),
      ].join(" | "),
    ),
    "",
    `Intended rules detected ${fraction(caught, planted.length)}. Additional documents routed to review without a planted issue — ${extras.length}.`,
    "",
    "Run npm run benchmark after npm ci. The offline run reads the packaged bytes with PDF.js or English Tesseract and the labelled parser, with model calls disabled. Digital combines standard and bill. Photo is a tilted JPEG, scan is a raster-only PDF. Each of 13 fields has equal weight. The entire ordered line array counts as one field. Failed documents score zero. All comparisons are exact before edits, including intentional mistakes.",
    "",
    "The client and year determine scope. Duplicate checks use previously extracted identities. Planted labels enter scoring only after validation. See data/benchmark.json for the mismatched keys and data/manifest.json for truth, extracted fields, validation messages and file digests.",
    "",
    "Inspect O and 0 in the original whenever a GSTIN fails. Folio never substitutes a character to force a checksum match. Generated labels, synthetic lighting and a small supplier vocabulary limit generalization. Recreating images can change font rasterization. Model-enabled extraction needs a separate evaluation.",
    "",
  ];
  writeFileSync("ACCURACY.md", report.join("\n"));
  console.log(report.slice(0, 28).join("\n"));
  if (all.processed !== all.attempted || caught !== planted.length)
    process.exitCode = 1;
}
main();
