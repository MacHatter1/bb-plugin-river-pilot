import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ClientApp,
  PROTOCOL_VERSION,
  type SessionUpdate,
  type NewSessionResponse,
  type ResumeSessionResponse,
  type PromptResponse,
} from "@agentclientprotocol/sdk/unstable";
import { Store } from "../src/session.ts";
import { createAgent } from "../src/agent.ts";
import { ask, models, transcript, type Cli } from "../src/river.ts";

const done = {
  state: "completed",
  outcome: "replied",
  replyId: "a",
  reply: "OK",
};
const running = { state: "working" };
const cwd = process.cwd();
const opts = { cwd, mcpServers: [] };
async function setup(
  steps: unknown[] = [done],
  pages: unknown[][] = [],
  choice = "deny",
) {
  const store = new Store(mkdtempSync(join(tmpdir(), "bb-river-store-")));
  const calls: [string[], string | undefined][] = [];
  const updates: SessionUpdate[] = [];
  const poll = Promise.withResolvers<void>();
  const run: Cli = async (args, input) => {
    calls.push([args, input]);
    switch (args[0]) {
      case "target":
        return [];
      case "act":
        return {};
      case "thread":
        return args[1] === "stop"
          ? {}
          : { threadId: "thread", requestId: "request" };
      case "backend":
        poll.resolve();
        return steps.shift() ?? done;
      case "call":
        return { items: pages.shift() ?? [] };
      case "answer":
      case "approve":
        return {};
      default:
        throw Error("Unexpected command");
    }
  };
  const connect = async () => {
    const conn = new ClientApp()
      .onNotification("session/update", ({ params }) => {
        updates.push(params.update);
      })
      .onRequest("session/request_permission", () => ({
        outcome: { outcome: "selected", optionId: choice },
      }))
      .connect(createAgent(store, run, 1));
    await conn.agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
    });
    return conn.agent;
  };
  const agent = await connect();
  const { sessionId, configOptions } = await agent.request<NewSessionResponse>(
    "session/new",
    opts,
  );
  const prompt = (text: string, client = agent) =>
    client.request<PromptResponse>("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text }],
    });
  const output = () =>
    updates
      .flatMap((u) =>
        u.sessionUpdate === "agent_message_chunk" && u.content.type === "text"
          ? [u.content.text]
          : [],
      )
      .join("");
  return {
    agent,
    connect,
    sessionId,
    configOptions,
    store,
    calls,
    updates,
    prompt,
    output,
    poll,
  };
}
test("discovery does not create files or threads and invalid selections never reach the CLI", async () => {
  const { agent, sessionId, configOptions, store, calls, prompt } =
    await setup();
  assert.deepEqual(
    configOptions?.map((o) => o.currentValue),
    [models[0].value, "high"],
  );
  await assert.rejects(
    agent.request("session/set_config_option", {
      sessionId,
      configId: "model",
      value: "unknown",
    }),
  );
  await assert.rejects(
    agent.request("session/prompt", { sessionId, prompt: [] }),
  );
  await assert.rejects(prompt("  \n"));
  await assert.rejects(
    agent.request("session/prompt", {
      sessionId,
      prompt: [{ type: "image", mimeType: "image/png", data: "" }],
    }),
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(readdirSync(store.root), []);
});
test("model and effort persist across a fresh connection, follow-ups reuse the thread", async () => {
  const { agent, sessionId, store, calls, prompt, connect } = await setup();
  await agent.request("session/set_config_option", {
    sessionId,
    configId: "model",
    value: models[1].value,
  });
  await agent.request("session/set_config_option", {
    sessionId,
    configId: "thought_level",
    value: "max",
  });
  assert.equal((await prompt("test only\n--foo")).stopReason, "end_turn");
  assert.deepEqual(calls[1][0].slice(0, -2), [
    "thread",
    "new",
    "-",
    "--cwd",
    cwd,
    "--model",
    models[1].value,
    "--effort",
    "max",
  ]);
  assert.equal(calls[1][1], "test only\n--foo");
  assert.ok(!readFileSync(store.path(sessionId), "utf8").includes("test only"));
  const next = await connect();
  await assert.rejects(
    next.request<ResumeSessionResponse>("session/resume", {
      ...opts,
      cwd: tmpdir(),
      sessionId,
    }),
  );
  const resume = await next.request<ResumeSessionResponse>("session/resume", {
    ...opts,
    sessionId,
  });
  assert.deepEqual(
    resume.configOptions?.map((o) => o.currentValue),
    [models[1].value, "max"],
  );
  await next.request("session/set_model", {
    sessionId,
    modelId: models[0].value,
  });
  await prompt("follow up", next);
  assert.deepEqual(calls.find(([a]) => a[0] === "act")?.[0], [
    "act",
    "set_model",
    "id=thread",
    "model=" + models[0].value,
    "effort=max",
  ]);
  assert.equal(calls.filter(([a]) => a[1] === "new").length, 1);
  assert.equal(calls.find(([a]) => a[1] === "send")?.[1], "follow up");
  assert.throws(() => store.path("../x"));
});
test("stream deltas, repeated chunks, equal sequence boundary and tool progress", async () => {
  const first = {
    seq: 1,
    id: "tool",
    kind: "tool",
    text: "read",
    state: "running",
  };
  const last = {
    seq: 2,
    id: "a",
    kind: "assistant",
    text: "O",
    state: "running",
  };
  const { output, updates, prompt } = await setup(
    [running, running, running, done],
    [
      [first],
      [{ ...first, state: "done" }, last],
      [first, last],
      [{ ...last, text: "OK", state: "done" }],
    ],
  );
  await prompt("hi");
  assert.equal(output(), "OK");
  assert.deepEqual(
    updates.map((u) => u.sessionUpdate),
    [
      "tool_call",
      "tool_call_update",
      "agent_message_chunk",
      "agent_message_chunk",
    ],
  );
});
test("empty success, empty transcript, and failed request", async () => {
  const { prompt, output } = await setup([
    { ...done, reply: "" },
    { ...done, outcome: "failed", reply: "unavailable" },
  ]);
  await prompt("hi");
  assert.match(output(), /without a text reply/);
  await assert.rejects(prompt("hi"), /unavailable/);
  assert.deepEqual(
    await transcript(async () => ({ items: [], before: 10 }), "t", 0),
    [],
  );
});
test("pagination stops on the exact cursor and rejects a stuck cursor", async () => {
  const item = { seq: 2, kind: "user", id: "b" };
  const pages = [
    { items: [item], before: 2 },
    { items: [{ ...item, seq: 1 }], before: 1 },
  ];
  assert.deepEqual(await transcript(async () => pages.shift(), "t", 1), [item]);
  await assert.rejects(
    transcript(async () => ({ items: [item], before: 2 }), "t", 0),
    /cursor/,
  );
});
for (const choice of ["allow", "deny", "unexpected"])
  test("delegated approval " + choice, async () => {
    const { prompt, calls } = await setup(
      [
        {
          ...running,
          approval: { id: "a", threadId: "child", text: "Run this?" },
        },
        done,
      ],
      [],
      choice,
    );
    await prompt("hi");
    assert.deepEqual(calls.find(([a]) => a[0] === "approve")?.[0], [
      "approve",
      "child",
      "--approval",
      "a",
      ...(choice === "allow" ? [] : ["--deny"]),
    ]);
  });
test("question answers travel over stdin after a restart, without sending another prompt", async () => {
  const q = {
    ...running,
    question: {
      threadId: "other",
      id: "batch",
      request: {
        questions: [{ id: "q", question: "Pick", options: ["one", "two"] }],
      },
    },
  };
  const { sessionId, prompt, output, connect, calls } = await setup([
    q,
    q,
    done,
  ]);
  await prompt("hi");
  assert.match(output(), /Pick/);
  const next = await connect();
  await next.request("session/load", { ...opts, sessionId });
  await prompt("2", next);
  const a = calls.find(([args]) => args[0] === "answer")!;
  assert.deepEqual(a[0], [
    "answer",
    "other",
    "--question",
    "batch",
    "--answers",
    "-",
  ]);
  assert.deepEqual(JSON.parse(a[1]!).q.selected, ["two"]);
  assert.equal(calls.filter(([args]) => args[0] === "thread").length, 1);
});
test("multi-question inputs validate line count and inclusive option boundaries", () => {
  const { answers } = ask({
    threadId: "t",
    id: "id",
    questions: [
      { id: "a", question: "A", options: ["x", "y"] },
      { id: "b", question: "B" },
    ],
  });
  for (const bad of ["", "1", "0\nx", "3\nx", "1\n"])
    assert.throws(() => answers(bad));
  const data = JSON.parse(answers("1,2\ntext"));
  assert.deepEqual(data.a.selected, ["x", "y"]);
  assert.equal(data.b.text, "text");
});
test("cancel stops only this session, a simultaneous prompt cannot overwrite it", async () => {
  const { agent, sessionId, poll, prompt, calls } = await setup([running]);
  const pending = prompt("hi");
  await poll.promise;
  await assert.rejects(prompt("other"), /already working/);
  await agent.notify("session/cancel", { sessionId });
  assert.equal((await pending).stopReason, "cancelled");
  assert.deepEqual(calls.at(-1)?.[0], ["thread", "stop", "thread"]);
});

const previous = {
  seq: 1,
  id: "previous",
  kind: "assistant",
  state: "done",
  text: "Previous reply",
};
const completed = { ...done, replyId: previous.id, reply: previous.text };
async function restart(
  result: unknown = completed,
  items: unknown[] = [previous],
  cursor = 0,
  question?: string,
) {
  const ctx = await setup([result, done], [items, [], []]);
  ctx.store.save(ctx.sessionId, {
    cwd,
    model: models[0].value,
    effort: "high",
    cursor,
    thread: "thread",
    request: "old-request",
    question,
  });
  const fresh = await ctx.connect();
  await fresh.request("session/resume", { ...opts, sessionId: ctx.sessionId });
  return {
    ...ctx,
    resume: (text: string) => ctx.prompt(text, fresh),
    saved: () => ctx.store.get(ctx.sessionId, cwd),
    sends: () =>
      ctx.calls.filter(([a]) => a[1] === "send").map(([, text]) => text),
  };
}
test("deliver an offline reply once before sending a follow-up", async () => {
  const ctx = await restart();
  await ctx.resume("next");
  assert.equal(ctx.output(), "Previous reply\n\nOK");
  assert.deepEqual(ctx.sends(), ["next"]);
  assert.equal(ctx.saved().request, undefined);
  assert.equal(ctx.saved().cursor, 1);
  await ctx.resume("again");
  assert.equal(ctx.output().split(previous.text).length, 2);
});
test("a completed request at the saved cursor is not replayed", async () => {
  const ctx = await restart(completed, [previous], 1);
  await ctx.resume("next");
  assert.equal(ctx.output(), "OK");
  assert.deepEqual(ctx.sends(), ["next"]);
});
test("stop never creates a prompt before, during or after a request", async () => {
  const idle = await setup();
  await idle.prompt(" /stop ");
  assert.deepEqual(idle.calls, []);
  const active = await restart(running);
  assert.equal((await active.resume("/stop")).stopReason, "cancelled");
  assert.deepEqual(active.calls.at(-1)?.[0], ["thread", "stop", "thread"]);
  assert.deepEqual(active.sends(), []);
  const late = await restart();
  await late.resume("/stop");
  assert.equal(late.output(), previous.text);
  assert.equal(late.saved().request, undefined);
  await late.resume("/stop");
  assert.ok(!late.calls.some(([args]) => args[0] === "thread"));
});
test("recovery uses the status reply on an empty transcript and consumes stale answers", async () => {
  const ctx = await restart(completed, [], 0, "old-question");
  await ctx.resume("answer");
  assert.match(ctx.output(), /Previous reply/);
  assert.match(ctx.output(), /answer was not sent/);
  assert.equal(ctx.saved().question, undefined);
  assert.deepEqual(ctx.sends(), []);
});
test("offline failures and empty replies are reported before continuing", async () => {
  const failure = await restart(
    { ...done, outcome: "failed", reply: "offline failure" },
    [],
  );
  await assert.rejects(failure.resume("next"), /offline failure/);
  assert.equal(failure.saved().request, undefined);
  assert.deepEqual(failure.sends(), []);
  const empty = await restart({ ...done, reply: "" }, []);
  await empty.resume("next");
  assert.match(empty.output(), /without a text reply/);
  assert.deepEqual(empty.sends(), ["next"]);
});
test("an active request resumes without sending a second prompt", async () => {
  const ctx = await restart(running, []);
  await ctx.resume("next");
  assert.match(ctx.output(), /resend/);
  assert.deepEqual(ctx.sends(), []);
});
test("only completed transcript entries survive an interrupted poll", async () => {
  const growing = { ...previous, seq: 2, state: "running", id: "a", text: "O" };
  const ctx = await setup(
    [running, {}, done, { ...done, reply: "Next" }],
    [
      [previous, growing],
      [previous, { ...growing, state: "done", text: "OK" }],
      [previous],
      [],
    ],
  );
  await assert.rejects(ctx.prompt("first"));
  assert.equal(ctx.store.get(ctx.sessionId, cwd).cursor, 1);
  const fresh = await ctx.connect();
  await fresh.request("session/load", { ...opts, sessionId: ctx.sessionId });
  ctx.updates.length = 0;
  await ctx.prompt("next", fresh);
  assert.equal(ctx.output(), "OK\n\nNext");
  assert.equal(ctx.store.get(ctx.sessionId, cwd).cursor, 2);
});
test("recovery ignores old errors before the cursor", async () => {
  const ctx = await restart(
    { ...done, outcome: "failed", reply: null },
    [
      { ...previous, kind: "error", text: "Old failure" },
      { ...previous, kind: "error", text: "New failure", seq: 2 },
    ],
    1,
  );
  await assert.rejects(ctx.resume("next"), /New failure/);
  assert.deepEqual(ctx.sends(), []);
});
