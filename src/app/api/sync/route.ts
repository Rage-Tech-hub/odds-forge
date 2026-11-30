import { NextResponse } from "next/server";
import { syncFromSportyBet } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  // Fast response (~3s) so browser clicks never hit proxy timeouts;
  // full 50-match all-market research & daily specials complete in the background.
  const result = await syncFromSportyBet({ fastResponse: true });
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}

// Supports external daily cron triggers as well (e.g. GET /api/sync)
export async function GET(req: Request) {
  const full = new URL(req.url).searchParams.get("full") === "1";
  const result = await syncFromSportyBet({ fastResponse: !full });
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
