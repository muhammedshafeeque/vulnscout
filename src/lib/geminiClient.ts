import { GoogleGenerativeAI, type GenerateContentRequest } from "@google/generative-ai";
import { geminiLimiter } from "./rateLimiter.js";
import { withRetry } from "./retry.js";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY ?? "");

export interface GeminiOptions {
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  systemInstruction?: string;
  thinkingBudget?: number; // -1 = auto/dynamic
}

/**
 * Call Gemini with rate limiting + retry.
 * Used for: large scan output analysis, report generation, finding correlation.
 */
export async function askGemini(content: string, opts: GeminiOptions = {}): Promise<string> {
  const {
    model = "gemini-2.0-flash",
    temperature = 0.2,
    maxOutputTokens = 8192,
    systemInstruction,
    thinkingBudget = -1, // auto thinking by default
  } = opts;

  const modelInstance = genAI.getGenerativeModel({
    model,
    systemInstruction,
    generationConfig: {
      temperature,
      maxOutputTokens,
    },
  });

  return geminiLimiter.wrap(() =>
    withRetry(async () => {
      const request: GenerateContentRequest = {
        contents: [{ role: "user", parts: [{ text: content }] }],
      };

      // Enable thinking for non-flash model or if explicitly requested
      if (thinkingBudget !== 0 && model.includes("flash")) {
        // gemini-2.0-flash supports thinking
        (request as any).generationConfig = {
          temperature,
          maxOutputTokens,
          thinkingConfig: { thinkingBudget: thinkingBudget === -1 ? undefined : thinkingBudget },
        };
      }

      const result = await modelInstance.generateContent(request);
      const text = result.response.text();
      if (!text) throw new Error("Gemini returned empty response");
      return text;
    }),
  );
}
