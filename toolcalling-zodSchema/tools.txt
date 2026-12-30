import openai, { OpenAI } from "openai";
import { zodFunction } from "openai/helpers/zod";
import { readFile } from "node:fs/promises";
import { unknown, z } from "zod";

//schema
interface RegisteredTool<T extends z.ZodObject<z.ZodRawShape>> {
  name: string;
  description: string;
  schema: T;
  execute: (args: z.infer<T>) => Promise<unknown> | unknown;
}

function defineTool<T extends z.ZodObject<z.ZodRawShape>>(
  tool: RegisteredTool<T>,
): RegisteredTool<T> {
  return tool;
}

const getWeatherTool = defineTool({
  name: "getWeather",
  description:
    "get the current weather for a city ,use when the user ask for live data",
  schema: z.object({
    city: z
      .string()
      .trim()
      .min(1)
      .describe("city name ,e.g. bhubaneswar ,london"),
  }),
  execute: async ({ city }) => {
    return { city, temC: 27, condition: "patialy cloudy" };
  },
});

const convertInrToUsdTool = defineTool({
  name: "convertInrToUsd",
  description: "convert a positive indian Rupess(INR) to us dollers(USD)",
  schema: z.object({
    amount: z
      .number()
      .positive()
      .describe("amount in INR must be Greater then zero"),
  }),
  execute: async ({ amount }) => {
    const rate = 93;
    return { inr: amount, usd: Number((amount / rate).toFixed(2)), rate };
  },
});

const readFileTool = defineTool({
  name: "readFile",
  description:
    "read file  from for given file name,use this if the user says to read this file ",
  schema: z.object({
    fileName: z
      .string()
      .trim()
      .min(1)
      .describe("name of the file,e.g. index.tx,hello.txt ,bun.lock"),
  }),
  execute: async ({ fileName }) => {
    const data = JSON.stringify(await readFile(fileName, "utf-8"));
    return data;
  },
});

const toolList = [getWeatherTool, convertInrToUsdTool, readFileTool] as const;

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

export async function executeTool(
  name: string,
  rawArguments: string,
): Promise<string> {
  const tool = toolRegistry.get(name);
  if (!tool) {
    return JSON.stringify({
      error: `unknown tool ${name}`,
    });
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawArguments);
  } catch {
    return JSON.stringify({ error: "arguments were not valid JSON" });
  }

  const check = tool.schema.safeParse(parsedJson);
  if (!check.success) {
    const issue = check.error.issues[0];
    return JSON.stringify({
      error: `Invalid arguments for "${name}": ${issue?.path.join(".") || "input"} - ${issue?.message}`,
    });
  }
  try {
    const results = await tool.execute(check.data);
    return JSON.stringify(results);
  } catch (err) {
    return JSON.stringify({
      error: `Tool "${name}" failed: ${err instanceof Error ? err.message : "Unknown error"}`,
    });
  }
}
