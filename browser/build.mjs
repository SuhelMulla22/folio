import { build } from "esbuild";
import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const out = "dist/browser/";
const read = (f) => readFileSync(f, "utf8");
function copy(from, to) {
  mkdirSync(resolve(out, to, ".."), { recursive: true });
  copyFileSync(from, out + to);
}
copy("browser/index.html", "index.html");
copy("public/tray.svg", "tray.svg");
copy(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "inter.woff2",
);
copy(
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  "pdf.worker.min.mjs",
);
copy("node_modules/tesseract.js/dist/worker.min.js", "ocr/worker.min.js");
copy(
  "node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt",
  "ocr/worker.min.js.LICENSE.txt",
);
copy(
  "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
  "ocr/tesseract-core-lstm.wasm.js",
);
copy("data/eng.traineddata.gz", "ocr/eng.traineddata.gz");
copy("LICENSE", "LICENSE.txt");
copy("licenses/Inter-OFL.txt", "Inter-OFL.txt");
copy("THIRD_PARTY_NOTICES.md", "notices.txt");
const manifest = JSON.parse(read("data/manifest.json"));
for (const r of manifest) copy("data/samples/" + r.file, "samples/" + r.file);
writeFileSync(
  out + "samples.json",
  JSON.stringify(
    manifest.map(({ file, client, buyer, fields, method }) => ({
      file,
      client,
      buyer,
      fields,
      method,
    })),
  ),
);
const css = read("src/app/globals.css").replace('@import "tailwindcss";', () =>
  read("node_modules/tailwindcss/preflight.css"),
);
writeFileSync(out + "style.css", css + "\n" + read("browser/style.css"));
await build({
  entryPoints: ["browser/main.tsx"],
  bundle: true,
  format: "esm",
  splitting: true,
  outdir: out,
  entryNames: "app",
  chunkNames: "chunk-[hash]",
  minify: true,
  legalComments: "eof",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: { "next/image": resolve("browser/image.tsx") },
  plugins: [
    {
      name: "browser-workspace",
      setup(b) {
        b.onResolve({ filter: /^\.\/transport$/ }, () => ({
          path: resolve("browser/workspace.ts"),
        }));
      },
    },
  ],
});
console.log("Browser edition built in", out);
