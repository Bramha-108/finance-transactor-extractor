-- Bonus: Row-Level Security (RLS) -- a second, database-enforced layer of
-- tenant isolation that holds even if application code has a bug.
--
-- How it's wired: every request sets a Postgres session variable
-- `app.current_org_id` (via `SET LOCAL` inside a transaction, see
-- src/db.ts withTenantContext()) to the organizationId resolved by
-- requireAuth. RLS policies then restrict every read/write on
-- "transaction" to rows matching that variable -- so even a raw SQL
-- injection or a forgotten `where` clause can't leak cross-tenant rows.
--
-- Run this after `prisma migrate dev` (Prisma does not manage RLS policies).

ALTER TABLE "transaction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction" FORCE ROW LEVEL SECURITY; -- applies even to the table owner

CREATE POLICY tenant_isolation_select ON "transaction"
  FOR SELECT
  USING ("organizationId" = current_setting('app.current_org_id', true));

CREATE POLICY tenant_isolation_insert ON "transaction"
  FOR INSERT
  WITH CHECK ("organizationId" = current_setting('app.current_org_id', true));

CREATE POLICY tenant_isolation_update ON "transaction"
  FOR UPDATE
  USING ("organizationId" = current_setting('app.current_org_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org_id', true));

CREATE POLICY tenant_isolation_delete ON "transaction"
  FOR DELETE
  USING ("organizationId" = current_setting('app.current_org_id', true));

-- Same pattern for "member", scoping by organizationId membership rows.
ALTER TABLE "member" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member" FORCE ROW LEVEL SECURITY;

CREATE POLICY member_tenant_isolation_select ON "member"
  FOR SELECT
  USING ("organizationId" = current_setting('app.current_org_id', true));
