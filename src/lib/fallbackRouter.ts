/**
 * Fallback Router — detects backend failures and routes to next available AI
 *
 * Priority chain for agents:
 *   Claude Agent SDK → Claude Direct API → Mistral → Gemini
 *
 * Priority chain for intel: Mistral → Gemini
 * Priority chain for docs:  Gemini → Mistral
 */

export type BackendName = "claude-sdk" | "claude-api" | "mistral" | "gemini";

/** Returns true if the error means "auth failed / not logged in / no key" */
export function isAuthError(err: unknown): boolean {
  const msg = errorMessage(err);
  return (
    msg.includes("Not logged in") ||
    msg.includes("Please run /login") ||
    msg.includes("ANTHROPIC_API_KEY") ||
    msg.includes("authentication_error") ||
    msg.includes("Invalid API key") ||
    msg.includes("401") ||
    msg.includes("403") ||
    (err instanceof Error && "status" in err && (err as any).status === 401)
  );
}

/** Returns true if the error is a rate-limit / quota exhaustion */
export function isRateLimitError(err: unknown): boolean {
  const msg = errorMessage(err);
  return (
    msg.includes("rate_limit") ||
    msg.includes("rate limit") ||
    msg.includes("429") ||
    msg.includes("quota") ||
    (err instanceof Error && "status" in err && (err as any).status === 429)
  );
}

/** Returns true if the error is a missing / invalid API key for a specific service */
export function isMissingKey(service: "mistral" | "gemini" | "anthropic"): boolean {
  const envMap = {
    anthropic: process.env.ANTHROPIC_API_KEY,
    mistral: process.env.MISTRAL_API_KEY,
    gemini: process.env.GEMINI_API_KEY,
  };
  return !envMap[service];
}

/** Returns true if this error warrants trying the next backend */
export function shouldFallback(err: unknown): boolean {
  return isAuthError(err) || isRateLimitError(err) || isUnavailableError(err);
}

function isUnavailableError(err: unknown): boolean {
  const msg = errorMessage(err);
  return (
    msg.includes("overloaded") ||
    msg.includes("529") ||
    msg.includes("503") ||
    msg.includes("service unavailable") ||
    msg.includes("ECONNREFUSED") ||
    msg.includes("ENOTFOUND") ||
    (err instanceof Error && "status" in err &&
      ((err as any).status === 529 || (err as any).status === 503))
  );
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message.toLowerCase();
  if (typeof err === "string") return err.toLowerCase();
  return String(err).toLowerCase();
}

/** Try backends in sequence, skipping those that fail with a fallback-worthy error */
export async function runWithFallback<T>(
  backends: Array<{ name: BackendName; run: () => Promise<T> }>,
  label = "agent",
): Promise<T> {
  let lastError: unknown;

  for (const backend of backends) {
    // Skip if we know the key is missing
    if (backend.name === "claude-sdk" && isMissingKey("anthropic")) {
      console.warn(`  [FALLBACK] Skipping ${backend.name} — ANTHROPIC_API_KEY not set`);
      continue;
    }
    if (backend.name === "claude-api" && isMissingKey("anthropic")) {
      console.warn(`  [FALLBACK] Skipping ${backend.name} — ANTHROPIC_API_KEY not set`);
      continue;
    }
    if (backend.name === "mistral" && isMissingKey("mistral")) {
      console.warn(`  [FALLBACK] Skipping ${backend.name} — MISTRAL_API_KEY not set`);
      continue;
    }
    if (backend.name === "gemini" && isMissingKey("gemini")) {
      console.warn(`  [FALLBACK] Skipping ${backend.name} — GEMINI_API_KEY not set`);
      continue;
    }

    try {
      console.log(`  [${label.toUpperCase()}] Trying backend: ${backend.name}`);
      const result = await backend.run();
      return result;
    } catch (err) {
      lastError = err;
      if (shouldFallback(err)) {
        const msg = errorMessage(err);
        console.warn(`  [FALLBACK] ${backend.name} failed (${msg.slice(0, 80)}), trying next...`);
        continue;
      }
      // Non-fallback error — propagate immediately
      throw err;
    }
  }

  // All backends failed
  const tried = backends.map((b) => b.name).join(" → ");
  throw new Error(
    `All backends failed [${tried}]: ${errorMessage(lastError)}`,
    { cause: lastError },
  );
}
