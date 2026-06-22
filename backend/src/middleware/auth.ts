import type { Context, Next } from "hono";
import { auth } from "../auth.js";
import { prisma } from "../db.js";

export interface AuthContext {
  userId: string;
  organizationId: string;
}

// Augment Hono's context variable map for type-safe c.get("auth")
declare module "hono" {
  interface ContextVariableMap {
    auth: AuthContext;
  }
}

/**
 * Protects a route: requires a valid Better Auth session (via cookie or
 * bearer token), then resolves which organization (tenant) the request is
 * scoped to. This is the ONLY place organizationId is derived from trusted
 * server-side session state -- it is never accepted from the request body
 * or query string, which is what prevents cross-tenant data access even if
 * a client tampers with the request payload.
 */
export async function requireAuth(c: Context, next: Next) {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });

  if (!session || !session.user) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  // Prefer the org active on this session; fall back to the user's first
  // (owner) membership, e.g. their auto-provisioned personal workspace.
  let organizationId = session.session.activeOrganizationId ?? null;

  if (!organizationId) {
    const membership = await prisma.member.findFirst({
      where: { userId: session.user.id },
      orderBy: { createdAt: "asc" },
    });
    organizationId = membership?.organizationId ?? null;
  }

  if (!organizationId) {
    return c.json({ error: "No organization context for this user" }, 403);
  }

  // Defense in depth: confirm the user is actually a member of the org we're
  // about to scope queries to, even though it was derived server-side.
  const membership = await prisma.member.findUnique({
    where: { organizationId_userId: { organizationId, userId: session.user.id } },
  });
  if (!membership) {
    return c.json({ error: "Forbidden: not a member of this organization" }, 403);
  }

  c.set("auth", { userId: session.user.id, organizationId });
  await next();
}
