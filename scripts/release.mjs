import { zipSync, unzipSync } from "fflate";
import { readFileSync, writeFileSync, mkdirSync, lstatSync } from "node:fs";
import { verifyData, digest } from "./integrity.mjs";
import assert from "node:assert/strict";
const docs =
  "README CHANGELOG ACCURACY CONTRIBUTING SECURITY THIRD_PARTY_NOTICES"
    .split(" ")
    .map((n) => n + ".md");
const required = [
  ...docs,
  "LICENSE",
  "browser/build.mjs",
  "browser/main.tsx",
  "browser/image.tsx",
  "browser/workspace.ts",
  "browser/documents.ts",
  "browser/index.html",
  "browser/style.css",
  "docs/inbox.png",
  "docs/operations.md",
  ".gitattributes",
  ".github/workflows/ci.yml",
  ".github/dependabot.yml",
  "migrations/001_workspace.sql",
  "package.json",
  "package-lock.json",
  ".dockerignore",
  ".gitignore",
  "compose.yaml",
  "Dockerfile",
  "tsconfig.json",
  "drizzle.config.ts",
  "next.config.ts",
  "postcss.config.mjs",
  "eslint.config.mjs",
  "data/eng.traineddata.gz",
  "data/manifest.json",
  "data/benchmark.json",
  "licenses/Inter-OFL.txt",
  "licenses/Tesseract-Apache-2.0.txt",
  "public/tray.svg",
  ...[
    "app/layout.tsx",
    "app/transport.ts",
    "lib/parse.ts",
    "app/page.tsx",
    "app/StaffSettings.tsx",
    "lib/inbox.ts",
    "lib/period.ts",
    "lib/jobs.ts",
    "lib/staff.ts",
    "app/DocumentPreview.tsx",
    "app/globals.css",
    "app/api/workspace/route.ts",
    "app/api/health/route.ts",
    "db/index.ts",
    "db/schema.ts",
    "lib/model.ts",
    "lib/extract.ts",
    "lib/export.ts",
    "lib/gst.ts",
    "lib/workspace.ts",
  ].map((n) => "src/" + n),
  ...[
    "benchmark.ts",
    "demo.ts",
    "documents.ts",
    "install.mjs",
    "init-db.sh",
    "migrate.mjs",
    "convert.ts",
    "reset-admin.mjs",
    "worker.ts",
    "integrity.mjs",
    "live-model.ts",
    "release.mjs",
    "samples.ts",
    "staff.mjs",
  ].map((n) => "scripts/" + n),
  ...[
    "browser.ts",
    "standalone.ts",
    "onboarding.ts",
    "staff.mjs",
    "integration.ts",
    "ledger.test.ts",
    "model.test.ts",
    "permissions.mjs",
  ].map((n) => "tests/" + n),
  ...verifyData().map((r) => "data/samples/" + r.file),
];
assert.equal(new Set(required).size, required.length);
const pkg = JSON.parse(readFileSync("package.json"));
const lock = JSON.parse(readFileSync("package-lock.json"));
assert.equal(pkg.name, "folio");
assert.match(pkg.version, /^\d+\.\d+\.\d+$/, "Use a versioned release");
for (const root of [lock, lock.packages[""]]) {
  assert.equal(root.name, pkg.name, "Incorrect lockfile project name");
  assert.equal(root.version, pkg.version, "Incorrect lockfile project version");
}
assert.deepEqual(pkg.dependencies, lock.packages[""].dependencies);
assert.deepEqual(pkg.devDependencies, lock.packages[""].devDependencies);
assert.equal(pkg.license, "Apache-2.0");
assert.match(
  readFileSync("scripts/install.mjs", "utf8"),
  /const demo = process.argv.includes\("--demo"\)/,
);
const name = `Folio-${pkg.version}.zip`;
const dir = "dist/Folio-" + pkg.version + "/";
const contents = {};
for (const path of required) {
  assert.ok(lstatSync(path).isFile(), path);
  const bytes = readFileSync(path);
  assert.ok(bytes.length, path);
  if (!/\.(pdf|jpg|png|gz)$/.test(path)) {
    const text = bytes.toString();
    if (path.endsWith(".md")) {
      for (const match of text.matchAll(/\bFolio[ @-]+v?(\d+\.\d+\.\d+)\b/gi))
        assert.equal(match[1], pkg.version, "Stale Folio version in " + path);
      if (path === "CHANGELOG.md")
        assert.ok(
          text.includes("## " + pkg.version + " "),
          "Missing release notes",
        );
    }
    assert.ok(
      !/(?:sk-[\w-]{24,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|postgres(?:ql)?:\/\/[^:\s]+:[^$\s@]{8,}@|folio=[0-9a-f]{64}|[0-9a-f]{32}:[0-9a-f]{128}|(?:MODEL_API_KEY|POSTGRES_PASSWORD)\s*=\s*["']?[a-zA-Z0-9_-]{20,})/i.test(
        text,
      ),
      "Possible secret in " + path,
    );
    if (path.startsWith("src/"))
      assert.doesNotMatch(text, /\.preview\b|export const demo\b/);
  }
  contents[path] = bytes;
}
// Use the release date for reproducible archive metadata.
const archive = zipSync(contents, { level: 6, mtime: new Date(2026, 11, 22) });
const unpacked = unzipSync(archive);
assert.deepEqual(Object.keys(unpacked).sort(), required.sort());
for (const path of required)
  assert.ok(contents[path].equals(unpacked[path]), path);
verifyData((path) => Buffer.from(unpacked[path]));
const benchmark = JSON.parse(
  Buffer.from(unpacked["data/benchmark.json"]).toString(),
);
assert.equal(benchmark.all.processed, 150);
assert.equal(benchmark.caught, 31);
const rows = JSON.parse(Buffer.from(unpacked["data/manifest.json"]).toString());
assert.equal(rows.filter((r) => r.issue).length, benchmark.planted);
assert.equal(benchmark.planted, benchmark.caught);
let correct = 0;
for (const k of Object.keys(rows[0].truth)) {
  const n = rows.filter(
    (r) => JSON.stringify(r.fields[k]) === JSON.stringify(r.truth[k]),
  ).length;
  assert.equal(benchmark.all.fields[k], n, "Stale benchmark for " + k);
  correct += n;
}
assert.equal(benchmark.all.correct, correct);
mkdirSync(dir, { recursive: true });
writeFileSync(dir + name, archive);
const hash = digest(readFileSync(dir + name));
writeFileSync(dir + "SHA256SUMS", hash + "  " + name + "\n");
for (const path of [
  ...docs,
  "docs/operations.md",
  "docs/inbox.png",
  "LICENSE",
  "data/benchmark.json",
  "data/manifest.json",
]) {
  const target = dir + path;
  mkdirSync(target.slice(0, target.lastIndexOf("/")), { recursive: true });
  writeFileSync(target, contents[path]);
}
console.log(name, required.length, "verified entries", hash);
