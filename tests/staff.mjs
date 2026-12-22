import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";

const base = new URL(process.env.TEST_URL || "http://127.0.0.1:3000");
assert(["127.0.0.1", "localhost"].includes(base.hostname));
const endpoint = new URL("/api/workspace", base).href;
function session() {
  let cookie = "";
  const get = async (q = "") => fetch(endpoint + q, { headers: { cookie } });
  const send = async (data, status = 200) => {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json", "X-Folio": "1" },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.status, status, result.error);
    if (response.headers.has("set-cookie"))
      cookie = response.headers.get("set-cookie").split(";")[0];
    return result;
  };
  return {
    get,
    send,
    login: (id, password, status) =>
      send({ action: "login", id, password }, status),
  };
}
test("Account lifecycle, shared permissions and password revocation", async () => {
  assert(process.env.TEST_ADMIN_PASSWORD);
  const admin = session(),
    reviewer = session(),
    other = session();
  await admin.login("admin", process.env.TEST_ADMIN_PASSWORD);
  const { list } = await (await admin.get()).json();
  assert(list.length >= 2, "Run on an isolated --demo database");
  const id = "qa_" + randomBytes(5).toString("hex");
  const profile = {
    action: "member",
    create: true,
    id,
    name: "QA member",
    access: [list[0].gstin],
  };
  await admin.send({ ...profile, access: ["*"] }, 400);
  const { password } = await admin.send(profile);
  assert(password?.length >= 20);
  await admin.send({ ...profile, access: [list[1].gstin] }, 400);
  profile.create = false;
  await reviewer.login(id, password);
  const view = await (await reviewer.get()).json();
  assert.equal(view.list.length, 1);
  assert.equal((await reviewer.get("?team=1")).status, 400);
  assert.equal((await reviewer.get("?client=" + list[1].id)).status, 400);
  await reviewer.send({ ...profile, access: [list[1].gstin] }, 400);
  await admin.send({ ...profile, access: [list[1].gstin] });
  assert.equal((await (await reviewer.get()).json()).login, true);
  await reviewer.login(id, password);
  await other.login(id, password);
  assert.equal((await (await reviewer.get()).json()).client.id, list[1].id);
  const updated = randomBytes(20).toString("hex");
  await reviewer.send(
    { action: "password", current: "incorrect", password: updated },
    400,
  );
  await reviewer.send({
    action: "password",
    current: password,
    password: updated,
  });
  for (const session of [other, reviewer])
    assert.equal((await (await session.get()).json()).login, true);
  await reviewer.login(id, password, 400);
  await reviewer.login(id, updated);
  await admin.send({ action: "enabled", id, enabled: false });
  assert.equal((await (await reviewer.get()).json()).login, true);
  await reviewer.login(id, updated, 400);
  await admin.send({ action: "enabled", id, enabled: true });
  const reset = await admin.send({ action: "reset", id });
  await reviewer.login(id, updated, 400);
  await reviewer.login(id, reset.password);
  await admin.send({ action: "enabled", id, enabled: false });
  await admin.send({ action: "enabled", id: "admin", enabled: false }, 400);
  const team = await (await admin.get("?team=1")).json();
  assert(!team.people.some((p) => "hash" in p));
  assert(
    team.events.some(
      (e) => e.subject === id && e.action === "Password changed",
    ),
  );
  assert(!JSON.stringify(team).includes(updated));
  await admin.send({ action: "logout" });
});
