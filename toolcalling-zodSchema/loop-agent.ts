import { OpenAI } from "openai";
import "dotenv/config";
import { executeTool, toolsForApi } from "./tools";

const apiKey = process.env.GEMINI_API_KEY;
type Message = OpenAI.Chat.ChatCompletionMessageParam;
if (!apiKey) {
  console.error("llm api key not set in env");
  process.exit(1);
}

const client = new OpenAI({
  apiKey,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MAX_STEPS = 6;
const SYSYTEM_PROMPT: Message = {
  role: "system",
  content:
    "you are a helpful assistant have tools to use.use these tools for precise ans  .give the user accurate data",
};

async function runAgent(messages: Message[], prompt: string): Promise<string> {
  const snapShot = messages.length;
  if (!prompt) {
    console.error("you send a empty prompt!");
  }
  messages.push({
    role: "user",
    content: prompt,
  });

  try {
    for (let step = 1; step <= MAX_STEPS; step++) {
      console.log(`steps:${step}`);
      const res = await client.chat.completions.create({
        model,
        messages,
        tools: toolsForApi,
      });

      const aiMsg = res.choices[0]?.message;
      if (!aiMsg) {
        throw new Error("agent send a empty message");
      }

      messages.push(aiMsg);
      const toolCalls = aiMsg.tool_calls ?? [];
      if (toolCalls.length === 0) {
        return aiMsg.content ?? "";
      }
      const toolresults = await Promise.all(
        toolCalls.map(async (call) => {
          if (call.type !== "function") {
            return {
              role: "tool" as const,
              tool_call_id: call.id,
              content: JSON.stringify({ error: "unsupported tool call" }),
            };
          }
          const output = await executeTool(
            call.function.name,
            call.function.arguments,
          );
          console.log(`toolResult:${output}`);

          return {
            role: "tool" as const,
            tool_call_id: call.id,
            content: output,
          };
        }),
      );
      messages.push(...toolresults);
    }
    throw new Error(`agent reached MAX STEPS ${MAX_STEPS} without finishing`);
  } catch (err) {
    messages.length = snapShot;
    throw err;
  }
}

const messages: Message[] = [SYSYTEM_PROMPT];
const ans = await runAgent(
  messages,
  "print contents of learn.txt and give me the secret code also tell me what is weather in bbsr today",
);
console.log(`AI:${ans}`);
console.log(JSON.stringify(messages, null, 2));
