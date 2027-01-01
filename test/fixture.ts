import { Readable, Writable } from "node:stream";
import { ndJsonStream } from "@agentclientprotocol/sdk/unstable";
import { randomUUID } from "node:crypto";
import { createAgent } from "../src/agent.ts";
import { Store } from "../src/session.ts";
import type { Cli } from "../src/river.ts";

let message = "";
const fake: Cli = async (args, input) => {
  switch (args[0]) {
    case "target":
      return [];
    case "act":
      return {};
    case "call":
      return { items: [] };
    case "thread":
      if (args[1] === "stop") return {};
      message = input ?? "";
      return {
        threadId: args[1] === "new" ? randomUUID() : args[2],
        requestId: randomUUID(),
      };
    case "backend":
      if (message.includes("wait-for-stop")) return { state: "running" };
      return {
        state: "completed",
        outcome: "replied",
        reply: message.includes("no-work") ? "" : "OK",
      };
    default:
      throw Error("Unexpected call");
  }
};
createAgent(new Store(process.cwd()), fake, 10).connect(
  ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
