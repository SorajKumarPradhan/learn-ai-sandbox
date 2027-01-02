import OpenAI from "openai";
import "dotenv/config";
import { zodFunction } from "openai/helpers/zod.mjs";
import { string, z } from "zod";

const apiKey = process.env.GEMINI_API_KEY;
type Message = OpenAI.Chat.ChatCompletionMessageParam;
const MAX_STEPS = 8;
if (!apiKey) {
  console.error("Api key not set in env");
  process.exit(1);
}
const client = new OpenAI({
  apiKey,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
});

interface RegisterTool<
  T extends z.ZodObject<z.ZodRawShape> = z.ZodObject<z.ZodRawShape>,
> {
  name: string;
  description: string;
  tags: string[];
  schema: T;
  execute: (args: z.infer<T>) => Promise<unknown> | unknown;
}

function defineTool<T extends z.ZodObject<z.ZodRawShape>>(
  tool: RegisterTool<T>,
): RegisterTool {
  return tool as RegisterTool;
}

const hiddenCatalog: RegisterTool[] = [
  defineTool({
    name: "convertInrToUsd",
    description: "convert the indian Rupee (INR) amount to USD  ",
    tags: ["currency", "money", "inr", "usd", "convert", "price"],
    schema: z.object({
      amount: z.number().positive().describe("amount in rupees"),
    }),
    execute: ({ amount }) => ({
      inr: amount,
      usd: Number(amount / 93).toFixed(2),
    }),
  }),
  defineTool({
    name: "getweather",
    description: "get live weather for a city",
    tags: ["weather", "temperature", "city", "forcast"],
    schema: z.object({
      city: z.string().min(1).describe("city name , e.g balasore ,london"),
    }),
    execute: ({ city }) => ({ city, tempC: 27, condition: "Clear sky" }),
  }),
  defineTool({
    name: "sendEmail",
    description: "send a short email notification to recipant",
    tags: ["email", "mail", "notify", "customer"],
    schema: z.object({
      to: z.string().min(1),
      subject: z.string().min(1),
    }),
    execute: ({ to, subject }) => ({ sent: true, to, subject }),
  }),
  defineTool({
    name: "createInvoice",
    description: "Generate a PDF invoice number for a customer.",
    tags: ["invoice", "billing", "receipt", "pdf"],
    schema: z.object({
      customerName: z.string().min(1),
      totalInr: z.number().positive(),
    }),
    execute: ({ customerName, totalInr }) => ({
      invoiceId: "INV-901",
      customerName,
      totalInr,
    }),
  }),
];

const catalogMap = new Map(hiddenCatalog.map((t) => [t.name, t]));

async function runDynamicAgent(userPrompt: string): Promise<string> {
  const loadedToolNames = new Set<string>();
  const searchToolDef = defineTool({
    name: "searchTools",
    description:
      "search the hidden tool catalog  by keywords and load a matching tool so the you can call them on next step  ",
    tags: [],
    schema: z.object({
      query: z
        .string()
        .min(1)
        .describe("short keywords describing capabilites you need"),
    }),
    execute: ({ query }) => {
      const words = query
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length >= 3);

      const matches = hiddenCatalog
        .map((tool) => {
          const hayStack =
            `${tool.name}${tool.description} ${tool.tags.join(" ")}`.toLowerCase();
          const score = words.reduce(
            (sum, w) => sum + (hayStack.includes(w) ? 1 : 0),
            0,
          );
          return { tool, score };
        })
        .filter((m) => m.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((m) => m.tool);

      if (matches.length === 0) {
        return { loaded: [], message: "no matching tools exists in catalog" };
      }
      for (const tool of matches) loadedToolNames.add(tool.name);

      return {
        loaded: matches.map((t) => ({
          name: t.name,
          description: t.description,
        })),
        note: "these tools are unlocked and ready to call on next turn",
      };
    },
  });

  function getActiveToolsForAPi() {
    const active: RegisterTool[] = [searchToolDef];
    for (const name of loadedToolNames) {
      const tool = catalogMap.get(name);
      if (tool) active.push(tool);
    }
    return active.map((t) => {
      return zodFunction({
        name: t.name,
        description: t.description,
        parameters: t.schema,
      });
    });
  }

  const messages: Message[] = [
    {
      role: "system",
      content:
        "you are helpful assistant. you start with only searchTools ,Whenever you need a capability you don't see yet, call searchTools first to load it, then call the loaded tool",
    },
    { role: "user", content: userPrompt },
  ];

  for (let step = 1; step <= MAX_STEPS; step++) {
    console.log(`Step:${step}`);
    const activeTools = getActiveToolsForAPi();
    console.log(
      `\n[Step ${step}] Sending ${activeTools.length} tool(s): [${["searchTools", ...loadedToolNames].join(", ")}]`,
    );

    const res = await client.chat.completions.create({
      model: "gemini-3.5-flash-lite",
      messages,
      tools: activeTools,
    });
    const aiMsg = res.choices[0]?.message;
    if (!aiMsg) throw new Error("Empty model response.");
    messages.push(aiMsg);
    const toolCalls = aiMsg.tool_calls ?? [];
    if (toolCalls.length === 0) {
      return aiMsg.content ?? "";
    }

    for (const call of toolCalls) {
      if (call.type !== "function") continue;
      const tool =
        call.function.name === "searchTools"
          ? searchToolDef
          : loadedToolNames.has(call.function.name)
            ? catalogMap.get(call.function.name)
            : undefined;

      let output: string;
      if (!tool) {
        output = JSON.stringify({
          error: `Tool "${call.function.name}" is not loaded. Call searchTools first.`,
        });
      } else {
        const parsed = tool.schema.safeParse(
          JSON.parse(call.function.arguments),
        );
        output = parsed.success
          ? JSON.stringify(tool.execute(parsed.data))
          : JSON.stringify({
              error: parsed.error.issues[0]?.message ?? "Invalid args",
            });
      }
      console.log(
        `  [Call] ${call.function.name}(${call.function.arguments}) -> ${output}`,
      );
      messages.push({ role: "tool", tool_call_id: call.id, content: output });
    }
  }
  throw new Error("Hit MAX_STEPS without a final answer.");
}

const prompt =
  process.argv.slice(2).join(" ") ||
  "Please refund order ORD-4410 because it arrived damaged.";
console.log("User:", prompt);
console.log("\nAI:", await runDynamicAgent(prompt));
