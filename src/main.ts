import { Readable, Writable } from "node:stream";
import { homedir } from "node:os";
import { join } from "node:path";
import { ndJsonStream } from "@agentclientprotocol/sdk/unstable";
import { createAgent } from "./agent.ts";
import { cli } from "./river.ts";
import { Store } from "./session.ts";

const store = new Store(join(homedir(), ".local", "state", "bb-river-pilot"));
const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin),
);
createAgent(store, cli).connect(stream);
