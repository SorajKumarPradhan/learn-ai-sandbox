import { resolve } from "node:dns";
import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "readline/promises";

async function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeOut = new Promise<never>((_, reject) => {
    setTimeout(() => {
      return reject(new Error(`tool timeout after ${ms}ms`));
    }, ms);
  });
  try {
    return Promise.race([task, timeOut]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
//truncate
function truncateOutput(text: string, maxChar = 120): string {
  if (text.length <= maxChar) return text;
  const omitted = text.length - maxChar;
  return `${text.slice(0, maxChar)}\n... [truncated ${omitted} chars]`;
}

async function askApproval(toolName: string, detail: string): Promise<boolean> {
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(`\nAllow ${toolName} ${detail} ? (y/n):`);
    return answer.trim().toLowerCase() === "y";
  } finally {
    rl.close();
  }
}

async function runSafeDemo(
  toolName: string,
  inputText: string,
): Promise<string> {
  if (toolName === "runCommand") {
    const approval = await askApproval(toolName, JSON.stringify(inputText));
    if (!approval) {
      return JSON.stringify({ error: `denied by user do not try this again` });
    }
  }
  try {
    const rawResult = await withTimeout(
      new Promise<string>((resolve) =>
        setTimeout(
          () => resolve(`output for ${inputText}:${"x".repeat(500)}`),
          5000,
        ),
      ),
      2000,
    );
    return truncateOutput(rawResult, 200);
  } catch (err) {
    return JSON.stringify({
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

console.log(await runSafeDemo("runCommand", "bun run build"));
