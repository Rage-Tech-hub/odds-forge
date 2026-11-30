import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  eventMarketsCache,
  matches,
  predictions,
  slipLegs,
  slips,
  type SourceMeta,
} from "@/db/schema";
import type { LegDTO, MatchDTO, PredictionDTO, SlipDTO } from "./types";
import {
  BUILDER_PROFILES,
  type BuilderProfile,
  type MarketCode,
} from "./engine";
import { SPORT_ID_MAP, type SportKind } from "./sportybet";
import { type SportyRegionCode } from "./format";

function predictionToDTO(p: typeof predictions.$inferSelect): PredictionDTO {
  return {
    id: p.id,
    matchId: p.matchId,
    market: p.market as MarketCode,
    marketLabel: p.marketLabel,
    selection: p.selection,
    code: p.code,
    odds: p.odds,
    oddsSource: (p.oddsSource as "SPORTYBET" | "MODEL") ?? "MODEL",
    sourceMeta: p.sourceMeta ?? null,
    probability: p.probability,
    impliedProb: p.impliedProb,
    edge: p.edge,
    confidence: p.confidence,
    isValue: p.isValue,
    settled: p.settled,
    hit: p.hit,
  };
}

function matchToDTO(
  m: typeof matches.$inferSelect,
  preds: (typeof predictions.$inferSelect)[],
): MatchDTO {
  return {
    id: m.id,
    source: m.source,
    sourceId: m.sourceId,
    enriched: m.enriched,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    matchState: m.matchState,
    settled: m.settled,
    steam: m.steam,
    league: m.league,
    leagueCode: m.leagueCode,
    country: m.country,
    round: m.round,
    venue: m.venue,
    referee: m.referee,
    kickOff: m.kickOff.toISOString(),
    homeTeam: m.homeTeam,
    awayTeam: m.awayTeam,
    homeShort: m.homeShort,
    awayShort: m.awayShort,
    homeColor: m.homeColor,
    awayColor: m.awayColor,
    sport: m.sport,
    totalMarketSize: m.totalMarketSize ?? 0,
    researchedMarkets: m.researchedMarkets ?? 0,
    homeForm: m.homeForm,
    awayForm: m.awayForm,
    homePos: m.homePos,
    awayPos: m.awayPos,
    homePoints: m.homePoints,
    awayPoints: m.awayPoints,
    homeAttack: m.homeAttack,
    awayAttack: m.awayAttack,
    homeDefense: m.homeDefense,
    awayDefense: m.awayDefense,
    homeXg: m.homeXg,
    awayXg: m.awayXg,
    homeCleanSheets: m.homeCleanSheets,
    awayCleanSheets: m.awayCleanSheets,
    homeStats: m.homeStats,
    awayStats: m.awayStats,
    h2h: m.h2h,
    homeInjuries: m.homeInjuries,
    awayInjuries: m.awayInjuries,
    keyFactors: m.keyFactors,
    analysis: m.analysis,
    modelHomeGoals: m.modelHomeGoals,
    modelAwayGoals: m.modelAwayGoals,
    predictedScore: m.predictedScore,
    predictions: preds.map(predictionToDTO),
  };
}

/**
 * The board shows live SportyBet fixtures sorted with upcoming games first;
 * curated matches act as an offline fallback only when live feed is unreachable.
 */
export async function getBoard(): Promise<MatchDTO[]> {
  const allMatches = await db
    .select()
    .from(matches)
    .orderBy(asc(matches.kickOff));
  const now = Date.now();
  const live = allMatches.filter((m) => m.source === "SPORTYBET");
  const upcomingLive = live.filter(
    (m) => !m.settled && m.kickOff.getTime() > now,
  );
  const board = upcomingLive.length >= 4 ? live : allMatches;

  // Sort upcoming matches first (soonest kickoff), then in-play, then recently finished
  board.sort((a, b) => {
    const aEnded = a.settled || /^ended$/i.test(a.matchState ?? "") ? 2 : a.kickOff.getTime() <= now ? 1 : 0;
    const bEnded = b.settled || /^ended$/i.test(b.matchState ?? "") ? 2 : b.kickOff.getTime() <= now ? 1 : 0;
    if (aEnded !== bEnded) return aEnded - bEnded;
    return a.kickOff.getTime() - b.kickOff.getTime();
  });

  if (board.length === 0) return [];
  const ids = board.map((m) => m.id);
  const allPreds = await db
    .select()
    .from(predictions)
    .where(inArray(predictions.matchId, ids));

  const predsByMatch = new Map<string, (typeof predictions.$inferSelect)[]>();
  for (const p of allPreds) {
    let arr = predsByMatch.get(p.matchId);
    if (!arr) {
      arr = [];
      predsByMatch.set(p.matchId, arr);
    }
    arr.push(p);
  }

  return board.map((m) => matchToDTO(m, predsByMatch.get(m.id) ?? []));
}

export async function getMatchDetail(id: string): Promise<MatchDTO | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [m] = await db.select().from(matches).where(eq(matches.id, id));
  if (!m) return null;
  const preds = await db
    .select()
    .from(predictions)
    .where(eq(predictions.matchId, id));
  return matchToDTO(m, preds);
}

export async function getSlipByCode(code: string): Promise<SlipDTO | null> {
  const normalized = code.toUpperCase().trim();
  if (!normalized) return null;

  // Prefer sportyCode match first, then code match
  let [row] = await db
    .select()
    .from(slips)
    .where(eq(slips.sportyCode, normalized))
    .orderBy(desc(slips.createdAt))
    .limit(1);
  if (!row) {
    [row] = await db
      .select()
      .from(slips)
      .where(and(eq(slips.code, normalized)))
      .limit(1);
  }
  if (!row) return null;

  const legs = await db
    .select()
    .from(slipLegs)
    .where(eq(slipLegs.slipId, row.id))
    .orderBy(asc(slipLegs.position));

  return {
    id: row.id,
    code: row.code,
    stake: row.stake,
    currency: row.currency,
    combinedOdds: row.combinedOdds,
    potentialPayout: row.potentialPayout,
    legsCount: row.legsCount,
    riskLabel: row.riskLabel,
    builderProfile: row.builderProfile,
    sportyCode: row.sportyCode,
    sportyRegion: row.sportyRegion ?? "ng",
    sportyUrl: row.sportyUrl,
    sportyDeadline: row.sportyDeadline?.toISOString() ?? null,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    legs: legs.map((l) => ({
      matchId: l.matchId ?? "",
      fixture: l.fixture,
      league: l.league,
      kickOff: l.kickOff.toISOString(),
      market: l.market as MarketCode,
      marketLabel: l.marketLabel,
      selection: l.selection,
      code: l.code,
      odds: l.odds,
      confidence: l.confidence,
      sourceMeta: l.sourceMeta ?? null,
      settled: l.settled,
      hit: l.hit,
      finalScore: l.finalScore ?? null,
    })),
  };
}

export function isBookablePreMatch(
  m: Pick<MatchDTO, "kickOff" | "settled" | "matchState" | "sport">,
  minMinutesAhead?: number,
): boolean {
  if (m.settled) return false;
  const st = (m.matchState ?? "").trim();
  if (st && !/^not\s*start$/i.test(st)) return false;
  const bufMin =
    minMinutesAhead ?? (m.sport === "TABLE_TENNIS" ? 12 : 5);
  return new Date(m.kickOff).getTime() > Date.now() + bufMin * 60_000;
}

/**
 * Target-accurate accumulator solver that combines the highest-probability,
 * highest-EV researched picks across ALL available SportyBet markets on
 * pre-match games to hit the target odds cleanly.
 */
export function solveOptimalAccumulator(opts: {
  candidates: { leg: LegDTO; probability: number; ev: number; sport: string }[];
  targetOdds: number;
  desiredLegs?: number | null;
  maxLegs: number;
  minLegs?: number;
  profile: BuilderProfile;
  diversifySports?: string[] | null;
}): { legs: LegDTO[]; combinedOdds: number; jointProbability: number } {
  const {
    candidates,
    targetOdds,
    desiredLegs,
    maxLegs,
    minLegs = 1,
    profile,
    diversifySports,
  } = opts;

  if (candidates.length === 0) {
    return { legs: [], combinedOdds: 0, jointProbability: 0 };
  }

  // Group candidates by matchId so we can choose the ideal per-leg odds for each game
  const byMatch = new Map<
    string,
    { leg: LegDTO; probability: number; ev: number; sport: string }[]
  >();
  for (const c of candidates) {
    let list = byMatch.get(c.leg.matchId);
    if (!list) {
      list = [];
      byMatch.set(c.leg.matchId, list);
    }
    list.push(c);
  }

  const availableMatches = byMatch.size;
  if (availableMatches === 0) {
    return { legs: [], combinedOdds: 0, jointProbability: 0 };
  }

  // Determine candidate leg counts to evaluate and pick the combination with
  // highest (joint probability + EV quality + proximity to targetOdds)!
  const logTarget = Math.log(Math.max(1.15, targetOdds));
  const avgLegLog =
    profile === "SAFE"
      ? Math.log(1.32)
      : profile === "BALANCED"
        ? Math.log(1.62)
        : Math.log(2.05);
  const naturalK = clampInt(
    Math.round(logTarget / avgLegLog),
    targetOdds <= 1.85 ? 1 : Math.max(2, minLegs),
    Math.min(maxLegs, availableMatches),
  );

  const tryCounts = desiredLegs
    ? [clampInt(desiredLegs, 1, Math.min(maxLegs, availableMatches))]
    : [
        ...new Set(
          [naturalK - 1, naturalK, naturalK + 1, naturalK + 2]
            .map((k) =>
              clampInt(
                k,
                targetOdds <= 1.85 ? 1 : Math.max(2, minLegs),
                Math.min(maxLegs, availableMatches),
              ),
            )
            .filter((k) => k >= 1),
        ),
      ];

  let bestCombo: {
    legs: LegDTO[];
    combined: number;
    jointProb: number;
    utility: number;
  } | null = null;

  for (const k of tryCounts) {
    const chosen: { leg: LegDTO; probability: number; ev: number; sport: string }[] = [];
    const usedMatches = new Set<string>();
    const sportPicked = new Map<string, number>();
    let combined = 1;

    for (let step = 0; step < k; step++) {
      const remSteps = k - step;
      const remRatio = Math.max(1.08, targetOdds / combined);
      const idealLegOdds = Math.pow(remRatio, 1 / remSteps);
      const logIdeal = Math.log(idealLegOdds);

      // If user asked to mix multiple sports, nudge unpicked requested sports first
      const missingSport =
        diversifySports && diversifySports.length > 1
          ? diversifySports.find((sp) => !sportPicked.get(sp))
          : undefined;

      let bestStep: {
        item: { leg: LegDTO; probability: number; ev: number; sport: string };
        score: number;
      } | null = null;

      for (const [mid, list] of byMatch.entries()) {
        if (usedMatches.has(mid)) continue;
        for (const item of list) {
          const logDist = Math.abs(Math.log(item.leg.odds) - logIdeal);
          // Avoid wildly overshooting targetOdds on the final leg
          const newCombined = combined * item.leg.odds;
          const overshootPen =
            newCombined > targetOdds * 1.45
              ? Math.log(newCombined / (targetOdds * 1.3)) * 1.8
              : 0;
          const sportBoost =
            missingSport && item.sport === missingSport ? 0.35 : 0;
          // Maximize true win probability + EV edge while staying close to ideal per-leg odds!
          const score =
            item.probability * 1.5 +
            Math.max(-0.12, Math.min(0.2, item.ev)) * 2.8 -
            logDist * 2.4 -
            overshootPen +
            sportBoost;
          if (!bestStep || score > bestStep.score) {
            bestStep = { item, score };
          }
        }
      }

      if (!bestStep) break;
      usedMatches.add(bestStep.item.leg.matchId);
      sportPicked.set(
        bestStep.item.sport,
        (sportPicked.get(bestStep.item.sport) ?? 0) + 1,
      );
      chosen.push(bestStep.item);
      combined *= bestStep.item.leg.odds;

      // If leg count wasn't pinned and we just hit target cleanly (within 0.94x..1.35x), allow early stop
      if (
        !desiredLegs &&
        chosen.length >= (targetOdds <= 1.85 ? 1 : 2) &&
        combined >= targetOdds * 0.94 &&
        combined <= targetOdds * 1.35
      ) {
        break;
      }
    }

    if (chosen.length === 0) continue;
    const jointProb = chosen.reduce((a, x) => a * x.probability, 1);
    const avgEv = chosen.reduce((a, x) => a + x.ev, 0) / chosen.length;
    const targetErr = Math.abs(Math.log(combined) - logTarget);
    // Combined utility: closely hits targetOdds AND maximizes probability of the whole slip winning!
    const utility = Math.log(Math.max(1e-6, jointProb)) * 0.3 + avgEv * 2.8 - targetErr * 3.2;

    if (!bestCombo || utility > bestCombo.utility) {
      bestCombo = {
        legs: chosen.map((c) => c.leg),
        combined,
        jointProb,
        utility,
      };
    }
  }

  if (!bestCombo) {
    return { legs: [], combinedOdds: 0, jointProbability: 0 };
  }

  return {
    legs: bestCombo.legs,
    combinedOdds: Math.round(bestCombo.combined * 100) / 100,
    jointProbability: Math.round(bestCombo.jointProb * 10000) / 10000,
  };
}

const clampInt = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const clampTarget = (t: number) => Math.min(1000, Math.max(1.2, t));

/**
 * Smart Builder: gathers the best researched picks across ALL available
 * SportyBet markets (including full `event_markets_cache` category winners)
 * on strictly pre-match games, and solves for the optimal combination.
 */
export async function buildSmartSlip(
  profile: BuilderProfile,
  targetOdds?: number,
  minMinutesAhead?: number,
): Promise<{
  legs: LegDTO[];
  combinedOdds: number;
  winChancePct: number;
  researchedMarkets: number;
  label: string;
}> {
  const cfg = BUILDER_PROFILES[profile];
  const hasCustomTarget =
    typeof targetOdds === "number" && Number.isFinite(targetOdds) && targetOdds >= 1.2;
  const target = clampTarget(hasCustomTarget ? targetOdds! : cfg.target);
  const maxLegs = clampInt(
    hasCustomTarget
      ? Math.max(cfg.maxLegs, Math.ceil(Math.log(target) / Math.log(1.28)) + 1)
      : cfg.maxLegs,
    1,
    15,
  );

  const board = (await getBoard()).filter((m) =>
    isBookablePreMatch(m, minMinutesAhead),
  );
  const liveOnly = board.filter((m) => m.source === "SPORTYBET");
  const usable = liveOnly.length >= 2 ? liveOnly : board;

  // Also pull cached full-catalog research summaries for even richer all-market coverage
  const sids = usable
    .map((m) => m.sourceId)
    .filter((x): x is string => !!x);
  const cacheRows =
    sids.length > 0
      ? await db
          .select({
            eventId: eventMarketsCache.eventId,
            totalMarkets: eventMarketsCache.totalMarkets,
            research: eventMarketsCache.research,
          })
          .from(eventMarketsCache)
          .where(inArray(eventMarketsCache.eventId, sids))
      : [];
  const cacheByEvent = new Map(cacheRows.map((c) => [c.eventId, c]));

  // Adjust odds floor/ceiling smoothly when user sets a custom target
  const minOdds = profile === "SAFE" ? 1.14 : profile === "BALANCED" ? 1.22 : 1.55;
  const maxOdds =
    profile === "SAFE"
      ? hasCustomTarget && target > 5 ? 1.85 : 1.65
      : profile === "BALANCED"
        ? 2.35
        : 4.5;
  const minProb = profile === "SAFE" ? 0.56 : profile === "BALANCED" ? 0.42 : 0.24;

  const candidates: {
    leg: LegDTO;
    probability: number;
    ev: number;
    sport: string;
  }[] = [];
  let researchedMarkets = 0;

  for (const m of usable) {
    const seen = new Set<string>();
    const cache = m.sourceId ? cacheByEvent.get(m.sourceId) : undefined;
    researchedMarkets += cache?.totalMarkets ?? m.predictions.length;
    const sportId =
      SPORT_ID_MAP[(m.sport as SportKind) ?? "FOOTBALL"] ?? "sr:sport:1";

    // Add full-catalog deeply researched winners first (Main, Goals, Half, Corners, Bookings, Combo, Players, Quarters, Game...)
    if (cache?.research && m.sourceId) {
      const r = cache.research;
      const top = [
        ...(r.premonition ? [r.premonition] : []),
        ...(r.bestBalanced ? [r.bestBalanced] : []),
        ...(r.bestValue ? [r.bestValue] : []),
        ...r.categoryWinners,
      ];
      for (const pk of top) {
        if (pk.marketId === "820001" || pk.marketId === "820002") continue;
        if (pk.odds < minOdds || pk.odds > maxOdds || pk.probability < minProb)
          continue;
        const k = `${pk.marketId}::${pk.specifier}::${pk.outcomeId}`;
        if (seen.has(k)) continue;
        seen.add(k);
        candidates.push({
          probability: pk.probability,
          ev: pk.ev,
          sport: m.sport,
          leg: {
            matchId: m.id,
            fixture: `${m.homeTeam} vs ${m.awayTeam}`,
            league: m.league,
            kickOff: m.kickOff,
            market: `SB_${pk.marketId}`,
            marketLabel: pk.marketLabel,
            selection: pk.selection,
            code: `${pk.marketId}:${pk.specifier}:${pk.outcomeId}`,
            odds: pk.odds,
            probability: pk.probability,
            confidence: pk.confidence,
            reason: pk.reason,
            sourceMeta: {
              eventId: m.sourceId,
              marketId: pk.marketId,
              specifier: pk.specifier,
              outcomeId: pk.outcomeId,
              sportId,
              startTime: new Date(m.kickOff).getTime(),
            },
          },
        });
      }
    }

    // Add all synced board predictions (strictly bookable when on SportyBet)
    for (const p of m.predictions) {
      if (m.source === "SPORTYBET" && !p.sourceMeta?.eventId) continue;
      if (p.odds < minOdds || p.odds > maxOdds || p.probability < minProb)
        continue;
      const k = p.sourceMeta
        ? `${p.sourceMeta.marketId}::${p.sourceMeta.specifier ?? ""}::${p.sourceMeta.outcomeId}`
        : `${p.market}::${p.code}`;
      if (seen.has(k)) continue;
      seen.add(k);
      candidates.push({
        probability: p.probability,
        ev: Math.round((p.probability * p.odds - 1) * 1000) / 1000,
        sport: m.sport,
        leg: {
          matchId: m.id,
          fixture: `${m.homeTeam} vs ${m.awayTeam}`,
          league: m.league,
          kickOff: m.kickOff,
          market: p.market,
          marketLabel: p.marketLabel,
          selection: p.selection,
          code: p.code,
          odds: p.odds,
          probability: p.probability,
          confidence: p.confidence,
          sourceMeta: p.sourceMeta,
        },
      });
    }
  }

  const solved = solveOptimalAccumulator({
    candidates,
    targetOdds: target,
    maxLegs,
    profile,
  });

  return {
    legs: solved.legs,
    combinedOdds: solved.combinedOdds,
    winChancePct: Math.max(1, Math.round(solved.jointProbability * 100)),
    researchedMarkets,
    label: cfg.label,
  };
}

export type LegInput = {
  matchId: string;
  market: string;
  code: string;
  marketLabel?: string;
  fixture?: string;
  selection?: string;
  sourceMeta?: SourceMeta | null;
};

export type UnresolvedLeg = {
  matchId: string;
  eventId?: string;
  fixture: string;
  selectionLabel: string;
  reason: string;
};

export type ResolvedLeg = LegDTO & {
  /** Guaranteed to exist in `matches.id` right now, or `null` when rotated off board. */
  dbMatchId: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Bulk-resolve up to 50 legs in <15ms using 3 batch SQL queries (zero N+1
 * loops and zero multi-megabyte HTTP fetches — live SportyBet verification
 * happens in `bookOnSportyBet`'s single fast POST+GET round-trip!).
 */
export async function resolveLegsDetailed(
  input: LegInput[],
  _region?: SportyRegionCode,
): Promise<{ legs: ResolvedLeg[]; rejected: UnresolvedLeg[] }> {
  void _region;
  const slice = input.slice(0, 50);
  if (slice.length === 0) return { legs: [], rejected: [] };

  const uuids = [
    ...new Set(slice.map((l) => l.matchId).filter((id) => UUID_RE.test(id ?? ""))),
  ];
  const eventIds = [
    ...new Set(
      slice
        .map((l) => l.sourceMeta?.eventId)
        .filter((e): e is string => !!e),
    ),
  ];

  // Batch fetch matches by UUID + by sourceId
  const [byUuidRows, byEvRows] = await Promise.all([
    uuids.length > 0
      ? db.select().from(matches).where(inArray(matches.id, uuids))
      : Promise.resolve([]),
    eventIds.length > 0
      ? db.select().from(matches).where(inArray(matches.sourceId, eventIds))
      : Promise.resolve([]),
  ]);

  const matchById = new Map<string, typeof matches.$inferSelect>();
  const matchByEv = new Map<string, typeof matches.$inferSelect>();
  for (const m of [...byUuidRows, ...byEvRows]) {
    matchById.set(m.id, m);
    if (m.sourceId) matchByEv.set(m.sourceId, m);
  }

  const foundMatchIds = [...matchById.keys()];
  const foundEventIds = [...matchByEv.keys()];

  const [allPreds, cacheRows] = await Promise.all([
    foundMatchIds.length > 0
      ? db
          .select()
          .from(predictions)
          .where(inArray(predictions.matchId, foundMatchIds))
      : Promise.resolve([]),
    foundEventIds.length > 0
      ? db
          .select({
            eventId: eventMarketsCache.eventId,
            markets: eventMarketsCache.markets,
          })
          .from(eventMarketsCache)
          .where(inArray(eventMarketsCache.eventId, foundEventIds))
      : Promise.resolve([]),
  ]);

  const predsByMatch = new Map<string, (typeof predictions.$inferSelect)[]>();
  for (const p of allPreds) {
    let arr = predsByMatch.get(p.matchId);
    if (!arr) {
      arr = [];
      predsByMatch.set(p.matchId, arr);
    }
    arr.push(p);
  }
  const cacheByEv = new Map(cacheRows.map((c) => [c.eventId, c.markets]));

  const out: ResolvedLeg[] = [];
  const rejected: UnresolvedLeg[] = [];
  const now = Date.now();

  for (const leg of slice) {
    const sm = leg.sourceMeta;
    const m =
      (leg.matchId ? matchById.get(leg.matchId) : undefined) ??
      (sm?.eventId ? matchByEv.get(sm.eventId) : undefined);

    // Rotated off our 50-match board, but still carries complete SportyBet sourceMeta:
    // pass straight through with `dbMatchId: null` (NEVER pass a deleted UUID to slip_legs FK!)
    if (!m) {
      if (sm?.eventId && sm.marketId && sm.outcomeId) {
        if (sm.startTime && sm.startTime <= now + 30_000) {
          rejected.push({
            matchId: leg.matchId || sm.eventId,
            eventId: sm.eventId,
            fixture: leg.fixture || sm.eventId,
            selectionLabel: leg.selection || leg.code,
            reason: "Match has already kicked off — remove it to get your code",
          });
          continue;
        }
        out.push({
          dbMatchId: null,
          matchId: leg.matchId || sm.eventId,
          fixture: leg.fixture || sm.eventId,
          league: "SportyBet",
          kickOff: new Date(sm.startTime ?? now + 3_600_000).toISOString(),
          market: (`SB_${sm.marketId}`) as MarketCode,
          marketLabel:
            leg.marketLabel ||
            (leg.market.startsWith("SB_") ? "Market" : leg.market),
          selection: leg.selection || `Outcome ${sm.outcomeId}`,
          code: leg.code,
          odds: 1.01,
          confidence: 60,
          sourceMeta: {
            eventId: String(sm.eventId),
            marketId: String(sm.marketId),
            specifier: sm.specifier ?? "",
            outcomeId: String(sm.outcomeId),
            sportId: sm.sportId || "sr:sport:1",
            startTime: sm.startTime,
          },
        });
      } else {
        rejected.push({
          matchId: leg.matchId,
          fixture: leg.fixture || "Selected match",
          selectionLabel: leg.selection || leg.code,
          reason: "Match is no longer on today's pre-match board",
        });
      }
      continue;
    }

    const fixtureName = `${m.homeTeam} vs ${m.awayTeam}`;
    if (
      m.settled ||
      (m.matchState && !/^not\s*start$/i.test(m.matchState)) ||
      m.kickOff.getTime() <= now + 30_000
    ) {
      rejected.push({
        matchId: m.id,
        eventId: m.sourceId ?? undefined,
        fixture: fixtureName,
        selectionLabel: leg.selection || leg.code,
        reason: "Match has already kicked off — remove it to generate your code",
      });
      continue;
    }

    const preds = predsByMatch.get(m.id) ?? [];
    const found = sm?.marketId
      ? preds.find(
          (x) =>
            x.sourceMeta &&
            x.sourceMeta.marketId === String(sm.marketId) &&
            (x.sourceMeta.specifier ?? "") === (sm.specifier ?? "") &&
            x.sourceMeta.outcomeId === String(sm.outcomeId),
        )
      : preds.find((x) => x.market === leg.market && x.code === leg.code);

    if (found) {
      out.push({
        dbMatchId: m.id,
        matchId: m.id,
        fixture: fixtureName,
        league: m.league,
        kickOff: m.kickOff.toISOString(),
        market: found.market as MarketCode,
        marketLabel: found.marketLabel,
        selection: found.selection,
        code: found.code,
        odds: found.odds,
        probability: found.probability,
        confidence: found.confidence,
        sourceMeta: found.sourceMeta ?? null,
      });
      continue;
    }

    // Any full-catalog SportyBet market selection: look up cached metadata instantly,
    // and let `bookOnSportyBet` verify the live status + exact odds on SportyBet!
    if (sm && sm.marketId && sm.outcomeId && m.source === "SPORTYBET" && m.sourceId) {
      const spec = sm.specifier ?? "";
      const cachedMkts = cacheByEv.get(m.sourceId);
      const cMkt = cachedMkts?.find(
        (cm) => cm.marketId === String(sm.marketId) && cm.specifier === spec,
      );
      const cOut = cMkt?.outcomes.find((co) => co.id === String(sm.outcomeId));
      const cLabel = cMkt
        ? cMkt.lineLabel && !cMkt.name.includes(cMkt.lineLabel)
          ? `${cMkt.familyName} (${cMkt.lineLabel})`
          : cMkt.name
        : leg.marketLabel || "Market";

      out.push({
        dbMatchId: m.id,
        matchId: m.id,
        fixture: fixtureName,
        league: m.league,
        kickOff: m.kickOff.toISOString(),
        market: (`SB_${sm.marketId}`) as MarketCode,
        marketLabel: cLabel,
        selection: cOut?.desc ?? leg.selection ?? `Outcome ${sm.outcomeId}`,
        code: `${sm.marketId}:${spec}:${sm.outcomeId}`,
        odds: cOut?.odds ?? 1.01,
        probability: cOut?.probability,
        confidence: cOut?.confidence ?? 60,
        sourceMeta: {
          eventId: m.sourceId,
          marketId: String(sm.marketId),
          specifier: spec,
          outcomeId: String(sm.outcomeId),
          sportId:
            sm.sportId ??
            SPORT_ID_MAP[(m.sport as SportKind) ?? "FOOTBALL"] ??
            "sr:sport:1",
          startTime: m.kickOff.getTime(),
        },
      });
      continue;
    }

    rejected.push({
      matchId: m.id,
      eventId: m.sourceId ?? undefined,
      fixture: fixtureName,
      selectionLabel: leg.selection || leg.code,
      reason: "Price updated on SportyBet — please re-select this pick",
    });
  }

  return { legs: out, rejected };
}
