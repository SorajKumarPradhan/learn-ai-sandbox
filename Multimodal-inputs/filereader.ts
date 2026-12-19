import "dotenv/config";
import { readFileSync } from "node:fs";
import OpenAI from "openai";
import { PDFParse } from "pdf-parse";

const buffer = readFileSync("sample5.pdf");
const parser = new PDFParse({ data: buffer });
const pdf = await parser.getText();
await parser.destroy();

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

const fileText = readFileSync("data.csv", "utf-8");

const res = await client.chat.completions.create({
  model: "gemini-3.5-flash-lite",
  messages: [
    {
      role: "user",
      content: `<document name="notes.pdf">\n${pdf.text}\n</document>\n\nfind out a secret code inside this pdf.`,
    },
  ],
});

console.log(res.choices[0]?.message?.content ?? "");
