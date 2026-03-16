const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitter?: boolean;
}

export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const {
    maxRetries = 4,
    baseDelayMs = 1000,
    maxDelayMs = 60_000,
    jitter = true,
  } = opts;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;

      // Determine if error is retryable
      const status: number = err?.status ?? err?.statusCode ?? err?.code ?? 0;
      const isRateLimit = status === 429 || status === 529;
      const isServerError = status >= 500;
      const isNetworkError = ["ECONNRESET", "ETIMEDOUT", "ENOTFOUND"].includes(String(err?.code));

      if (!isRateLimit && !isServerError && !isNetworkError) throw err;
      if (attempt === maxRetries) break;

      const base = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      const delay = jitter ? base * (0.5 + Math.random() * 0.5) : base;

      console.error(
        `  [RETRY] ${isRateLimit ? "Rate limited" : "Server error"} — ` +
        `attempt ${attempt + 1}/${maxRetries}, waiting ${Math.round(delay)}ms`,
      );
      await sleep(delay);
    }
  }

  throw lastError;
}
