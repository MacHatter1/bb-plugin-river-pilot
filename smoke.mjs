import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import {
  ClientApp,
  ndJsonStream,
  PROTOCOL_VERSION,
} from "@agentclientprotocol/sdk/unstable";
const cwd = mkdtempSync(join(tmpdir(), "bb-river-test-"));
const script = resolve(process.argv[2] ?? "src/main.ts");
console.log("Smoke folder", cwd);
async function connect(task) {
  const proc = spawn(process.execPath, [script], {
    cwd,
    stdio: ["pipe", "pipe", "inherit"],
    timeout: 90000,
    killSignal: "SIGKILL",
  });
  const app = new ClientApp()
    .onNotification("session/update", ({ params }) => {
      if (params.update.sessionUpdate === "agent_message_chunk")
        reply += params.update.content.text;
    })
    .onRequest("session/request_permission", () => ({
      outcome: { outcome: "selected", optionId: "deny" },
    }));
  const conn = app.connect(
    ndJsonStream(Writable.toWeb(proc.stdin), Readable.toWeb(proc.stdout)),
  );
  try {
    await conn.agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
    });
    return await task(conn.agent);
  } finally {
    proc.stdin.end();
    conn.close();
  }
}
let reply = "";
const opts = { cwd, mcpServers: [] };
const sessionId = await connect(async (agent) => {
  const { sessionId, configOptions } = await agent.request("session/new", opts);
  console.log(
    sessionId,
    configOptions.map((o) => o.currentValue),
  );
  if (process.argv.includes("--send")) {
    const result = await agent.request("session/prompt", {
      sessionId,
      prompt: [
        {
          type: "text",
          text: "Reply with exactly OK. Do not use tools, access files, or delegate.",
        },
      ],
    });
    console.log(result.stopReason, reply.slice(0, 120));
    if (reply.trim() !== "OK") throw Error("Unexpected smoke response");
  }
  return sessionId;
});
if (process.argv.includes("--send"))
  await connect(async (agent) => {
    const res = await agent.request("session/resume", { sessionId, ...opts });
    console.log(
      "Resumed",
      res.configOptions.map((o) => o.currentValue),
    );
  });
