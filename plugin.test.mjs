import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { realpathSync } from "node:fs";
import test from "node:test";
import {
  experimental_acpLaunchSpecSchema,
  experimental_probeAcpAgent,
} from "@get-bb/plugin-sdk/provider-bridge/acp";
import register from "./dist/server.js";
import source from "./server.ts";
import pkg from "./package.json" with { type: "json" };
test("source and packaged plugin register the same local ACP executable", async () => {
  for (const load of [source, register]) {
    const providers = [];
    load({ providers: { register: (p) => providers.push(p) } });
    assert.equal(providers.length, 1);
    const [provider] = providers;
    assert.equal(provider.id, pkg.bb.experimental_providers[0].id);
    const launch = experimental_acpLaunchSpecSchema.parse(
      provider.experimental_bridgeOptions.acpLaunchSpec,
    );
    assert.equal(launch.args[0], realpathSync("src/main.ts"));
    assert.deepEqual(launch.nativeReasoning.supportedLevels, [
      "low",
      "high",
      "max",
    ]);
    const probe = await experimental_probeAcpAgent({
      ...launch,
      cwd: process.cwd(),
      timeoutMs: 4500,
    });
    assert.deepEqual(probe, { reachable: true, fork: false });
  }
});
test("bundled provider bridge passes the bb conformance suite", () => {
  const result = execFileSync(process.execPath, ["test/conformance.mjs"], {
    timeout: 12000,
    killSignal: "SIGKILL",
    encoding: "utf8",
  });
  assert.match(result, /pass\s+turn\/lifecycle/);
});
