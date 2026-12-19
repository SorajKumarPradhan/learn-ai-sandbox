import OpenAI from "openai";
import "dotenv/config";
import { readFileSync } from "node:fs";

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

const base64Image = readFileSync("./img/pumpkin.png").toString("base64");

async function chatAgent(prompt: string) {
  const res = await client.chat.completions.create({
    model: "gemini-3.5-flash-lite",
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: prompt,
          },
          {
            type: "image_url",
            image_url: {
              url: `data:image/png;base64,${base64Image}`,
            },
          },
        ],
      },
    ],
  });
  const reply = res.choices[0]?.message.content;
  console.log(reply);
}

chatAgent("how many tomatos you see in this picture");
