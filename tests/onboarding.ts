import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { documentBytes, uniqueNumber } from "../scripts/documents";
import { financialYear } from "../src/lib/period";
async function run() {
  const base = process.env.TEST_URL;
  assert(
    base &&
      ["127.0.0.1", "localhost"].includes(new URL(base).hostname) &&
      process.env.TEST_ADMIN_PASSWORD,
  );
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    async function signIn(id: string, password: string) {
      await page.goto(base!);
      await page.getByLabel("Username").fill(id);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await button("Sign in").click();
    }
    await signIn("admin", process.env.TEST_ADMIN_PASSWORD);
    await page.getByText("Set up your first client").waitFor();
    assert.equal(await page.locator(".demoNote").count(), 0);
    await page
      .locator(".empty")
      .getByRole("button", { name: "Add client" })
      .click();
    await page.getByLabel("Registered name").fill("Cedar Test Books");
    await page.getByLabel("Client GSTIN").fill("27AAACX9800K1Z0");
    await button("Create client").click();
    await page.getByLabel("Search invoices").waitFor();
    const settings = () =>
      page.locator("nav button").filter({ hasText: "Settings" }).click();
    await settings();
    await page.getByLabel("Username").fill("test_staff");
    await page.getByLabel("Display name").fill("Test staff");
    await page.getByLabel(/Cedar Test Books/).check();
    await button("Create staff account").click();
    const first = await page.locator(".settings code").innerText();
    assert(first.length > 20);
    await button("Hide password").click();
    await ctx.clearCookies();
    await signIn("test_staff", first);
    await settings();
    const password = randomBytes(22).toString("hex");
    await page.getByLabel("Current password").fill(first);
    await page.getByLabel("New password", { exact: true }).fill(password);
    await page.getByLabel("Confirm new password").fill(password);
    await button("Change password").click();
    await button("Sign in").waitFor();
    await signIn("test_staff", password);
    await page.getByLabel("Search invoices").waitFor();
    const number = uniqueNumber();
    const uploaded = page.waitForResponse(
      (res) => res.request().method() === "POST" && res.status() === 202,
    );
    await page
      .locator('input[type="file"]')
      .setInputFiles({
        name: "paper.pdf",
        mimeType: "application/pdf",
        buffer: await documentBytes(number, "pdf", financialYear()),
      });
    await uploaded;
    await page.close();
    const next = await ctx.newPage();
    await next.goto(base);
    await next
      .getByRole("button", { name: "Open " + number, exact: true })
      .waitFor({ timeout: 30000 });
    console.log(
      "Empty setup, first client, staff login, password rotation and background upload passed.",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(
    e instanceof Error ? e.message.split("\n")[0] : "Onboarding failed",
  );
  process.exitCode = 1;
});
