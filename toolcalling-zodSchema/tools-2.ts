import { execFile } from "node:child_process";

import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "node:readline/promises";
import { promisify } from "node:util";
import type OpenAI from "openai";
import { zodFunction } from "openai/helpers/zod";
import { z } from "zod";

const execFileAsync = promisify(execFile);
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_OUTPUT_CHARS = 4_000;

export interface ToolContext {
  signal: AbortSignal;
}

export type ApprovalHandler = (
  toolName: string,
  args: unknown,
) => Promise<boolean>;

interface RegisteredTool<T extends z.ZodObject<z.ZodRawShape>> {
  name: string;
  description: string;
  schema: T;
  requiredApproval?: boolean;
  timeoutMs?: number;
  maxOutputChars?: number;
  execute: (args: z.infer<T>, ctx: ToolContext) => Promise<unknown> | unknown;
}

function defineTool<T extends z.ZodObject<z.ZodRawShape>>(
  tool: RegisteredTool<T>,
): RegisteredTool<T> {
  return tool;
}

let approvalQueue: Promise<unknown> = Promise.resolve();

function defaulCliApproval(toolName: string, args: unknown): Promise<boolean> {
  const runPrompt = async (): Promise<boolean> => {
    const rl = createInterface({ input, output });
    try {
      const preview = JSON.stringify(args);
      const ans = await rl.question(
        `\n [APPROVAL REQUESTED] Allow ${toolName} {preview} ? (y/n)`,
      );

      return ans.trim().toLowerCase() === "y";
    } finally {
      rl.close();
    }
  };

  const result = approvalQueue.then(runPrompt, runPrompt);
  approvalQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function runWithTimeout<T>(
  task: (signal: AbortSignal) => Promise<T> | T,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const abortPromise = new Promise<never>((_, rejects) => {
    timer = setTimeout(() => {
      const timeourError = new Error(`tool time out after ${timeoutMs}ms`);
      controller.abort(timeourError);
      rejects(timeourError);
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      Promise.resolve().then(() => task(controller.signal)),
      abortPromise,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function torncateOutput(text: string, maxChar: number): string {
  if (text.length <= maxChar) return text;
  const omitted = text.length - maxChar;
  return `${text.slice(0, maxChar)} \n... [torncated ${omitted} chars]`;
}

//define tool

const convertInrToUsdTool = defineTool({
  name: "convertInrToUsd",
  description:
    "Convert a positive Indian Rupee (INR) amount into US Dollars (USD).",
  schema: z.object({
    amount: z
      .number()
      .positive()
      .describe("Amount in INR, must be greater than zero"),
  }),
  timeoutMs: 2_000,
  execute: async ({ amount }) => {
    const rate = 85;
    return { inr: amount, usd: Number((amount / rate).toFixed(2)), rate };
  },
});
const ALLOWED_COMMANDS = ["ls", "pwd", "node", "bun", "git"] as const;
const runCommandTool = defineTool({
  name: "runCommand",
  description:
    "Run a safe developer command (ls, pwd, git, node, or bun) in the project directory. Always requires user approval.",
  schema: z.object({
    command: z
      .enum(ALLOWED_COMMANDS)
      .describe("allowed executable name (no shell command)"),
    args: z
      .array(z.string())
      .describe('List of command arguments, e.g. ["status", "-s"]'),
  }),
  requiredApproval: true,
  timeoutMs: 5_000,
  maxOutputChars: 1_500,
  execute: async ({ command, args }, { signal }) => {
    // execFile skips spawning a shell by default and terminates on signal abort
    const { stdout, stderr } = await execFileAsync(command, args, {
      signal,
      maxBuffer: 512 * 1024, // 512 KB RAM safety cap before truncation
      encoding: "utf-8",
    });
    return { stdout: stdout.trim(), stderr: stderr.trim() };
  },
});

const toolList = [convertInrToUsdTool, runCommandTool] as const;

const toolRegistry = new Map<
  string,
  RegisteredTool<z.ZodObject<z.ZodRawShape>>
>(
  toolList.map((tool) => [
    tool.name,
    tool as RegisteredTool<z.ZodObject<z.ZodRawShape>>,
  ]),
);

export const toolsForApi: OpenAI.Chat.ChatCompletionTool[] = toolList.map(
  (tool) =>
    zodFunction({
      name: tool.name,
      description: tool.description,
      parameters: tool.schema,
    }),
);
// 4. Guardrailed Dispatcher (Drop-In Compatible With Step 2.2)

async function executeToolCall(
  toolName: string,
  RawArgs: string,
  options?: { onApprove?: ApprovalHandler },
): Promise<string> {
  const tool = toolRegistry.get(toolName);
  if (!tool) {
    return JSON.stringify({ error: `unknow tool ${toolName}.` });
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(RawArgs);
  } catch {
    return JSON.stringify({ error: "arguments were not valid json" });
  }

  const check = tool.schema.safeParse(parsedJson);

  if (!check.success) {
    const issue = check.error.issues[0];
    return JSON.stringify({
      error: `Invalid arguments for ${toolName} : ${issue?.path.join(".") || "input"} - ${issue?.message}`,
    });
  }

  if (tool.requiredApproval) {
    const approve = options?.onApprove ?? defaulCliApproval;
    const allowed = await approve(toolName, check.data);
    if (!allowed) {
      return JSON.stringify({
        error:
          "user denied execution of ${toolName} . do not retry until the user asks.",
      });
    }
  }

  const timeoutMs = tool.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxOutputChars = tool.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;

  try {
    const result = await runWithTimeout(
      (signal) => tool.execute(check.data, { signal }),
      timeoutMs,
    );

    const serialized =
      typeof result === "string" ? result : JSON.stringify(result);

    return torncateOutput(serialized, maxOutputChars);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? `Tool "${toolName}" timed out after ${timeoutMs}ms`
          : err.message
        : String(err);

    return JSON.stringify({ error: `Tool "${toolName}" failed: ${message}` });
  }
}
export const executeTool = executeToolCall;
