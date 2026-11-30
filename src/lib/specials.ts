// ─────────────────────────────────────────────────────────────
// Daily specials: Safe Bets of the Day, Balanced Bet of the Day,
// and Accumulator of the Day — auto-built from ALL deeply
// researched SportyBet markets, verified live on SportyBet, and
// automatically refreshed whenever an earlier match kicks off so
// users NEVER encounter an expired daily booking code!
// ─────────────────────────────────────────────────────────────

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { dailySpecials, slipLegs, slips } from "@/db/schema";
import { generateBookingCode, type BuilderProfile } from "./engine";
import { buildSmartSlip, getSlipByCode } from "./queries";
import { bookOnSportyBet, SB_REGION } from "./sportybet";
import { normalizeRegion, type SportyRegionCode } from "./format";
import type { DailySpecialDTO } from "./types";

const DEFS: {
  kind: string;
  label: string;
  blurb: string;
  profile: BuilderProfile;
  target: number;
  maxLegs: number;
}[] = [
  {
    kind: "SAFE",
    label: "Safe Bets of the Day",
    blurb: "Highest-chance picks across all researched markets.",
    profile: "SAFE",
    target: 2.3,
    maxLegs: 3,
  },
  {
    kind: "BALANCED",
    label: "Balanced Bet of the Day",
    blurb: "Steady mix of strong win chance and solid return.",
    profile: "BALANCED",
    target: 5.0,
    maxLegs: 4,
  },
  {
    kind: "ACCA",
    label: "Accumulator of the Day",
    blurb: "Top value picks combined across today's card.",
    profile: "BALANCED",
    target: 12.0,
    maxLegs: 6,
  },
];

const dateKeyToday = () => new Date().toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let mintingSpecials = false;

/** Check whether an existing daily special slip is still 100% valid & unstarted. */
async function isSpecialStillFresh(slipId: string): Promise<boolean> {
  const [s] = await db.select().from(slips).where(eq(slips.id, slipId));
  if (!s || !s.sportyCode || s.status !== "OPEN") return false;
  const legs = await db
    .select({ kickOff: slipLegs.kickOff, sourceMeta: slipLegs.sourceMeta })
    .from(slipLegs)
    .where(eq(slipLegs.slipId, s.id));
  if (legs.length < 2) return false;
  const minFuture = Date.now() + 10 * 60_000;
  return legs.every(
    (l) => !!l.sourceMeta?.eventId && l.kickOff.getTime() > minFuture,
  );
}

export async function ensureDailySpecials(
  regionIn: SportyRegionCode = SB_REGION,
  opts?: { forceRebuild?: boolean },
): Promise<void> {
  if (mintingSpecials) return;
  mintingSpecials = true;
  const region = normalizeRegion(regionIn);
  try {
    const dateKey = dateKeyToday();
    const existing = await db
      .select()
      .from(dailySpecials)
      .where(and(eq(dailySpecials.dateKey, dateKey), eq(dailySpecials.region, region)));

    for (const def of DEFS) {
      const row = existing.find((r) => r.kind === def.kind);
      if (row && !opts?.forceRebuild && (await isSpecialStillFresh(row.slipId))) {
        continue;
      }

      try {
        // Require matches starting at least 35 minutes from now so daily codes stay valid for hours!
        const built = await buildSmartSlip(def.profile, def.target, 35);
        const legs = built.legs
          .filter((l) => !!l.sourceMeta?.eventId)
          .slice(0, def.maxLegs);
        if (legs.length < 2) continue;

        const booking = await bookOnSportyBet(
          legs.map((l) => ({
            eventId: l.sourceMeta!.eventId,
            marketId: l.sourceMeta!.marketId,
            specifier: l.sourceMeta!.specifier ?? "",
            outcomeId: l.sourceMeta!.outcomeId,
            sportId: l.sourceMeta!.sportId,
            startTime: l.sourceMeta!.startTime,
            fixture: l.fixture,
            selectionLabel: l.selection,
            matchId: l.matchId,
          })),
          { region, stake: 1000 },
        );

        const syncedLegs = legs.map((l) => {
          const lo = booking.liveOddsByEvent.get(l.sourceMeta!.eventId);
          return lo && lo > 1 ? { ...l, odds: lo } : l;
        });
        const combined =
          Math.round(syncedLegs.reduce((a, l) => a * l.odds, 1) * 100) / 100;

        let code = booking.shareCode;
        const clash = await db
          .select({ id: slips.id })
          .from(slips)
          .where(eq(slips.code, code))
          .limit(1);
        if (clash.length > 0) {
          code = `${booking.shareCode}-${generateBookingCode(3)}`;
        }

        const [slip] = await db
          .insert(slips)
          .values({
            code,
            stake: 0,
            currency: "NGN",
            combinedOdds: combined,
            potentialPayout: 0,
            legsCount: syncedLegs.length,
            riskLabel: def.label,
            builderProfile: def.profile,
            sportyCode: booking.shareCode,
            sportyRegion: booking.region,
            sportyUrl: booking.shareURL,
            sportyDeadline: booking.deadlineMs
              ? new Date(booking.deadlineMs)
              : null,
          })
          .returning({ id: slips.id });

        await db.insert(slipLegs).values(
          syncedLegs.map((l, i) => ({
            slipId: slip.id,
            matchId: l.matchId,
            fixture: l.fixture,
            league: l.league,
            kickOff: new Date(l.kickOff),
            market: l.market,
            marketLabel: l.marketLabel,
            selection: l.selection,
            code: l.code,
            odds: l.odds,
            confidence: l.confidence,
            position: i,
            sourceMeta: l.sourceMeta ?? null,
          })),
        );

        if (row) {
          await db
            .delete(dailySpecials)
            .where(eq(dailySpecials.id, row.id));
        }
        await db.insert(dailySpecials).values({
          dateKey,
          region,
          kind: def.kind,
          slipId: slip.id,
        });

        await sleep(700);
      } catch (err) {
        console.error(`daily special ${def.kind} failed`, err);
      }
    }
  } finally {
    mintingSpecials = false;
  }
}

export async function getDailySpecials(
  regionIn: SportyRegionCode = SB_REGION,
): Promise<DailySpecialDTO[]> {
  const region = normalizeRegion(regionIn);
  const dateKey = dateKeyToday();
  const rows = await db
    .select()
    .from(dailySpecials)
    .where(and(eq(dailySpecials.dateKey, dateKey), eq(dailySpecials.region, region)));

  const out: DailySpecialDTO[] = [];
  const now = Date.now();
  for (const def of DEFS) {
    const row = rows.find((r) => r.kind === def.kind);
    if (!row) continue;
    const [slipRow] = await db
      .select({ code: slips.code })
      .from(slips)
      .where(eq(slips.id, row.slipId));
    if (!slipRow) continue;
    const slip = await getSlipByCode(slipRow.code);
    // Only display genuine SportyBet codes whose matches haven't started!
    if (!slip || !slip.sportyCode) continue;
    const kickOffs = slip.legs.map((l) => new Date(l.kickOff).getTime());
    const earliest = kickOffs.length ? Math.min(...kickOffs) : 0;
    if (earliest <= now) continue;

    // Estimate combined win chance from fair implied probabilities
    const jointP = slip.legs.reduce(
      (a, l) => a * Math.min(0.95, (1 / Math.max(1.02, l.odds)) * 0.96),
      1,
    );

    out.push({
      kind: def.kind,
      label: def.label,
      blurb: def.blurb,
      combinedOdds: slip.combinedOdds,
      winChancePct: Math.max(1, Math.round(jointP * 100)),
      legsCount: slip.legsCount,
      headlineCode: slip.sportyCode,
      internalCode: slip.sportyCode,
      sportyRegion: slip.sportyRegion,
      sportyUrl: slip.sportyUrl,
      earliestKickOff: earliest ? new Date(earliest).toISOString() : null,
      legs: slip.legs,
    });
  }
  return out;
}
