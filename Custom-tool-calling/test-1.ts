import { OpenAI } from "openai/client.js";
import "dotenv/config";

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

const messages: OpenAI.ChatCompletionMessageParam[] = [
  {
    role: "assistant",
    content: "do not change anything give me ans same as tool call ans",
  },
  {
    role: "user",
    content: "100 rupess in dollers",
  },
];

function cashConverter(amount: number) {
  const res = amount / 93;
  return res;
}

const tools: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "cashConverter",
      description: "change the rupess to dollers",
      parameters: {
        type: "object",
        properties: {
          amount: {
            type: "number",
          },
        },
        required: ["amount"],
      },
    },
  },
];

const res = await client.chat.completions.create({
  model: "gemini-3.5-flash-lite",
  messages,
  tools,
});

const aiMsg = res.choices[0]?.message;
const call = aiMsg?.tool_calls?.[0];

if (call && call.type === "function") {
  const args = JSON.parse(call.function.arguments);
  console.log("Tool requested:", call.function.name, args);
  const results = cashConverter(args.amount);
  messages.push(aiMsg);
  messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(results),
  });
  const res2 = await client.chat.completions.create({
    model: "gemini-3.5-flash-lite",
    messages,
    tools,
  });
  console.log("tool is called");
  console.log("AI:", res2.choices[0]?.message?.content);
} else {
  console.log("AI:", aiMsg?.content);
}
console.log(JSON.stringify(messages, null, 2));
