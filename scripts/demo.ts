import { mkdirSync, writeFileSync } from "node:fs";
import { documentBytes, uniqueNumber } from "./documents";
async function main() {
  mkdirSync("dist/demo", { recursive: true });
  for (const kind of ["pdf", "png"] as const) {
    const id = uniqueNumber();
    const path = "dist/demo/" + id + "." + kind;
    writeFileSync(path, await documentBytes(id, kind));
    console.log(path);
  }
}
main();
