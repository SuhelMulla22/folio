import { readFileSync } from "node:fs";
import { extract } from "../src/lib/extract";
import { modelConfig } from "../src/lib/model";
import { validate } from "../src/lib/gst";
import { isDeepStrictEqual } from "node:util";
async function main() {
  if (!modelConfig()) throw Error("Set MODEL_URL and MODEL_NAME explicitly");
  const sample = JSON.parse(readFileSync("data/manifest.json", "utf8"))[
    Number(process.argv[2] ?? 3) - 1
  ];
  const result = await extract(
    readFileSync("data/samples/" + sample.file),
    sample.file.endsWith(".pdf"),
  );
  const report = {
    document: sample.file,
    method: result.method,
    exact: isDeepStrictEqual(sample.truth, result.fields),
    issues: validate(result.fields, sample.truth.buyer, 2026),
  };
  console.log(JSON.stringify(report));
  if (!report.method.includes("+ model") || !report.exact) process.exitCode = 1;
}
main();
