import { NextRequest, NextResponse } from "next/server";
import { extractTransaction } from "@/lib/api";
import { auth } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { text } = await req.json();
  if (typeof text !== "string" || text.trim().length < 3) {
    return NextResponse.json({ error: "Provide transaction text to parse" }, { status: 400 });
  }

  try {
    const result = await extractTransaction(text);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }
}
