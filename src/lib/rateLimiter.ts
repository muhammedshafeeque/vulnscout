/**
 * Token bucket rate limiter with concurrency control.
 * Each API gets its own instance with appropriate limits.
 */

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class RateLimiter {
  private tokens: number;
  private lastRefill = Date.now();
  private concurrentCount = 0;

  constructor(
    private readonly requestsPerMinute: number,
    private readonly burstSize: number,
    private readonly maxConcurrent: number,
  ) {
    this.tokens = burstSize;
  }

  private refill(): void {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000; // seconds
    const refillRate = this.requestsPerMinute / 60; // tokens per second
    this.tokens = Math.min(this.burstSize, this.tokens + elapsed * refillRate);
    this.lastRefill = now;
  }

  private waitMs(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    const refillRate = this.requestsPerMinute / 60;
    return Math.ceil(((1 - this.tokens) / refillRate) * 1000);
  }

  async acquire(): Promise<void> {
    // Wait for a token to be available
    let wait = this.waitMs();
    while (wait > 0 || this.concurrentCount >= this.maxConcurrent) {
      if (wait > 0) await sleep(wait);
      else await sleep(50);
      wait = this.waitMs();
    }
    this.tokens -= 1;
    this.concurrentCount++;
  }

  release(): void {
    this.concurrentCount = Math.max(0, this.concurrentCount - 1);
  }

  async wrap<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}

// Per-API rate limiter singletons
// Claude: 50 RPM Opus, up to 5 concurrent agent calls
export const claudeLimiter = new RateLimiter(50, 10, 5);

// Mistral Large: 60 RPM, up to 10 concurrent (fast queries)
export const mistralLimiter = new RateLimiter(60, 15, 10);

// Gemini 2.0 Flash: 60 QPM free tier, up to 5 concurrent
export const geminiLimiter = new RateLimiter(60, 10, 5);
