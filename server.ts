import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { AcpLaunchSpec } from "@get-bb/plugin-sdk/provider-bridge/acp";
import { levels } from "./src/levels.ts";

export default function register(bb: BbPluginApi) {
  const source = new URL("./src/main.ts", import.meta.url);
  const entry = existsSync(source)
    ? source
    : new URL("../src/main.ts", import.meta.url);
  if (!existsSync(entry))
    throw new Error(
      "Could not locate the bundled River adapter at " + fileURLToPath(entry),
    );
  const launch = {
    displayName: "River Pilot",
    command: "node",
    args: [fileURLToPath(entry)],
    env: {},
    nativeReasoning: {
      configId: "thought_level",
      supportedLevels: [...levels],
      defaultLevel: "high",
    },
  } satisfies AcpLaunchSpec;
  bb.providers.register({
    id: "acp-river-pilot",
    displayName: launch.displayName,
    family: "acp",
    strings: {
      signInHint: "Sign in to River Pilot on this Mac.",
      expiredHint: "Open River Pilot and sign in again.",
      installUrl: "https://river.ai/pilot",
    },
    experimental_bridgeOptions: { acpDialect: "acp", acpLaunchSpec: launch },
    maintenance: { health: true, usage: false, installation: false },
    models: { scope: "host" },
    capabilities: {
      supportsServiceTier: false,
      supportsNativeUserQuestion: true,
      supportsManualCompaction: false,
      supportsThreadArchive: false,
      supportsThreadRename: false,
      fork: "none",
      permissionModes: ["accept-edits", "full"],
      reasoningLevels: levels,
    },
    composerActions: [],
  });
}
