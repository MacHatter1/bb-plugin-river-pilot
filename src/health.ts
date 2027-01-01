import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  ProviderHealth,
  ProviderHealthResult,
} from "@get-bb/plugin-sdk/provider-bridge";
import { pilot } from "./pilot.ts";

const execute = promisify(execFile);
type Probe = (command: string, args: string[]) => Promise<string>;

export async function riverHealth(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  probe: Probe = async (command, args) =>
    (
      await execute(command, args, {
        env,
        timeout: 1500,
        killSignal: "SIGKILL",
        maxBuffer: 256 * 1024,
      })
    ).stdout,
): Promise<ProviderHealthResult> {
  const result = (
    status: ProviderHealth["status"],
    statusMessage: string,
  ): ProviderHealthResult => ({
    supported: true,
    health: {
      status,
      statusMessage,
      canInstall: false,
      canUpdate: false,
      accountEmail: null,
      loginCommand: null,
      planLabel: null,
      installedVersion: null,
      minimumSupportedVersion: null,
    },
  });
  if (platform !== "darwin")
    return result("not_installed", "Run bb and River Pilot on the same Mac.");

  const version = await probe("node", ["--version"]).catch(() => "");
  if (!version)
    return result(
      "not_installed",
      "Install Node.js 24 or newer and restart bb.",
    );
  const major = /^v(\d+)\./.exec(version)?.[1];
  if (!major || Number(major) < 24)
    return result(
      "unsupported_version",
      "Update Node.js to version 24 or newer and restart bb.",
    );

  try {
    const targets: unknown = JSON.parse(
      await probe(pilot, ["daemon", "cli", "--json", "target", "list"]),
    );
    if (!Array.isArray(targets))
      return result(
        "unknown",
        "Could not read the River Pilot CLI target list.",
      );
    if (targets.length)
      return result(
        "unknown",
        "Use River Pilot locally without configured SSH targets.",
      );

    const daemon: unknown = JSON.parse(
      await probe(pilot, ["daemon", "status"]),
    );
    if (
      daemon &&
      typeof daemon === "object" &&
      "running" in daemon &&
      daemon.running === true
    )
      return result(
        "ready",
        "River Pilot is running locally. Check your sign-in in River Pilot.",
      );
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return result(
        "not_installed",
        "Install River Pilot in Applications on this Mac.",
      );
  }
  return result(
    "unknown",
    "Open River Pilot to start its background service, then retry.",
  );
}
