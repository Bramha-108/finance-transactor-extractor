import { Hono } from "hono";
import { z } from "zod";
import { prisma, withTenantContext } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../lib/rateLimit.js";
import { extractTransaction } from "../lib/extractor.js";

export const transactions = new Hono();

transactions.use("*", requireAuth);

const extractBodySchema = z.object({
  text: z.string().min(3).max(5000),
});

/**
 * POST /api/transactions/extract
 * Parses raw statement text and persists the result, scoped to the caller's
 * organization AND user. organizationId/userId come exclusively from the
 * trusted auth context set by requireAuth -- never from the request body --
 * so a tampered payload cannot write into (or read from) another tenant.
 */
transactions.post("/extract", rateLimit({ windowMs: 60_000, max: 30 }), async (c) => {
  const parsed = extractBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid request body", details: parsed.error.flatten() }, 400);
  }

  const { userId, organizationId } = c.get("auth");
  const result = extractTransaction(parsed.data.text);

  const saved = await withTenantContext(organizationId, (tx) =>
    tx.transaction.create({
      data: {
        userId,
        organizationId,
        rawText: parsed.data.text,
        merchant: result.merchant,
        date: result.date ? new Date(result.date) : null,
        amount: result.amount,
        direction: result.direction,
        balance: result.balance,
        category: result.category,
        confidence: result.confidence,
      },
    })
  );

  return c.json({ transaction: saved, extracted: result }, 201);
});

const listQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * GET /api/transactions?cursor=<id>&limit=20
 * Cursor-based pagination ordered by (createdAt desc, id desc), filtered by
 * organizationId (the tenant boundary) — matches the composite index on
 * Transaction(organizationId, createdAt), so this stays O(log n + limit)
 * even as the table grows, no N+1 (single query, no per-row lookups).
 */
transactions.get("/", async (c) => {
  const parsed = listQuerySchema.safeParse({
    cursor: c.req.query("cursor"),
    limit: c.req.query("limit"),
  });
  if (!parsed.success) {
    return c.json({ error: "Invalid query params" }, 400);
  }

  const { organizationId } = c.get("auth");
  const { cursor, limit } = parsed.data;

  const rows = await withTenantContext(organizationId, (tx) =>
    tx.transaction.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
  );

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? page[page.length - 1]?.id ?? null : null;

  return c.json({ transactions: page, nextCursor, hasMore });
});
