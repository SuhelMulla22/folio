import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export function verifyData(read = (path) => readFileSync(path)) {
  const rows = JSON.parse(read("data/manifest.json").toString());
  const model = read("data/eng.traineddata.gz");
  assert.equal(
    digest(model),
    "45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91",
    "Unexpected OCR model",
  );
  assert.ok(gunzipSync(model).length > 1000000);
  assert.equal(rows.length, 150);
  assert.equal(new Set(rows.map((r) => r.file)).size, 150);
  for (const [client, count] of [120, 20, 10].entries())
    assert.equal(rows.filter((r) => r.client === client).length, count);
  for (const r of rows) {
    assert.match(r.file, /^[\w-]+\.(jpg|pdf)$/);
    assert.ok(
      r.fields &&
        r.truth &&
        r.buyer &&
        r.year === 2026 &&
        Array.isArray(r.problems),
      r.file,
    );
    const bytes = read("data/samples/" + r.file);
    assert.ok(
      bytes.length > 500 &&
        (r.file.endsWith(".pdf")
          ? bytes.subarray(0, 5).toString() === "%PDF-"
          : bytes.subarray(0, 3).toString("hex") === "ffd8ff"),
      r.file,
    );
    assert.equal(digest(bytes), r.sha256, r.file);
  }
  return rows;
}
