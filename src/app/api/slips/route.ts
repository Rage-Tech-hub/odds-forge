import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { slipLegs, slips } from "@/db/schema";
import { generateBookingCode } from "@/lib/engine";
import {
  getSlipByCode,
  resolveLegsDetailed,
  type LegInput,
} from "@/lib/queries";
import { bookOnSportyBet, SportyBookingError } from "@/lib/sportybet";
import {
  CURRENCIES,
  normalizeRegion,
  regionFromCurrency,
  SPORTY_REGIONS,
} from "@/lib/format";
import { requireUser } from "@/lib/require-user";

type SlipRequest = {
  legs?: LegInput[];
  stake?: number;
  currency?: string;
  region?: string;
  builderProfile?: string | null;
};

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const gate = await requireUser();
  if (!gate.ok) return gate.response;

  try {
    const body = (await req.json().catch(() => null)) as SlipRequest | null;
    if (!body) {
      return NextResponse.json(
        { error: "Invalid slip payload — please try again." },
        { status: 400 },
      );
    }
    if (!body.legs || !Array.isArray(body.legs) || body.legs.length === 0) {
      return NextResponse.json(
        { error: "Add at least one pick to your slip first." },
        { status: 400 },
      );
    }
    if (body.legs.length > 50) {
      return NextResponse.json(
        { error: "SportyBet allows up to 50 picks per booking code." },
        { status: 400 },
      );
    }

    const region = body.region
      ? normalizeRegion(body.region)
      : regionFromCurrency(body.currency);
    const regionCfg = SPORTY_REGIONS[region];

    const currency =
      body.currency && CURRENCIES[body.currency]
        ? body.currency
        : regionCfg.currency;

    const rawStake = Number(body.stake);
    const stake =
      Number.isFinite(rawStake) && rawStake >= 1 && rawStake <= 10_000_000
        ? rawStake
        : regionCfg.defaultStake;

    // 1. Re-resolve every leg server-side
    const { legs: resolved, rejected } = await resolveLegsDetailed(
      body.legs,
      region,
    );

    if (rejected.length > 0) {
      const summary = rejected
        .slice(0, 3)
        .map((r) => `${r.fixture}: ${r.reason}`)
        .join(" · ");
      return NextResponse.json(
        {
          error: summary,
          rejected,
        },
        { status: 409 },
      );
    }

    if (resolved.length === 0) {
      return NextResponse.json(
        {
          error:
            "None of those picks are open for pre-match booking right now. Please refresh and pick upcoming matches.",
        },
        { status: 400 },
      );
    }

    // One selection per match for multi-game accumulators
    const seen = new Set<string>();
    const legs = resolved.filter((l) => {
      const key = l.sourceMeta?.eventId || l.matchId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // Reject unbookable model-only legs — NEVER fabricate a fake booking code!
    const unbookable = legs.filter((l) => !l.sourceMeta?.eventId);
    if (unbookable.length > 0) {
      return NextResponse.json(
        {
          error:
            "Cannot create a SportyBet code from offline sample matches. Click Refresh in the header to load live SportyBet games.",
          rejected: unbookable.map((u) => ({
            matchId: u.matchId,
            fixture: u.fixture,
            selectionLabel: u.selection,
            reason: "Not a live SportyBet fixture",
          })),
        },
        { status: 409 },
      );
    }

    // 2. Validate every leg live on SportyBet {region}, mint native shareCode,
    //    and read it right back from SportyBet to prove 100% of legs load cleanly!
    const booking = await bookOnSportyBet(
      legs.map((l) => ({
        eventId: l.sourceMeta!.eventId,
        marketId: l.sourceMeta!.marketId,
        specifier: l.sourceMeta!.specifier ?? "",
        outcomeId: l.sourceMeta!.outcomeId,
        sportId: l.sourceMeta!.sportId,
        startTime: l.sourceMeta!.startTime,
        fixture: l.fixture,
        selectionLabel: `${l.marketLabel} — ${l.selection}`,
        matchId: l.matchId,
      })),
      { region, stake },
    );

    // Sync each leg's odds, fixture, league, kick-off & labels from SportyBet's live read-back
    const syncedLegs = legs.map((l) => {
      const evId = l.sourceMeta!.eventId;
      const liveLeg = booking.liveLegsByEvent.get(evId);
      if (!liveLeg) return l;
      const koDate = new Date(liveLeg.kickOffMs);
      const validKo = Number.isFinite(koDate.getTime())
        ? koDate.toISOString()
        : l.kickOff;
      return {
        ...l,
        fixture: l.fixture.startsWith("sr:") ? liveLeg.fixture : l.fixture,
        league: l.league === "SportyBet" ? liveLeg.league : l.league,
        kickOff: validKo,
        marketLabel:
          l.marketLabel === "Market" ? liveLeg.marketDesc : l.marketLabel,
        selection: l.selection.startsWith("Outcome ")
          ? liveLeg.selection
          : l.selection,
        odds: liveLeg.odds > 1 ? liveLeg.odds : l.odds,
        sourceMeta: {
          ...l.sourceMeta!,
          sportId: liveLeg.sportId || l.sourceMeta!.sportId,
          startTime: liveLeg.kickOffMs,
        },
      };
    });

    const combinedOdds =
      Math.round(syncedLegs.reduce((acc, l) => acc * l.odds, 1) * 100) / 100;
    const potentialPayout = Math.round(combinedOdds * stake * 100) / 100;
    const avgConfidence =
      syncedLegs.reduce((a, l) => a + l.confidence, 0) / syncedLegs.length;

    const riskLabel =
      combinedOdds >= 25
        ? "Jackpot"
        : avgConfidence >= 68 && combinedOdds <= 6
          ? "Safe Slip"
          : combinedOdds >= 10
            ? "High Odds"
            : "Balanced Slip";

    let code = booking.shareCode;
    const clash = await db
      .select({ id: slips.id })
      .from(slips)
      .where(eq(slips.code, code))
      .limit(1);
    if (clash.length > 0) {
      code = `${booking.shareCode}-${generateBookingCode(3)}`;
    }

    // Atomic transaction + strictly verified `dbMatchId` (zero orphan slips, zero FK crashes!)
    await db.transaction(async (tx) => {
      const [slip] = await tx
        .insert(slips)
        .values({
          code,
          stake,
          currency,
          combinedOdds,
          potentialPayout,
          legsCount: syncedLegs.length,
          riskLabel,
          builderProfile: body.builderProfile ?? null,
          sportyCode: booking.shareCode,
          sportyRegion: booking.region,
          sportyUrl: booking.shareURL,
          sportyDeadline: booking.deadlineMs
            ? new Date(booking.deadlineMs)
            : null,
        })
        .returning({ id: slips.id });

      await tx.insert(slipLegs).values(
        syncedLegs.map((l, i) => {
          const parsedKo = new Date(l.kickOff);
          const safeKo = Number.isFinite(parsedKo.getTime())
            ? parsedKo
            : new Date();
          return {
            slipId: slip.id,
            matchId: l.dbMatchId,
            fixture: l.fixture,
            league: l.league,
            kickOff: safeKo,
            market: l.market,
            marketLabel: l.marketLabel,
            selection: l.selection,
            code: l.code,
            odds: l.odds,
            confidence: l.confidence,
            position: i,
            sourceMeta: l.sourceMeta ?? null,
          };
        }),
      );
    });

    const dto = await getSlipByCode(code);
    return NextResponse.json(
      {
        slip: dto ? { ...dto, verifiedCount: booking.verifiedCount } : null,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof SportyBookingError) {
      return NextResponse.json(
        { error: err.message, rejected: err.rejected },
        { status: err.statusCode },
      );
    }
    console.error("Slip creation failed", err);
    return NextResponse.json(
      {
        error:
          "Could not connect to SportyBet to create your code right now. Please try again in a moment.",
      },
      { status: 502 },
    );
  }
}