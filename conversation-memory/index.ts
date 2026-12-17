import OpenAI from "openai";
import "dotenv/config";

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
  { role: "user", content: "my name is soraj and i love photography" },
];

async function agent() {
  const res = await client.chat.completions.create({
    model: "gemini-3.5-flash-lite",
    messages,
  });
  return res;
}
const res1 = await agent();
const reply1 = res1.choices[0]?.message.content ?? "";
messages.push({ role: "assistant", content: reply1 });

//turn 3
messages.push({
  role: "user",
  content: "Give me 1 tip to get better at my hobby",
});
const res2 = await agent();
const reply2 = res2.choices[0]?.message.content;
messages.push({ role: "assistant", content: reply2 });
console.log(reply2);

//turn 4
messages.push({ role: "user", content: "What was my name again?" });
const res3 = await agent();
const reply3 = res3.choices[0]?.message.content;
console.log(reply3);
