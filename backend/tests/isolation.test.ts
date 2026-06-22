import { jest } from "@jest/globals";

const mockCreate = jest.fn() as jest.Mock<any>;
const mockFindMany = jest.fn() as jest.Mock<any>;

jest.unstable_mockModule("../src/db.js", () => ({
  prisma: {
    transaction: { create: mockCreate, findMany: mockFindMany },
  },
  withTenantContext: async (orgId: string, fn: any) => {
    return fn({
      transaction: { create: mockCreate, findMany: mockFindMany },
    });
  },
}));

// Bypass real session/DB lookups: simulate two different tenants by swapping
// what requireAuth attaches to context, exactly as the real middleware would
// after validating a session -- this isolates the test to "does the route
// honor server-derived tenant scoping", which is the actual security property
// we care about (covered separately by auth.test.ts for the middleware itself).
let currentAuthCtx = { userId: "user_A", organizationId: "org_A" };
jest.unstable_mockModule("../src/middleware/auth.js", () => ({
  requireAuth: async (c: any, next: any) => {
    c.set("auth", currentAuthCtx);
    await next();
  },
}));

const { transactions } = await import("../src/routes/transactions.js");

describe("transaction tenant isolation", () => {
  beforeEach(() => {
    mockCreate.mockReset();
    mockFindMany.mockReset();
    mockFindMany.mockResolvedValue([] as any);
    mockCreate.mockImplementation(async ({ data }: any) => ({ id: "txn_new", ...data }));
  });

  test("GET / scopes the list query to the caller's organizationId only", async () => {
    currentAuthCtx = { userId: "user_A", organizationId: "org_A" };

    await transactions.request("/", { method: "GET" });

    expect(mockFindMany).toHaveBeenCalledTimes(1);
    const callArgs = mockFindMany.mock.calls[0]![0] as any;
    expect(callArgs.where).toEqual({ organizationId: "org_A" });
  });

  test("a different tenant's request never queries org_A's data", async () => {
    currentAuthCtx = { userId: "user_B", organizationId: "org_B" };

    await transactions.request("/", { method: "GET" });

    const callArgs = mockFindMany.mock.calls[0]![0] as any;
    expect(callArgs.where.organizationId).toBe("org_B");
    expect(callArgs.where.organizationId).not.toBe("org_A");
  });

  test("POST /extract ignores a spoofed organizationId/userId in the body", async () => {
    currentAuthCtx = { userId: "user_A", organizationId: "org_A" };

    const res = await transactions.request("/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Amount: -50.00\nDescription: Test\nDate: 01 Jan 2025",
        // attacker-controlled fields that must be ignored:
        organizationId: "org_VICTIM",
        userId: "user_VICTIM",
      }),
    });

    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const callArgs = mockCreate.mock.calls[0]![0] as any;
    expect(callArgs.data.organizationId).toBe("org_A");
    expect(callArgs.data.userId).toBe("user_A");
  });
});
