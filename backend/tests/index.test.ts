import { jest, describe, test, expect } from "@jest/globals";

const mockGetSession = jest.fn() as jest.Mock<any>;

jest.unstable_mockModule("../src/auth.js", () => ({
  auth: {
    api: { getSession: mockGetSession },
    handler: (req: any) => new Response("auth handler"),
  },
}));

jest.unstable_mockModule("../src/db.js", () => ({
  prisma: {},
  withTenantContext: async (orgId: string, fn: any) => fn({}),
}));

const { default: app } = await import("../src/index.js");

describe("index routes", () => {
  test("GET /health returns 200 and json ok", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body).toEqual({ ok: true });
  });

  test("GET / returns 200 and API status", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body).toEqual({
      status: "ok",
      message: "Vessify Finance API is running",
      endpoints: {
        health: "/health",
        auth: "/api/auth/*",
        transactions: "/api/transactions",
      },
    });
  });
});
