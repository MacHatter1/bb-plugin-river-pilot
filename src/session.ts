import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { SessionConfigOption } from "@agentclientprotocol/sdk/unstable";
import { efforts, models, id } from "./river.ts";

const schema = z.object({
  cwd: z.string(),
  model: z.string().refine((v) => models.some((m) => m.value === v)),
  effort: z.string().refine((v) => efforts.includes(v)),
  thread: id.optional(),
  request: id.optional(),
  question: id.optional(),
  cursor: z.number().int(),
});
export type Session = z.infer<typeof schema>;

export class Store {
  constructor(privateRoot: string) {
    this.root = privateRoot;
  }
  readonly root: string;
  path(key: string) {
    return join(this.root, z.uuid().parse(key) + ".json");
  }
  get(key: string, cwd: string) {
    const data = schema.parse(JSON.parse(readFileSync(this.path(key), "utf8")));
    if (data.cwd !== cwd)
      throw new Error("River session belongs to another working directory.");
    return data;
  }
  save(key: string, s: Session) {
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    const file = this.path(key);
    const tmp = file + "." + randomUUID();
    writeFileSync(tmp, JSON.stringify(schema.parse(s)), {
      mode: 0o600,
      flag: "wx",
    });
    renameSync(tmp, file);
  }
}
export function configure(s: Session, configId: string, value: unknown) {
  if (
    configId === "model" &&
    typeof value === "string" &&
    models.some((m) => m.value === value)
  )
    s.model = value;
  else if (
    configId === "thought_level" &&
    typeof value === "string" &&
    efforts.includes(value)
  )
    s.effort = value;
  else throw new Error("Unsupported River Pilot setting: " + configId);
}

export function settings(s: Session) {
  const configOptions: SessionConfigOption[] = [
    {
      id: "model",
      category: "model",
      name: "Model",
      type: "select",
      currentValue: s.model,
      options: models,
    },
    {
      id: "thought_level",
      category: "thought_level",
      name: "Reasoning",
      type: "select",
      currentValue: s.effort,
      options: efforts.map((value) => ({ value, name: value })),
    },
  ];
  return {
    configOptions,
    models: {
      currentModelId: s.model,
      availableModels: models.map((m) => ({ modelId: m.value, name: m.name })),
    },
  };
}
