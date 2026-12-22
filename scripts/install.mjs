import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { verifyData } from "./integrity.mjs";
import { provision } from "./staff.mjs";
const demo = process.argv.includes("--demo");
const native = process.argv.includes("--native");
function run(cmd, ...args) {
  execFileSync(cmd, args, {
    stdio: "inherit",
    shell: process.platform === "win32" && cmd !== "docker",
  });
}
try {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18))
    throw Error("Use Node 22.18+ LTS");
  verifyData();
  if (!native) {
    const version = execFileSync("docker", ["compose", "version", "--short"], {
      encoding: "utf8",
    })
      .trim()
      .replace(/^v/, "")
      .split(".")
      .map(Number);
    if (!(version[0] > 2 || (version[0] === 2 && version[1] >= 20)))
      throw Error("Docker Compose 2.20+ is required");
    const os = execFileSync("docker", ["info", "--format", "{{.OSType}}"], {
      encoding: "utf8",
    }).trim();
    if (os !== "linux")
      throw Error("Switch Docker Desktop to Linux containers");
  }
  if (!existsSync(".env")) {
    const appPass = randomBytes(24).toString("hex");
    const pass = randomBytes(24).toString("hex");
    if (native && !process.env.DATABASE_URL)
      throw Error("Set DATABASE_URL to an empty PostgreSQL database first.");
    writeFileSync(
      ".env",
      native
        ? `DATABASE_URL=${process.env.DATABASE_URL}\nSEED_SAMPLES=${demo}\n`
        : `COMPOSE_PROJECT_NAME=folio-${randomBytes(5).toString("hex")}\nPOSTGRES_PASSWORD=${pass}\nDB_ADMIN=folio_admin\nAPP_PASSWORD=${appPass}\nDATABASE_URL=postgresql://folio:${appPass}@database:5432/folio\nSEED_SAMPLES=${demo}\n`,
      { mode: 0o600, flag: "wx" },
    );
  }
  if (!existsSync(".folio/staff.json")) {
    provision("admin", "Office administrator", "*");
    if (demo) provision("accounts", "Accounts staff", "27AAACX9800K1Z0");
  }
  if (native) {
    run("npm", "ci", "--no-audit", "--no-fund");
    run("node", "scripts/migrate.mjs");
    run("npm", "run", "build");
    console.log(
      "Installed. Run npm run worker in another terminal, then npm run start -- --hostname 127.0.0.1",
    );
  } else {
    run("docker", "compose", "build", "app");
    run("docker", "compose", "up", "-d", "--no-build", "--wait");
    const port = execFileSync("docker", ["compose", "port", "app", "3000"], {
      encoding: "utf8",
    })
      .trim()
      .split(":")
      .at(-1);
    const url = "http://127.0.0.1:" + port;
    const res = await fetch(url + "/api/health", {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok || !(await res.json()).ok) throw Error("Health check failed");
    console.log("Open " + url);
  }
} catch (e) {
  console.error("Installation failed.", e.message.split("\n")[0]);
  console.error(
    "Check Node, Docker Desktop, disk space, network and port. Keep .env and .folio, then rerun. See README.md.",
  );
  process.exitCode = 1;
}
