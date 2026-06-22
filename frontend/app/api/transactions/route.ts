import { NextRequest, NextResponse } from "next/server";
import { listTransactions } from "@/lib/api";
import { auth } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const cursor = req.nextUrl.searchParams.get("cursor") ?? undefined;
  const limit = Number(req.nextUrl.searchParams.get("limit") ?? 20);

  try {
    const result = await listTransactions(cursor, limit);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }
}
