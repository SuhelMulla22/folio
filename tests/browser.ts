import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { documentBytes, uniqueNumber } from "../scripts/documents";
const base = process.env.TEST_URL || "http://127.0.0.1:3000";
const recording = process.env.RECORD_DEMO === "1";
const out = process.env.EVIDENCE_DIR || "dist/evidence";
async function run() {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
  assert.ok(
    process.env.TEST_PASSWORD && process.env.TEST_ADMIN_PASSWORD,
    "Supply both test passwords privately",
  );
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const viewport = { width: 1440, height: 900 };
  const context = await browser.newContext({
    viewport,
    recordVideo: recording ? { dir: out, size: viewport } : undefined,
  });
  const start = Date.now();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.setDefaultTimeout(12000);
  const at = async (seconds: number) => {
    console.log("Stage", seconds, Math.round((Date.now() - start) / 1000));
    if (recording)
      await page.waitForTimeout(
        Math.max(0, seconds * 1000 - (Date.now() - start)),
      );
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      name + " overflows",
    );
    await page.screenshot({ path: out + "/" + name + ".png" });
  };
  const search = page.getByLabel("Search invoices");
  const open = async (id: string) => {
    await search.fill(id);
    await button("Open " + id)
      .first()
      .click();
    await page.locator(".sheet img").waitFor();
    await page
      .locator(".sheet img")
      .evaluate((img: HTMLImageElement) => img.decode());
  };
  const done = () => page.getByRole("dialog").waitFor({ state: "hidden" });
  const login = async (id: string, password: string) => {
    await page.getByLabel("Username").fill(id);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await button("Sign in").click();
    await search.waitFor();
  };
  const nav = async (name: string) =>
    page.locator("nav button").filter({ hasText: name }).click();
  const signout = async () => {
    await page.getByTitle("Sign out").click();
    await page.getByLabel("Username").waitFor();
  };
  try {
    await page.goto(base);
    await page.getByLabel("Username").waitFor();
    await shot("01-login");
    await at(10);
    await login("admin", process.env.TEST_ADMIN_PASSWORD);
    await page.getByText(/Ready: \d+ · Rejected: \d+/).waitFor();
    await at(19);
    await shot("02-inbox");
    await page.locator(".switch > button").click();
    await at(26);
    await button("Horizon Foods").click();
    await page.locator(".switch strong").getByText("Horizon Foods").waitFor();
    await at(32);
    await page.locator(".switch > button").click();
    await button("Acme Industries").click();
    await page.locator(".switch strong").getByText("Acme Industries").waitFor();
    await page.getByLabel("Financial year").selectOption("2028");
    await page.getByText("No invoices found.", { exact: false }).waitFor();
    await at(39);
    await page.getByLabel("Financial year").selectOption("2026");
    await page.locator("tbody tr").first().waitFor();
    const pdf = uniqueNumber(),
      png = "QA-B06CF412";
    await at(46);
    await page.locator('input[type="file"]').setInputFiles([
      {
        name: pdf + ".pdf",
        mimeType: "application/pdf",
        buffer: await documentBytes(pdf, "pdf"),
      },
      {
        name: png + ".png",
        mimeType: "image/png",
        buffer: await documentBytes(png, "png"),
      },
    ]);
    await page.getByText("2 invoices processed.").waitFor({ timeout: 40000 });
    await at(54);
    await open(pdf);
    assert.equal(await page.getByLabel("Invoice total").inputValue(), "1180");
    await shot("03-review");
    await at(65);
    await page
      .getByLabel("Description", { exact: true })
      .scrollIntoViewIfNeeded();
    await at(72);
    await button("Approve").click();
    await done();
    await at(78);
    await search.fill("");
    // Locate the stored document even when OCR confuses the 0 in the reference with O.
    const inbox = await (
      await context.request.get(
        base + "/api/workspace?client=1&year=2026&limit=10",
      )
    ).json();
    const scan = inbox.rows.find(
      (r: { filename: string }) => r.filename === png + ".png",
    );
    assert.equal(scan.status, "Needs review");
    const scanRow = page.locator('tr[data-invoice="' + scan.id + '"]');
    await scanRow.click();
    await page.getByText("Original · " + png + ".png").waitFor();
    assert(await button("Approve").isDisabled());
    await page.locator(".sheet img").waitFor();
    assert.match(await page.locator(".document a").innerText(), /OCR/);
    await shot("04-ocr");
    await at(88);
    await page.getByLabel("Invoice number", { exact: true }).fill(png);
    await page.getByLabel("I checked the scan against the original").check();
    await button("Save changes").click();
    await done();
    await scanRow.getByText(png, { exact: true }).waitFor();
    await scanRow.click();
    assert(await button("Approve").isDisabled());
    await page.getByLabel("I checked the scan against the original").check();
    await button("Approve").click();
    await done();
    await nav("Review queue");
    await at(96);
    await open("SE-2083");
    await page.getByText(/checksum failed/).waitFor();
    assert.ok(await button("Approve").isDisabled());
    await shot("05-invalid");
    await at(108);
    await button("Reject").click();
    await done();
    await nav("Invoice inbox");
    await page.getByLabel("Status", { exact: true }).selectOption("Rejected");
    await at(115);
    await open("SE-2083");
    await button("Reopen invoice").click();
    await done();
    await nav("Review queue");
    await open("BD-2080");
    await page.getByText(/Inter-state supply/).waitFor();
    await at(127);
    await button("Close review").click();
    await open("PS-2075");
    await page.getByText(/Invoice total must/).waitFor();
    await at(137);
    await button("Close review").click();
    await open("ORB-2070");
    await page.getByText(/Duplicate invoice number/).waitFor();
    await at(147);
    await button("Close review").click();
    await open("VS-2077");
    const field = page.getByLabel("Supplier GSTIN", { exact: true });
    assert.equal(await field.inputValue(), "24AAACX0008K1Z0");
    await at(157);
    await page.locator(".sheet img").click();
    await at(166);
    await field.fill("24AAACX0008K1ZO");
    assert.ok(await button("Approve").isEnabled());
    await at(173);
    await button("Save changes").click();
    await done();
    await nav("Invoice inbox");
    await open("VS-2077");
    await at(181);
    await button("Approve").click();
    await done();
    await nav("Audit log");
    await page
      .getByText(/24AAACX0008K1Z0.*24AAACX0008K1ZO/)
      .first()
      .waitFor();
    await shot("06-audit");
    await at(195);
    await nav("Approved");
    await search.fill(pdf);
    await page.getByLabel("Select " + pdf).check();
    await at(202);
    await button("Export approved").click();
    for (const kind of ["csv", "xml"]) {
      if (kind === "xml") {
        await button("Export approved").click();
        await page
          .getByRole("combobox", { name: "Format", exact: true })
          .selectOption("xml");
      }
      await at(kind === "csv" ? 211 : 222);
      const pending = page.waitForEvent("download");
      await button("Download " + kind.toUpperCase()).click();
      const dl = await pending;
      assert.ok(dl.suggestedFilename().endsWith("." + kind));
      assert.equal(await dl.failure(), null);
      await done();
    }
    await at(230);
    await nav("Exports");
    await page.getByRole("button", { name: /Monthly register/ }).click();
    await page
      .getByRole("combobox", { name: "Period", exact: true })
      .selectOption("2026-10");
    await shot("07-register");
    await at(241);
    const download = page.waitForEvent("download");
    await button("Download CSV").click();
    assert.equal(await (await download).failure(), null);
    await done();
    await at(247);
    await nav("Clients");
    await button("Add client").click();
    await page.getByLabel("Registered name").waitFor();
    await page.keyboard.press("Escape");
    await at(254);
    const otherTab = recording ? null : await context.newPage();
    if (otherTab) {
      await otherTab.goto(base);
      await otherTab.getByLabel("Search invoices").waitFor();
    }
    await signout();
    if (otherTab) {
      await otherTab.getByLabel("Username").waitFor();
      await otherTab.close();
    }
    await at(261);
    await login("accounts", process.env.TEST_PASSWORD);
    await nav("Clients");
    assert.equal(await page.locator("main .strip").count(), 1);
    assert.equal(await button("Add client").count(), 0);
    await shot("08-restricted");
    await at(273);
    await nav("Invoice inbox");
    await search.fill(pdf);
    await page.getByText(pdf, { exact: true }).waitFor();
    await at(281);
    await search.fill("");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot("09-mobile");
    await search.fill(pdf);
    await page.locator("tbody tr").first().click();
    await page.locator(".sheet img").waitFor();
    await shot("10-mobile-review");
    await button("Close review").click();
    await at(290);
    await page.setViewportSize(viewport);
    await search.fill("");
    await nav("Invoice inbox");
    await at(300);
    assert.deepEqual(errors, []);
    console.log("Browser acceptance passed", pdf);
  } catch (e) {
    await page.screenshot({ path: out + "/failure.png" });
    throw e;
  } finally {
    await context.close();
    await browser.close();
  }
}
run();
