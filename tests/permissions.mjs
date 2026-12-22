import assert from "node:assert/strict";
const url =
  (process.env.TEST_URL || "http://127.0.0.1:3000") + "/api/workspace";
assert(["localhost", "127.0.0.1"].includes(new URL(url).hostname));
const headers = { "X-Folio": "1", "content-type": "application/json" };
const post = (data, q = "") =>
  fetch(url + q, { method: "POST", headers, body: JSON.stringify(data) });
assert.equal((await (await fetch(url)).json()).login, true);
const res = await post({
  action: "login",
  id: "accounts",
  password: process.env.TEST_PASSWORD,
});
assert.ok(res.ok);
headers.cookie = res.headers.get("set-cookie").split(";")[0];
const view = await (await fetch(url, { headers })).json();
assert.equal(view.list.length, 1);
assert.equal(view.client.gstin, "27AAACX9800K1Z0");
assert.equal(view.rows.length, 120);
for (const q of ["?client=2", "?client=2&doc=121", "?client=1&doc=121"])
  assert.equal((await fetch(url + q, { headers })).status, 400);
for (const action of ["export", "approve", "reject"])
  assert.equal(
    (await post({ action, format: "csv", ids: [], id: 121 }, "?client=2"))
      .status,
    400,
  );
assert.equal((await post({ action: "client" })).status, 400);
await post({ action: "logout" });
assert.equal((await (await fetch(url, { headers })).json()).login, true);
console.log(
  "Client, file, write, export, administrative and session boundaries passed.",
);
