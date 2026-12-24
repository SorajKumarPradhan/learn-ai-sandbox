import "dotenv/config";
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

// 1. Your normal JS function (the AI cannot run this on its own)
function getWeather(city: string) {
  return { city, tempC: 27, condition: "Clear sky" };
}

// 2. The "menu" telling Gemini what tool exists and what input it needs
const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "getWeather",
      description: "Get the current weather for a city",
      parameters: {
        type: "object",
        properties: { city: { type: "string" } },
        required: ["city"],
      },
    },
  },
];

const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
  { role: "user", content: "what is the weather in balasore" },
];

// 3. Call 1: Gemini reads the menu and asks us to run getWeather
const res1 = await client.chat.completions.create({
  model: "gemini-3.5-flash-lite",
  messages,
  tools,
});

const aiMsg = res1.choices[0]!.message;
const call = aiMsg.tool_calls?.[0];

if (call && call.type === "function") {
  const args = JSON.parse(call.function.arguments);
  const result = getWeather(args.city); // OUR code runs the function

  // 4. Call 2: Send the result back so Gemini can write the final answer
  messages.push(aiMsg);
  messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(result),
  });

  const res2 = await client.chat.completions.create({
    model: "gemini-3.5-flash-lite",
    messages,
    tools,
  });
  console.log("AI:", res2.choices[0]?.message?.content);
} else {
  console.log("AI:", aiMsg.content);
}
