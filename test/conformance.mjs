import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  experimental_captureBridgeJsonRpcOutput,
  experimental_runBridgeConformance,
  experimental_formatConformanceReport,
} from "@get-bb/plugin-sdk/provider-bridge/testing";
import { PROVIDER_BRIDGE_EXPORT_NAME } from "@get-bb/plugin-sdk/provider-bridge";
import * as host from "../dist/host.js";
import register from "../dist/server.js";
const bridge = host[PROVIDER_BRIDGE_EXPORT_NAME];
let provider;
register({ providers: { register: (p) => (provider = p) } });
const providerOptions = provider.experimental_bridgeOptions;
providerOptions.acpLaunchSpec.args = [
  fileURLToPath(new URL("./fixture.ts", import.meta.url)),
];
const capture = experimental_captureBridgeJsonRpcOutput();
const input = (text) => [{ type: "text", text }];
try {
  const report = await experimental_runBridgeConformance({
    providerId: provider.id,
    timeoutMs: 2000,
    transport: {
      send: (line) => bridge.handleLine(line),
      takeMessages: capture.takeMessages,
    },
    session: {
      cwd: mkdtempSync(join(tmpdir(), "river-conformance-")),
      promptInput: input("reply OK"),
      zeroWorkPromptInput: input("no-work"),
      interruptiblePromptInput: input("wait-for-stop"),
      options: {
        permissionMode: "full",
        permissionScope: "full",
        approvalReviewer: null,
        permissionEscalation: null,
        providerOptions,
      },
    },
  });
  capture.restore();
  console.log(experimental_formatConformanceReport(report));
  if (!report.passed) process.exit(1);
} finally {
  capture.restore();
}
bridge.onClose();
