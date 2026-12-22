import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright-core";
import { documentBytes } from "../scripts/documents";
const root = resolve("dist/browser");
const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".json": "application/json",
  ".jpg": "image/jpeg",
};
const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  const path = resolve(
    root,
    url.pathname === "/" ? "index.html" : url.pathname.slice(1),
  );
  if (!path.startsWith(root + sep)) return res.writeHead(403).end();
  try {
    const file = readFileSync(path);
    res.writeHead(200, {
      "Content-Type": types[extname(path)] ?? "application/octet-stream",
    });
    res.end(file);
  } catch {
    res.writeHead(404).end();
  }
});
async function run() {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const base = process.argv.includes("--live")
    ? "https://folio-gst.hummingox16.chatgpt.site"
    : "http://127.0.0.1:" + addr.port;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
  });
  const errors: string[] = [];
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (
      !r.url().startsWith("blob:") &&
      (!r.url().startsWith(base + "/") ||
        r.method() !== "GET" ||
        r.url().includes("/api/"))
    )
      errors.push("Unexpected request " + r.method() + " " + r.url());
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text().slice(0, 230));
  });
  try {
    await page.goto(base);
    await page.getByText("Browser edition").waitFor();
    await page.screenshot({ path: "dist/standalone.png" });
    await button("Open SE-2083").first().click();
    await page.locator(".sheet img").waitFor();
    assert(await button("Approve").isDisabled());
    await button("Close review").click();
    const files = page.locator('input[type="file"]');
    const pdf = {
      name: "paper.pdf",
      mimeType: "application/pdf",
      buffer: await documentBytes("PAPER-42", "pdf"),
    };
    await files.setInputFiles(pdf);
    await button("Open PAPER-42").first().click();
    await page.locator(".sheet img").waitFor();
    assert.equal(await page.getByLabel("Invoice total").inputValue(), "1180");
    await button("Approve").click();
    await page.getByLabel("Select PAPER-42").check();
    for (const format of ["csv", "xml", "register"]) {
      await button("Export approved").click();
      await page.getByLabel("Format", { exact: true }).selectOption(format);
      if (format === "register")
        await page
          .getByLabel("Period", { exact: true })
          .selectOption("2026-10");
      const pending = page.waitForEvent("download");
      await button(format === "xml" ? "Download XML" : "Download CSV").click();
      const path = await (await pending).path();
      assert(path);
      assert(readFileSync(path, "utf8").includes("PAPER-42"));
    }
    await files.setInputFiles(pdf);
    await page.locator('tr[data-invoice="152"]').click();
    await page.getByText(/Duplicate invoice number/).waitFor();
    await button("Close review").click();
    await files.setInputFiles({
      name: "scan.png",
      mimeType: "image/png",
      buffer: await documentBytes("SCAN-42", "png"),
    });
    await page
      .locator('tr[data-invoice="153"],[role="dialog"]')
      .first()
      .waitFor({ timeout: 60000 });
    await page.locator('tr[data-invoice="153"]').click({ timeout: 2500 });
    await page.locator(".sheet img").waitFor();
    assert.equal(await page.getByLabel("Invoice total").inputValue(), "1180");
    assert(await button("Approve").isDisabled());
    await page.getByLabel("I checked the scan against the original").check();
    await button("Close review").click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page.reload();
    await page.getByText("Browser edition").waitFor();
    assert.equal(await button("Open PAPER-42").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "Browser-only PDF, OCR, duplicate check, approval, three exports, session isolation and mobile width passed.",
    );
  } catch (e) {
    console.error(errors, (await page.locator("body").innerText()).slice(-350));
    await page.screenshot({ path: "dist/standalone-failure.png" });
    throw e;
  } finally {
    await browser.close();
  }
}
run().finally(() => server.close());
