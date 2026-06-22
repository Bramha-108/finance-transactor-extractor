import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export const prisma: PrismaClient = globalThis.__prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}

/**
 * Bonus: runs `fn` inside a transaction with `app.current_org_id` set as a
 * Postgres session variable, activating the Row-Level Security policies in
 * prisma/rls/enable_rls.sql as a second, DB-enforced layer of tenant
 * isolation on top of the application-level `where organizationId` filters
 * already used in src/routes/transactions.ts.
 */
export async function withTenantContext<T>(
  organizationId: string,
  fn: (tx: PrismaClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL app.current_org_id = '${organizationId}'`);
    return fn(tx as unknown as PrismaClient);
  });
}
