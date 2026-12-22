import { randomBytes, scryptSync } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  renameSync,
} from "node:fs";
const dir = ".folio";
const file = dir + "/staff.json";
export function provision(id, name, scope) {
  if (
    !/^[a-z][a-z0-9_-]{1,30}$/.test(id) ||
    !name ||
    !scope ||
    !/^([*]|[A-Z0-9]{15}(,[A-Z0-9]{15})*)$/.test(scope)
  )
    throw Error(
      "Provide a username, display name, and comma-separated GSTINs or *",
    );
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const users = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const password = randomBytes(18).toString("base64url");
  const salt = randomBytes(16).toString("hex");
  users[id] = {
    name,
    access: scope.split(","),
    hash: salt + ":" + scryptSync(password, salt, 64).toString("hex"),
  };
  writeFileSync(file + ".tmp", JSON.stringify(users, null, 2), { mode: 0o600 });
  renameSync(file + ".tmp", file);
  console.log("Store privately — " + id + " password: " + password);
}
if (process.argv[1]?.endsWith("staff.mjs")) {
  console.error(
    "Use Settings to manage staff. Use scripts/reset-admin.mjs for administrator recovery.",
  );
  process.exitCode = 1;
}
