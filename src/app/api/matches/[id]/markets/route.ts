// src/app/api/matches/[id]/markets/route.ts
import { NextResponse } from "next/server";
import { getMatchDetail } from "@/lib/queries";
import { getEventCatalog } from "@/lib/catalog";
import { normalizeRegion } from "@/lib/format";
import { requireUser } from "@/lib/require-user";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  // Login check first. Logged-out visitors never reach the database or SportyBet.
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const match = await getMatchDetail(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found." }, { status: 404 });
  }

  const url = new URL(req.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const regParam = url.searchParams.get("region");
  const region = regParam ? normalizeRegion(regParam) : undefined;

  try {
    const catalog = await getEventCatalog(match, { forceRefresh, region });
    return NextResponse.json({ catalog });
  } catch (err) {
    console.error("Failed to fetch match catalog", err);
    return NextResponse.json(
      { error: "Could not load SportyBet markets right now." },
      { status: 502 },
    );
  }
}