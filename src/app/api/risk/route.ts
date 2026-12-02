// src/app/api/risk/route.ts
import { NextResponse } from "next/server";
import { readBooking } from "@/lib/sportybet";
import { normalizeRegion } from "@/lib/format";
import { requireSubscriber } from "@/lib/require-subscriber";
import { analyzeSlip } from "@/lib/risk-detector";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  const gate = await requireSubscriber();
  if (!gate.ok) return gate.response;

  const body = await req.json().catch(() => null);
  const code = String(body?.code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) {
    return NextResponse.json(
      { error: "Enter a valid booking code, such as AB12CD." },
      { status: 400 },
    );
  }

  const region = normalizeRegion(
    typeof body?.region === "string" ? body.region : "ng",
  );

  const booking = await readBooking(code, region).catch((err) => {
    console.error("Risk check: SportyBet lookup failed", err);
    return null;
  });

  if (!booking || booking.legs.length === 0) {
    return NextResponse.json(
      { error: "Code not found or it has expired on SportyBet." },
      { status: 404 },
    );
  }

  const risk = analyzeSlip(
    booking.legs.map((l) => ({
      fixture: l.fixture,
      selection: l.selection,
      marketDesc: l.marketDesc,
      odds: l.odds,
      liveStatus: l.liveStatus,
    })),
    booking.totalOdds,
  );

  return NextResponse.json({
    code: booking.shareCode,
    totalOdds: booking.totalOdds,
    risk,
  });
}