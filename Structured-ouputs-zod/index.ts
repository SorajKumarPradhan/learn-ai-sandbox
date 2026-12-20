import OpenAI from "openai";
import { z } from "zod";
import { zodResponseFormat } from "openai/helpers/zod.mjs";
import type { Items } from "openai/resources/conversations.mjs";

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
});

const gadgetSchema = z.object({
  item: z.string(),
  amount: z.string(),
  img_url: z.string(),
  processor: z.string(),
  company: z.string(),
  category: z.enum(["laptop", "mobile", "earphones", "other"]),
  shortNote: z.string(),
});

async function expenseAgent(prompt: string) {
  const res = await client.chat.completions.create({
    model: "gemini-3.5-flash-lite",
    messages: [{ role: "user", content: prompt }],
    response_format: zodResponseFormat(gadgetSchema, "gadget_entry"),
  });

  const raw = res.choices[0]?.message.content ?? "{}";
  const product = gadgetSchema.parse(JSON.parse(raw));
  console.log(
    `productName:${product.item}
     img:${product.img_url}
     processor:${product.processor}
     price:${product.amount}
     company:${product.company}
     this product is for ${product.category}
     shotnote:${product.shortNote}

    `,
  );
}

for (let i = 1; i <= 10; i++) {
  expenseAgent(`find a laptop under ${i * 1000}$`);
}
