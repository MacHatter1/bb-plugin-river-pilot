import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import {
  AgentApp,
  PROTOCOL_VERSION,
  RequestError,
  type AgentContext,
  type SessionUpdate,
  type InitialSessionConfigOption,
  type PromptRequest,
} from "@agentclientprotocol/sdk/unstable";
import { z } from "zod";
import { ask, models, sent, status, transcript, type Cli } from "./river.ts";
import { Store, configure, settings, type Session } from "./session.ts";

function textOf(prompt: PromptRequest["prompt"]) {
  const value = prompt
    .map((block) => {
      if (block.type === "text") return block.text;
      if (block.type === "resource" && "text" in block.resource)
        return block.resource.uri + "\n" + block.resource.text;
      if (block.type === "resource_link") return block.uri;
      throw new Error(
        "River Pilot via bb supports text and text references only.",
      );
    })
    .join("\n");
  if (!value.trim()) throw new Error("Please enter a message.");
  return value;
}

export function createAgent(store: Store, run: Cli, interval = 650) {
  const sessions = new Map<string, Session>();
  const busy = new Map<string, AbortController>();
  const get = (key: string) => {
    const s = sessions.get(key);
    if (!s)
      throw RequestError.invalidParams(null, "Load the River session first.");
    if (busy.has(key))
      throw RequestError.invalidRequest(
        null,
        "River Pilot is already working.",
      );
    return s;
  };
  function open(params: {
    cwd: string;
    sessionId?: string;
    configOptions?: InitialSessionConfigOption[];
  }) {
    const cwd = realpathSync(params.cwd);
    const sessionId = params.sessionId ?? randomUUID();
    if (busy.has(sessionId))
      throw RequestError.invalidRequest(null, "Session busy");
    const s: Session = params.sessionId
      ? store.get(sessionId, cwd)
      : { cwd, model: models[0].value, effort: "high", cursor: 0 };
    for (const opt of params.configOptions ?? [])
      configure(s, opt.configId, opt.value);
    sessions.set(sessionId, s);
    return { sessionId, ...settings(s) };
  }
  function change(key: string, name: string, value: unknown) {
    const s = get(key);
    configure(s, name, value);
    if (s.thread) store.save(key, s);
    return settings(s);
  }

  async function prompt(
    params: PromptRequest,
    client: AgentContext,
    signal: AbortSignal,
    s: Session,
  ) {
    const sessionId = params.sessionId;
    const save = () => store.save(sessionId, s);
    const update = (update: SessionUpdate) =>
      client.notify("session/update", { sessionId, update });
    const say = (text: string) =>
      update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text },
      });
    const message = textOf(params.prompt);
    if (
      !z
        .array(z.unknown())
        .length(0)
        .safeParse(await run(["target", "list"])).success
    )
      throw new Error(
        "Remote River CLI targets are configured. This adapter requires the local daemon only.",
      );
    const poll = async () =>
      status.parse(
        await run([
          "backend",
          "request_status",
          "threadId=" + s.thread,
          "requestId=" + s.request,
        ]),
      );
    const clear = () => {
      delete s.request;
      delete s.question;
      save();
    };
    async function stop() {
      if (s.thread && s.request) {
        await run(["thread", "stop", s.thread]);
        clear();
      }
      return "cancelled" as const;
    }
    try {
      if (signal.aborted) return "cancelled";
      if (s.request && s.thread) {
        const existing = await poll();
        if (existing.state === "completed") clear();
        else if (message.trim() === "/stop") return await stop();
        else if (existing.question && existing.question.id === s.question) {
          const q = existing.question;
          await run(
            ["answer", q.threadId, "--question", q.id, "--answers", "-"],
            ask(q).answers(message),
          );
          delete s.question;
          save();
        } else {
          await say(
            "Resuming the previous River request. Please resend your new message once it finishes.\n\n",
          );
        }
      }
      if (!s.request) {
        const key = randomUUID();
        if (s.thread) {
          await run([
            "act",
            "set_model",
            "id=" + s.thread,
            "model=" + s.model,
            "effort=" + s.effort,
          ]);
          s.cursor = (await transcript(run, s.thread)).at(-1)?.seq ?? s.cursor;
        }
        if (signal.aborted) return "cancelled";
        const args = s.thread
          ? ["thread", "send", s.thread, "-"]
          : [
              "thread",
              "new",
              "-",
              "--cwd",
              s.cwd,
              "--model",
              s.model,
              "--effort",
              s.effort,
            ];
        const receipt = sent.parse(await run([...args, "--key", key], message));
        s.thread = receipt.threadId;
        s.request = receipt.requestId;
        save();
      }
      const shown = new Map<string, string>();
      const tools = new Map<string, string>();
      const display = async (id: string, text: string) => {
        const prior = shown.get(id) ?? "";
        if (text && prior !== text) {
          const prefix = shown.size && !prior ? "\n\n" : "";
          await say(
            text.startsWith(prior)
              ? prefix + text.slice(prior.length)
              : "\n\n" + text,
          );
          shown.set(id, text);
        }
      };
      while (!signal.aborted) {
        const result = await poll();
        if (signal.aborted) break;
        const items = await transcript(run, s.thread!, s.cursor);
        for (const item of items) {
          const active = item.state === "running";
          if (item.kind === "assistant")
            await display(item.id, item.text ?? "");
          if (item.kind === "tool" && item.text) {
            const state = active
              ? "in_progress"
              : item.state === "failed"
                ? "failed"
                : "completed";
            if (tools.get(item.id) !== state) {
              await update({
                sessionUpdate: tools.has(item.id)
                  ? "tool_call_update"
                  : "tool_call",
                toolCallId: item.id,
                title: item.text.split("\n")[0].slice(0, 300),
                kind: "other",
                status: state,
              });
              tools.set(item.id, state);
            }
          }
          if (active) break;
          s.cursor = item.seq;
        }
        if (result.state === "completed") {
          clear();
          if (result.outcome !== "replied")
            throw new Error(
              "River Pilot " +
                result.outcome +
                ": " +
                (result.reply ||
                  items.find((i) => i.kind === "error")?.text ||
                  "No reply."),
            );
          if (
            result.reply &&
            (result.replyId || ![...shown.values()].includes(result.reply))
          )
            await display(result.replyId ?? "final", result.reply);
          if (!shown.size)
            await say("River Pilot completed without a text reply.");
          return "end_turn";
        }
        if (signal.aborted) break;
        if (result.approval) {
          const a = result.approval;
          const { outcome } = await client.request(
            "session/request_permission",
            {
              sessionId,
              toolCall: {
                toolCallId: a.id,
                title: a.text,
                kind: "other",
                status: "pending",
                content: [
                  { type: "content", content: { type: "text", text: a.text } },
                ],
              },
              options: [
                { optionId: "allow", name: "Allow once", kind: "allow_once" },
                { optionId: "deny", name: "Deny", kind: "reject_once" },
              ],
            },
            { cancellationSignal: signal, stopWaitingOnCancel: true },
          );
          if (signal.aborted || outcome.outcome !== "selected") break;
          await run([
            "approve",
            a.threadId,
            "--approval",
            a.id,
            ...(outcome.optionId === "allow" ? [] : ["--deny"]),
          ]);
        } else if (result.question) {
          s.question = result.question.id;
          save();
          await say((shown.size ? "\n\n" : "") + ask(result.question).text);
          return "end_turn";
        } else if (result.state === "queued" && result.thread?.queuePaused) {
          throw new Error(
            "River Pilot queue is paused. Resume it in River Pilot or send /stop.",
          );
        } else await sleep(interval, undefined, { signal });
      }
    } catch (err) {
      if (!signal.aborted) throw err;
    }
    return stop();
  }

  return new AgentApp()
    .onRequest("initialize", () => ({
      protocolVersion: PROTOCOL_VERSION,
      agentInfo: { name: "bb-river-pilot", version: "1.0.0" },
      authMethods: [],
      agentCapabilities: {
        loadSession: true,
        sessionCapabilities: { resume: {}, close: {} },
      },
    }))
    .onRequest("session/new", ({ params }) => open(params))
    .onRequest("session/load", ({ params }) => open(params))
    .onRequest("session/resume", ({ params }) => open(params))
    .onRequest("session/close", ({ params }) => {
      busy.get(params.sessionId)?.abort();
      sessions.delete(params.sessionId);
    })
    .onRequest("session/set_config_option", ({ params }) =>
      change(params.sessionId, params.configId, params.value),
    )
    .onRequest(
      "session/set_model",
      z.object({ sessionId: z.string(), modelId: z.string() }),
      ({ params }) => change(params.sessionId, "model", params.modelId),
    )
    .onRequest("session/prompt", async ({ params, client, signal }) => {
      const s = get(params.sessionId);
      const controller = new AbortController();
      busy.set(params.sessionId, controller);
      try {
        return {
          stopReason: await prompt(
            params,
            client,
            AbortSignal.any([signal, controller.signal]),
            s,
          ),
        };
      } catch (e) {
        throw RequestError.internalError(
          null,
          e instanceof Error ? e.message : "River Pilot failed",
        );
      } finally {
        busy.delete(params.sessionId);
      }
    })
    .onNotification("session/cancel", ({ params }) => {
      busy.get(params.sessionId)?.abort();
    });
}
