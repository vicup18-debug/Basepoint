import { HttpException, HttpStatus } from "@nestjs/common";

/**
 * Fixed-window limiter kept in memory. Enough for one API instance; move to Redis
 * (already in docker-compose) when the API runs on more than one machine.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Counts a hit and throws 429 once the key is over its limit. */
  hit(key: string, message = "Too many attempts. Please wait a few minutes and try again."): void {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      if (this.hits.size > 10_000) this.prune(now);
      return;
    }
    entry.count += 1;
    if (entry.count > this.limit) throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  private prune(now: number) {
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
  }
}
