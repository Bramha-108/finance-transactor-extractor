import type { Context, Next } from "hono";

/**
 * Minimal sliding-window rate limiter, keyed by the authenticated userId
 * (falls back to IP for unauthenticated routes). Good enough for a single
 * backend instance; for multi-instance deployments swap the Map for Redis
 * (e.g. Better Auth's own rate-limit plugin uses a similar pluggable store).
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(opts: { windowMs: number; max: number }) {
  return async (c: Context, next: Next) => {
    const authCtx = c.get("auth") as { userId?: string } | undefined;
    const key = authCtx?.userId ?? c.req.header("x-forwarded-for") ?? "anonymous";

    const now = Date.now();
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt < now) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }

    if (bucket.count >= opts.max) {
      const retryAfterSec = Math.ceil((bucket.resetAt - now) / 1000);
      c.header("Retry-After", String(retryAfterSec));
      return c.json({ error: "Rate limit exceeded. Please slow down." }, 429);
    }

    bucket.count += 1;
    return next();
  };
}
