import "dotenv/config";
import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";

const client = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY,
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
  timeout: 15_000,
  maxRetries: 2,
});

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MIN_CONFIDENCE = 0.7;

// ---------------------------------------------------------------------------
// 1. Strict Zod Blueprint (nullable instead of optional + field descriptions)
// ---------------------------------------------------------------------------
const RouteSchema = z.object({
  route: z.enum(["billing", "order_status", "tech_support", "general"]),
  orderId: z
    .string()
    .nullable()
    .describe("Order number like ORD-1234 if mentioned, otherwise null."),
  confidence: z
    .number()
    .describe("Confidence score between 0.0 and 1.0 for the chosen route."),
  reason: z
    .string()
    .describe("One short sentence explaining why this route fits."),
});

type RouteDecision = z.infer<typeof RouteSchema>;

// Safe fallback returned whenever the model refuses, truncates, or errors
const FALLBACK_ROUTE: RouteDecision = {
  route: "general",
  orderId: null,
  confidence: 0,
  reason: "Fallback triggered due to low confidence or routing error.",
};

// ---------------------------------------------------------------------------
// 2. Isolated Router Function (single-turn, never pollutes chat history)
// ---------------------------------------------------------------------------
async function classifyIntent(userMessage: string): Promise<RouteDecision> {
  try {
    const completion = await client.chat.completions.parse({
      model: MODEL,
      max_tokens: 200, // routing JSON is tiny; cap output for speed and cost
      messages: [
        {
          role: "system",
          content:
            "Classify the user message into the single best support route. Return null for orderId if none is provided.",
        },
        { role: "user", content: userMessage },
      ],
      response_format: zodResponseFormat(RouteSchema, "intent_route"),
    });

    const message = completion.choices[0]?.message;

    // Guard 1: Model explicitly refused
    if (message?.refusal) {
      console.warn(`Router refusal: ${message.refusal}`);
      return FALLBACK_ROUTE;
    }

    // Guard 2: Missing parsed payload
    if (!message?.parsed) {
      return FALLBACK_ROUTE;
    }

    // Guard 3: Low confidence -> downgrade safely to general
    if (message.parsed.confidence < MIN_CONFIDENCE) {
      return {
        ...message.parsed,
        route: "general",
        reason: `Low confidence (${message.parsed.confidence}); routed to general.`,
      };
    }

    return message.parsed;
  } catch (err) {
    if (err instanceof Error && err.name === "LengthFinishReasonError") {
      console.error("Router output was truncated at max_tokens.");
    } else if (err instanceof OpenAI.APIError) {
      console.error(
        `Router API error (${err.status ?? "unknown"}): ${err.message}`,
      );
    } else {
      console.error("Router validation/unexpected error:", err);
    }
    return FALLBACK_ROUTE;
  }
}

// ---------------------------------------------------------------------------
// 3. Deterministic Dispatch (plain TypeScript takes over from here)
// ---------------------------------------------------------------------------
async function handleUserMessage(userMessage: string) {
  const decision = await classifyIntent(userMessage);
  console.log(`\nInput: "${userMessage}"`);
  console.log("Decision:", decision);

  switch (decision.route) {
    case "billing":
      console.log("-> Dispatching to Billing workflow...");
      break;
    case "order_status":
      console.log(
        `-> Looking up order: ${decision.orderId ?? "ask user for order ID"}`,
      );
      break;
    case "tech_support":
      console.log("-> Dispatching to Tech Support diagnostics...");
      break;
    case "general":
      console.log("-> Handling with General Chat assistant...");
      break;
  }
}

// Test 3 different messages in one run
await handleUserMessage("I was charged twice for my subscription this month.");
await handleUserMessage(
  "Where is my package ORD-9842? It was supposed to arrive yesterday.",
);
await handleUserMessage("Hey, quick question about something weird.");
