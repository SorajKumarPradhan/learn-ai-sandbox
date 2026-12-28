# Agentic AI Engineering — Quick Reference

> **Core Mental Model:** LLMs are stateless and never execute code. Your app owns memory, validation, tool execution, and safety.

---

## Phase 1: Foundations

### 1.1 SDK Setup & Resilient Calls

- **Mental model:** Point the OpenAI SDK at Gemini's `baseURL` with `GEMINI_API_KEY`.
- **Key rules:**
  - Always set `timeout` and `maxRetries` on the client so hung networks or temporary 429/5xx errors don't hang your app.
  - Catch `OpenAI.APIError` separately from normal bugs and check `finish_reason === "length"` for cut-off replies.

### 1.2 System Prompts & Thinking Depth

- **Mental model:** `role: "system"` at index `0` sets permanent rules; `role: "user"` is untrusted input.
- **Key rules:**
  - Tune `reasoning_effort` (`minimal`, `low`, `medium`, `high`) to match task difficulty—don't pay for heavy thinking on simple replies.

### 1.3 Memory, Persistence & Rollback

- **Mental model:** The API forgets everything after each call; "memory" is just resending your `messages[]` array.
- **Key rules:**
  - **Atomic saves:** Write to `session.json.tmp` first, then `rename()` over `session.json` so a mid-save crash never corrupts your JSON.
  - **Rollback on error:** Save `snapshotLength = messages.length` before pushing the user prompt; on failure, reset `messages.length = snapshotLength` so two user messages never pile up without an assistant reply.
  - **Trim safely:** Keep index `0` (`system`) and slice the tail so history always starts cleanly on a `user` turn.
  - **Multi-chat UI:** Store chats in a `{ [chatId]: { id, title, updatedAt, messages } }` map; clicking "New Chat" just sets `activeChatId = null` without deleting old threads.

### 1.4 Multimodal Inputs (Images, PDFs & Files)

- **Mental model:** Send heavy bytes to the API once, then save only a tiny summary in disk history.
- **Key rules:**
  - Verify real file types with **magic bytes** (not just file extensions) and enforce byte + character limits.
  - Send images as base64 `image_url`; extract PDF/text locally, wrap in `<document>` tags, and tell the system prompt to treat documents as untrusted data.
  - Always call `parser.destroy()` in `finally` when using `pdf-parse`.
  - Swap base64/document content for a short text summary before calling `saveMemory()`.

### 1.5 Structured Outputs & Intent Routing (Zod)

- **Mental model:** `JSON.parse()` checks syntax; Zod checks shape, allowed values, and TypeScript types.
- **Key rules:**
  - Use `z.enum([...])` to lock fields to exact choices, `.describe()` for field hints, and `.nullable()` instead of `.optional()` in strict JSON Schema mode.
  - Prefer `client.chat.completions.parse()` + `zodResponseFormat()` to parse and validate in one step; use `.safeParse()` when you want `{ success }` instead of thrown errors.
  - Guard against `message.refusal`, missing `message.parsed`, and low `confidence` with a safe fallback route.
  - Keep routers **isolated** (single-turn, small `max_tokens`, never saved into `session.json`).

---

## Phase 2: Tool Engineering

### 2.1 Custom Function Tool Calling

- **Mental model:** Like ordering from a menu—Call 1 asks _which_ tool to run, your code runs it locally, Call 2 turns the raw result into a final answer.
- **Key rules:**
  - Push the **untouched** `aiMsg` into `messages[]` before tool results (preserves `tool_calls` and provider fields like Gemini's `thought_signature`).
  - Every requested tool needs a matching `role: "tool"` message with the exact same `tool_call_id`.
  - Use a single **tool registry** (`defineTool` + `zodFunction` + `Map`) so schema, types (`z.infer`), and execution never drift out of sync.
  - **Golden error rule:** Never crash on bad JSON, failed `safeParse`, unknown tool names, or thrown tool errors—return `{ "error": "..." }` as the tool output so the AI can self-correct.

### 2.2 The Core Agent Loop

- **Mental model:** Replace hardcoded Call 1 / Call 2 with a loop that runs tools until Gemini replies with zero `tool_calls`.
- **Key rules:**
  - Always enforce a hard `MAX_STEPS` brake so a confused model cannot loop forever.
  - Exit condition: `!aiMsg.tool_calls || aiMsg.tool_calls.length === 0`.
  - Roll back the entire turn (`messages.length = snapshotLength`) if an unrecoverable API error happens mid-loop.
  - **Concurrency:** Use `Promise.all` for independent reads or distinct file writes; use sequential `for...of` for same-file edits, deletes, or shell commands (`runCommand`). Never call `.map(async ...)` without `await Promise.all(...)`.

### 2.3 Production Guardrails

- **Mental model:** Wrap `executeToolCall` with 3 brakes—approve risky actions, bound execution time, and cap output size.
- **Key rules:**
  1. **Human approval first:** Prompt `y/n` before destructive or side-effect tools (`runCommand`, deletes). On `n`, return `{ "error": "Denied by user..." }` before starting any work.
  2. **Per-tool timeout:** Race the tool against a timer (clean up `clearTimeout` in `finally`; use `AbortSignal` / process kill for real cancellation).
  3. **Output truncation:** Cap returned strings to `maxChars` + `... [truncated X chars]` so giant logs never blow up your context window or token bill.

---

## Fast Debugging Cheat Sheet

| Symptom                                     | First Thing to Check                                                         |
| :------------------------------------------ | :--------------------------------------------------------------------------- |
| API rejects Step 2 with `400`               | Did you push the untouched `aiMsg` and match every `tool_call_id`?           |
| `messages` has `{}` instead of tool outputs | Missing `await Promise.all(...)` around `.map(async ...)`                    |
| Two `user` turns stuck in `session.json`    | Missing `messages.length = snapshotLength` inside `catch`                    |
| Strict Zod schema rejected by API           | Used `.optional()` instead of `.nullable()`                                  |
| Agent prints nothing after finishing        | Forgot to `console.log` the return value or hit an unhandled `content: null` |
