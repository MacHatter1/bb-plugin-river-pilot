import { levels } from "./levels.ts";
import { execFile } from "node:child_process";
import { z } from "zod";
import { pilot } from "./pilot.ts";

export type Cli = (args: string[], input?: string) => Promise<unknown>;

export const cli: Cli = (args, input = "") =>
  new Promise((resolve, reject) => {
    const child = execFile(
      pilot,
      ["daemon", "cli", "--json", ...args],
      {
        timeout: 20000,
        killSignal: "SIGKILL",
        maxBuffer: 32 * 1024 * 1024,
        encoding: "utf8",
      },
      (err, stdout, stderr) => {
        if (err) {
          const hint =
            err.code === 69
              ? " Open River Pilot once to start its daemon."
              : "";
          reject(
            new Error(
              "River Pilot " +
                args[0] +
                " failed. " +
                (stderr.trim() || err.message).slice(0, 1000) +
                hint,
            ),
          );
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error("River Pilot returned invalid JSON for " + args[0]));
        }
      },
    );
    child.stdin?.on("error", (e) => {
      if ((e as NodeJS.ErrnoException).code !== "EPIPE") reject(e);
    });
    child.stdin?.end(input);
  });

export const models = [
  { value: "river/moonshotai/Kimi-K3.1-Pro", name: "Kimi K3.1 Pro" },
  {
    value: "river/deepseek-ai/DeepSeek-V4.1-Flash-1214",
    name: "DeepSeek V4.1 Flash 1214",
  },
];
export const efforts: string[] = [...levels];
export const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/);
export const sent = z.object({ threadId: id, requestId: id });
const question = z.object({
  id,
  question: z.string(),
  options: z.array(z.string()).nullish(),
});
const questions = z.array(question).nonempty();
const hold = z.object({ threadId: id, id });
export const status = z.object({
  state: z.string(),
  outcome: z.string().nullish(),
  reply: z.string().nullish(),
  replyId: z.string().nullish(),
  thread: z.object({ queuePaused: z.boolean().optional() }).nullish(),
  approval: hold.extend({ text: z.string().min(1) }).nullish(),
  question: hold
    .extend({
      request: z.object({ questions }).nullish(),
      questions: questions.optional(),
    })
    .nullish(),
});
export type Hold = NonNullable<z.infer<typeof status>["question"]>;
export function ask(item: Hold) {
  const batch = questions.parse(item.request?.questions ?? item.questions);
  const text = batch
    .map((q, i) =>
      [
        (batch.length > 1 ? i + 1 + ". " : "") + q.question,
        ...(q.options ?? []).map((v, j) => "  " + (j + 1) + ". " + v),
      ].join("\n"),
    )
    .join("\n\n");
  return {
    text:
      text +
      "\n\nReply here with " +
      (batch.length > 1 ? "one answer per line" : "your answer") +
      " (option numbers or text). Use /stop to cancel.",
    answers(input: string) {
      const lines = batch.length === 1 ? [input] : input.split(/\r?\n/);
      if (lines.length !== batch.length || lines.some((x) => !x.trim()))
        throw new Error("Please give one nonempty answer per question.");
      return JSON.stringify(
        Object.fromEntries(
          batch.map((q, i) => {
            const value = lines[i].trim();
            const options = q.options ?? [];
            const indices = value.split(",").map((x) => x.trim());
            const selected =
              options.length && indices.every((x) => /^\d+$/.test(x))
                ? [
                    ...new Set(
                      indices.map((x) => {
                        const choice = options[Number(x) - 1];
                        if (choice === undefined)
                          throw new Error("Option number is out of range.");
                        return choice;
                      }),
                    ),
                  ]
                : [];
            return [
              q.id,
              { selected, text: selected.length ? "" : value, skipped: false },
            ];
          }),
        ),
      );
    },
  };
}

const page = z.object({
  items: z.array(
    z.object({
      seq: z.number().int(),
      id: z.string(),
      kind: z.string(),
      text: z.string().nullish(),
      state: z.string().nullish(),
    }),
  ),
  before: z.number().nullish(),
});
export async function transcript(
  run: Cli,
  threadId: string,
  since?: number,
  includeBoundaryPage = false,
) {
  const items: z.infer<typeof page>["items"] = [];
  let before: number | undefined;
  for (;;) {
    const part = page.parse(
      await run(
        ["call", "-"],
        JSON.stringify({ request: "transcript_page", threadId, before }),
      ),
    );
    items.unshift(
      ...part.items.filter(
        (i) => includeBoundaryPage || since === undefined || i.seq > since,
      ),
    );
    if (
      since === undefined ||
      !part.items.length ||
      part.items[0].seq <= since ||
      part.before == null
    )
      break;
    if (before !== undefined && part.before >= before)
      throw new Error("Invalid River Pilot page cursor");
    before = part.before;
  }
  return items;
}
