import assert from "node:assert/strict";
import test from "node:test";
import { providerHealthResultSchema } from "@get-bb/plugin-sdk/provider-bridge";
import { riverHealth } from "../src/health.ts";
import { pilot } from "../src/pilot.ts";

async function check(
  responses: (string | Error)[],
  platform: NodeJS.Platform = "darwin",
) {
  const calls: string[][] = [];
  const result = providerHealthResultSchema.parse(
    await riverHealth({}, platform, async (command, args) => {
      calls.push([command, ...args]);
      const data = responses.shift();
      if (typeof data !== "string") throw data;
      return data;
    }),
  );
  assert.ok(result.supported);
  assert.equal(result.health.accountEmail, null);
  return { ...result.health, calls };
}
test("check Node, local targets and the daemon without contacting a model", async () => {
  const result = await check(["v24.0.0\n", "[]", '{"running":true}']);
  assert.equal(result.status, "ready");
  assert.deepEqual(result.calls, [
    ["node", "--version"],
    [pilot, "daemon", "cli", "--json", "target", "list"],
    [pilot, "daemon", "status"],
  ]);
});
test("unsupported systems and missing or old Node stop before River", async () => {
  for (const os of ["linux", "win32"] as const) {
    const result = await check([], os);
    assert.equal(result.status, "not_installed");
    assert.deepEqual(result.calls, []);
  }
  for (const version of ["", new Error("missing"), "v23.99.99", "invalid"]) {
    const result = await check([version]);
    assert.equal(
      result.status,
      typeof version === "string" && version
        ? "unsupported_version"
        : "not_installed",
    );
    assert.equal(result.calls.length, 1);
  }
});
test("fail closed on missing River, remote targets and invalid target output", async () => {
  const missing = Object.assign(new Error("missing"), { code: "ENOENT" });
  assert.equal((await check(["v25.0.0", missing])).status, "not_installed");
  for (const data of ["[{}]", "null", "{}", "", "bogus"]) {
    const result = await check(["v24.1.0", data]);
    assert.equal(result.status, "unknown");
    assert.equal(result.calls.length, 2);
  }
});
test("unavailable or malformed daemon status never reports ready or exposes errors", async () => {
  for (const data of [
    "",
    "{}",
    "null",
    '{"running":false}',
    '{"running":"true"}',
    new Error("private detail"),
  ]) {
    const result = await check(["v24.1.0", "[]", data]);
    assert.equal(result.status, "unknown");
    assert.match(result.statusMessage ?? "", /Open River Pilot/);
    assert.doesNotMatch(JSON.stringify(result), /private detail/);
  }
});
