import { jest } from "@jest/globals";

// Mock the db and auth modules before importing the middleware under test,
// since ESM + jest requires mocking via unstable_mockModule prior to import.
const mockGetSession = jest.fn() as jest.Mock<any>;
const mockMemberFindFirst = jest.fn() as jest.Mock<any>;
const mockMemberFindUnique = jest.fn() as jest.Mock<any>;

jest.unstable_mockModule("../src/auth.js", () => ({
  auth: { api: { getSession: mockGetSession } },
}));

jest.unstable_mockModule("../src/db.js", () => ({
  prisma: {
    member: {
      findFirst: mockMemberFindFirst,
      findUnique: mockMemberFindUnique,
    },
  },
}));

const { requireAuth } = await import("../src/middleware/auth.js");

function fakeContext(headers: Record<string, string> = {}) {
  const store = new Map<string, unknown>();
  return {
    req: { raw: { headers: new Headers(headers) } },
    get: (k: string) => store.get(k),
    set: (k: string, v: unknown) => store.set(k, v),
    json: (body: unknown, status?: number) => ({ body, status: status ?? 200 }),
  } as any;
}

describe("requireAuth middleware", () => {
  beforeEach(() => {
    mockGetSession.mockReset();
    mockMemberFindFirst.mockReset();
    mockMemberFindUnique.mockReset();
  });

  test("rejects requests with no valid session (401)", async () => {
    mockGetSession.mockResolvedValue(null);
    const c = fakeContext();
    const next = jest.fn() as any;

    const res = await requireAuth(c, next);

    expect(res).toEqual({ body: { error: "Unauthorized" }, status: 401 });
    expect(next).not.toHaveBeenCalled();
  });

  test("rejects a user with no organization membership at all (403)", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "user_1" },
      session: { activeOrganizationId: null },
    });
    mockMemberFindFirst.mockResolvedValue(null);
    const c = fakeContext();
    const next = jest.fn() as any;

    const res = await requireAuth(c, next);

    expect(res).toEqual({
      body: { error: "No organization context for this user" },
      status: 403,
    });
    expect(next).not.toHaveBeenCalled();
  });

  test("rejects if the resolved org membership doesn't actually exist (defense in depth)", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "user_1" },
      session: { activeOrganizationId: "org_999" },
    });
    mockMemberFindUnique.mockResolvedValue(null);
    const c = fakeContext();
    const next = jest.fn() as any;

    const res = await requireAuth(c, next);

    expect(res).toEqual({
      body: { error: "Forbidden: not a member of this organization" },
      status: 403,
    });
    expect(next).not.toHaveBeenCalled();
  });

  test("attaches userId + organizationId to context and calls next() on success", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "user_1" },
      session: { activeOrganizationId: "org_abc" },
    });
    mockMemberFindUnique.mockResolvedValue({ organizationId: "org_abc", userId: "user_1" });
    const c = fakeContext();
    const next = jest.fn() as any;

    await requireAuth(c, next);

    expect(c.get("auth")).toEqual({ userId: "user_1", organizationId: "org_abc" });
    expect(next).toHaveBeenCalledTimes(1);
  });
});
