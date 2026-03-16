import { Mistral } from "@mistralai/mistralai";
import { mistralLimiter } from "./rateLimiter.js";
import { withRetry } from "./retry.js";

const client = new Mistral({
  apiKey: process.env.MISTRAL_API_KEY ?? "",
});

export interface MistralMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface MistralOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  systemPrompt?: string;
}

/**
 * Call Mistral with rate limiting + retry.
 * Used for: CVE lookups, threat intel, tool selection, fast parallel queries.
 */
export async function askMistral(
  prompt: string,
  opts: MistralOptions = {},
): Promise<string> {
  const {
    model = "mistral-large-latest",
    temperature = 0.1,
    maxTokens = 4096,
    systemPrompt,
  } = opts;

  const messages: MistralMessage[] = [];
  if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
  messages.push({ role: "user", content: prompt });

  return mistralLimiter.wrap(() =>
    withRetry(async () => {
      const result = await client.chat.complete({
        model,
        temperature,
        maxTokens,
        messages,
      });
      const content = result.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error("Mistral returned no content");
      return content;
    }),
  );
}

/**
 * Run multiple Mistral queries in parallel, all rate-limited.
 */
export async function askMistralParallel(
  queries: Array<{ prompt: string; opts?: MistralOptions }>,
): Promise<string[]> {
  return Promise.all(queries.map(({ prompt, opts }) => askMistral(prompt, opts)));
}
