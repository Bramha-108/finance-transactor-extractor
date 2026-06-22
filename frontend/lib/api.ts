import { auth } from "@/lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export interface Transaction {
  id: string;
  merchant: string | null;
  date: string | null;
  amount: number;
  direction: "debit" | "credit";
  balance: number | null;
  category: string | null;
  confidence: number;
  createdAt: string;
}

/** Builds an authenticated fetch using the current Auth.js session's Better Auth token. */
async function authedFetch(path: string, init?: RequestInit) {
  const session = await auth();
  const token = (session as any)?.betterAuthToken;

  if (!token) throw new Error("Not authenticated");

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed: ${res.status}`);
  }

  return res.json();
}

export async function extractTransaction(text: string) {
  return authedFetch("/api/transactions/extract", {
    method: "POST",
    body: JSON.stringify({ text }),
  }) as Promise<{ transaction: Transaction; extracted: unknown }>;
}

export async function listTransactions(cursor?: string, limit = 20) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return authedFetch(`/api/transactions?${params.toString()}`) as Promise<{
    transactions: Transaction[];
    nextCursor: string | null;
    hasMore: boolean;
  }>;
}
