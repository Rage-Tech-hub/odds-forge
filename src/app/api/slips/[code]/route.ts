import { NextResponse } from "next/server";
import { getSlipByCode } from "@/lib/queries";
import {
  bookOnSportyBet,
  readBooking,
  SportyBookingError,
  type SBSelection,
} from "@/lib/sportybet";
import {
  normalizeRegion,
  SPORTY_REGIONS,
  sportyShareUrl,
} from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/slips/[code]?region=ng&verify=1 — fetch slip + optional live SportyBet verification. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  const url = new URL(req.url);
  const verify = url.searchParams.get("verify") === "1";
  const reqRegion = url.searchParams.get("region");

  const slip = await getSlipByCode(code);
  if (slip) {
    const region = normalizeRegion(reqRegion ?? slip.sportyRegion);
    if (verify && slip.sportyCode) {
      const live = await readBooking(slip.sportyCode, region);
      return NextResponse.json({
        slip,
        verification: live
          ? {
              ok: live.allOpen,
              region,
              regionLabel: SPORTY_REGIONS[region].label,
              shareCode: live.shareCode,
              shareURL: live.shareURL,
              betType: live.betType,
              totalLegs: live.legs.length,
              openLegs: live.legs.filter((l) => l.liveStatus === "OPEN").length,
              unavailable: live.unavailable,
              liveTotalOdds: live.totalOdds,
              legs: live.legs,
            }
          : {
              ok: false,
              region,
              regionLabel: SPORTY_REGIONS[region].label,
              error: `Code ${slip.sportyCode} could not be loaded on SportyBet ${SPORTY_REGIONS[region].label}.`,
            },
      });
    }
    return NextResponse.json({ slip });
  }

  // Try reading directly as any real SportyBet share code
  const region = normalizeRegion(reqRegion ?? "ng");
  try {
    const ext = await readBooking(code.toUpperCase(), region);
    if (ext) {
      return NextResponse.json({
        slip: {
          id: `ext-${ext.shareCode}`,
          code: ext.shareCode,
          stake: 0,
          currency: SPORTY_REGIONS[region].currency,
          combinedOdds: ext.totalOdds,
          potentialPayout: 0,
          legsCount: ext.legs.length,
          riskLabel: "SportyBet Slip",
          builderProfile: null,
          sportyCode: ext.shareCode,
          sportyRegion: region,
          sportyUrl: sportyShareUrl(region, ext.shareCode),
          sportyDeadline: ext.deadlineMs
            ? new Date(ext.deadlineMs).toISOString()
            : null,
          status: "EXTERNAL",
          createdAt: new Date().toISOString(),
          legs: ext.legs.map((l, i) => ({
            matchId: `ext-${i}`,
            fixture: l.fixture,
            league: l.league,
            kickOff: new Date(l.kickOffMs).toISOString(),
            market: "1X2",
            marketLabel: l.marketDesc,
            selection: l.selection,
            code: "—",
            odds: l.odds,
            confidence: 0,
            liveStatus: l.liveStatus,
          })),
        },
      });
    }
  } catch {
    /* fall through */
  }

  return NextResponse.json(
    { error: "Booking code not found." },
    { status: 404 },
  );
}

/**
 * POST /api/slips/[code] { region: "gh" | "ng" | "ke" | ... }
 * Re-mints the exact selections of a slip directly on the user's chosen
 * SportyBet country so the returned code loads natively in their country app.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params;
    const body = (await req.json().catch(() => ({}))) as {
      region?: string;
      stake?: number;
    };
    const region = normalizeRegion(body.region ?? "ng");
    const regionCfg = SPORTY_REGIONS[region];

    const slip = await getSlipByCode(code);
    let sels: SBSelection[] =
      slip?.legs
        .filter((l) => l.sourceMeta?.eventId)
        .map((l) => ({
          eventId: l.sourceMeta!.eventId,
          marketId: l.sourceMeta!.marketId,
          specifier: l.sourceMeta!.specifier ?? "",
          outcomeId: l.sourceMeta!.outcomeId,
          sportId: l.sourceMeta!.sportId,
          fixture: l.fixture,
          selectionLabel: l.selection,
          matchId: l.matchId,
        })) ?? [];

    if (sels.length === 0) {
      const cleanLookup = code.split("-")[0].trim().toUpperCase();
      const ext = await readBooking(cleanLookup, slip ? normalizeRegion(slip.sportyRegion) : "ng");
      if (ext) {
        sels = ext.legs
          .filter((l) => l.eventId && l.marketId && l.outcomeId)
          .map((l) => ({
            eventId: l.eventId,
            marketId: l.marketId,
            specifier: l.specifier,
            outcomeId: l.outcomeId,
            sportId: l.sportId || "sr:sport:1",
            startTime: l.kickOffMs,
            fixture: l.fixture,
            selectionLabel: l.selection,
            matchId: undefined,
          }));
      }
    }

    if (sels.length === 0) {
      return NextResponse.json(
        { error: "Could not find bookable SportyBet selections for this slip." },
        { status: 404 },
      );
    }

    const booking = await bookOnSportyBet(sels, {
      region,
      stake: body.stake ?? regionCfg.defaultStake,
    });

    return NextResponse.json({
      shareCode: booking.shareCode,
      shareURL: booking.shareURL,
      region: booking.region,
      regionLabel: regionCfg.label,
      verifiedCount: booking.verifiedCount,
      combinedOdds: booking.combinedLiveOdds,
      deadline: booking.deadlineMs
        ? new Date(booking.deadlineMs).toISOString()
        : null,
    });
  } catch (err) {
    if (err instanceof SportyBookingError) {
      return NextResponse.json(
        { error: err.message, rejected: err.rejected },
        { status: err.statusCode },
      );
    }
    return NextResponse.json(
      { error: "Could not convert booking code right now." },
      { status: 502 },
    );
  }
}
