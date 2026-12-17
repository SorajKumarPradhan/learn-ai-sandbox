import OpenAI from "openai";
import { readFile, writeFile, rename } from "node:fs/promises";
import "dotenv/config";

type Message = OpenAI.Chat.ChatCompletionMessageParam;
//for production grade memory alloction we need 3 files readMemory writeMemory  trimMemory

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

//
const SESSION_FILE = "session.json";
const MAX_HISTORY = 20;
const SYSTEM_MSG: Message = {
  role: "system",
  content: "you are a concise assistant your name is Jarvis",
};

//loadMemory fn
async function loadMemory(): Promise<Message[]> {
  try {
    const data = JSON.parse(await readFile(SESSION_FILE, "utf-8"));
    return Array.isArray(data) && data.length > 0 ? data : [SYSTEM_MSG];
  } catch {
    return [SYSTEM_MSG];
  }
}

async function saveMemory(messages: Message[]) {
  const temFile = `${SESSION_FILE}.tmp`;
  await writeFile(temFile, JSON.stringify(messages, null, 2));
  await rename(temFile, SESSION_FILE);
}
function trimMemory(messages: Message[]): Message[] {
  if (messages.length <= MAX_HISTORY + 1) return messages;
  const systemMessage = messages[0];
  if (!systemMessage) return messages;

  return [systemMessage, ...messages.slice(-MAX_HISTORY)];
}

async function chat(messages: Message[], userText: string): Promise<string> {
  messages.push({ role: "user", content: userText });

  try {
    const res = await client.chat.completions.create({
      model: "gemini-3.5-flash-lite",
      messages: trimMemory(messages),
    });
    const reply = res.choices[0]?.message.content ?? "";
    messages.push({ role: "assistant", content: reply });
    await saveMemory(messages);
    return reply;
  } catch (err) {
    messages.pop();
    throw err;
  }
}

const messages = await loadMemory();

console.log(await chat(messages, "which type of assistant you are"));
