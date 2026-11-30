// ─────────────────────────────────────────────────────────────
// Full SportyBet market catalog & all-market research cache:
// Fetches 100% of active SportyBet markets for a match, runs
// `analyzeAllMarkets` across every single market & outcome,
// caches the researched catalog + category winners in PostgreSQL,
// and promotes top researched picks from every category onto the
// match's board predictions so Premonition, Specials, Auto-Build,
// and Prompt queries pick from ALL SportyBet markets.
// ─────────────────────────────────────────────────────────────

import { and, eq, like } from "drizzle-orm";
import { db } from "@/db";
import {
  eventMarketsCache,
  matches,
  predictions,
  type CachedResearchSummary,
} from "@/db/schema";
import {
  fetchFullEventMarkets,
  SB_REGION,
  SPORT_ID_MAP,
  type SBMarketSlice,
  type SportKind,
} from "./sportybet";
import { euroHandicapProbs, probsFromLambdas } from "./market-model";
import { analyzeAllMarkets } from "./full-research";
import { bookOdds } from "./engine";
import { normalizeRegion, type SportyRegionCode } from "./format";
import type { EventCatalogDTO, MatchDTO } from "./types";

const CACHE_TTL_MS = 8 * 60_000;

export const SPORT_GROUP_ORDER: Record<string, string[]> = {
  FOOTBALL: [
    "Main",
    "Goals",
    "Half",
    "Corners",
    "Bookings",
    "Combo",
    "Players",
    "Match",
    "Teams",
    "Minutes",
    "Asian",
    "Specials",
    "Bet Builder",
  ],
  BASKETBALL: [
    "Main",
    "Half",
    "Quarters",
    "Points",
    "Players",
    "Stats",
    "Specials",
    "Bet Builder",
  ],
  TABLE_TENNIS: ["Main", "Game", "Sets", "Points", "Specials"],
};

const POPULAR_IDS: Record<string, Set<string>> = {
  FOOTBALL: new Set([
    "1", "60100", "60200", "10", "11", "18", "29", "14", "16",
    "19", "20", "26", "36", "37", "35", "47", "45",
    "60", "68", "75", "166", "139",
  ]),
  BASKETBALL: new Set([
    "219", "223", "225", "227", "228", "229", "220",
    "60", "64", "66", "68", "235", "236", "302", "303", "292",
  ]),
  TABLE_TENNIS: new Set([
    "186", "199", "237", "238", "900103", "900104", "900105",
    "245", "246", "247", "248", "900111",
  ]),
};

export function parseSpecifier(spec: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!spec) return out;
  for (const part of spec.split("|")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function deriveFamily(slice: SBMarketSlice): {
  familyKey: string;
  familyName: string;
  lineLabel: string;
} {
  const sp = parseSpecifier(slice.specifier);
  const scope = [
    sp.quarternr ? `q${sp.quarternr}` : "",
    sp.gamenr ? `g${sp.gamenr}` : "",
    sp.setnr ? `s${sp.setnr}` : "",
    sp.inningnr ? `i${sp.inningnr}` : "",
    sp.player ? `p${sp.player}` : "",
    sp.minsnr ? `m${sp.minsnr}` : "",
  ]
    .filter(Boolean)
    .join(":");

  let familyName = slice.desc
    .replace(/\s+[+-]?\d+(?:\.\d+)?(?::\d+)?$/, "")
    .trim();
  if (!familyName) familyName = slice.desc || `Market ${slice.marketId}`;

  const parts: string[] = [];
  if (sp.minsnr) parts.push(`${sp.minsnr} min`);
  if (sp.hcp) {
    parts.push(
      sp.hcp.includes(":")
        ? sp.hcp
        : Number(sp.hcp) > 0
          ? `+${sp.hcp}`
          : sp.hcp,
    );
  }
  if (sp.total) parts.push(sp.total);
  if (!parts.length && sp.goalnr && !/1st goal/i.test(familyName)) {
    parts.push(`Goal ${sp.goalnr}`);
  }

  return {
    familyKey: scope ? `${slice.marketId}@${scope}` : slice.marketId,
    familyName,
    lineLabel: parts.join(" · "),
  };
}

function cleanGuide(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw
    .replace(/\s+/g, " ")
    .replace(/\*+/g, " · ")
    .trim();
  return trimmed.length > 180 ? `${trimmed.slice(0, 177).trim()}…` : trimmed;
}

function humanOutcomeLabel(desc: string, home: string, away: string): string {
  if (!desc) return "Selection";
  if (desc === "Home") return `${home} Win`;
  if (desc === "Away") return `${away} Win`;
  if (desc === "Home or Draw") return `${home} or Draw`;
  if (desc === "Home or Away") return `${home} or ${away}`;
  if (desc === "Draw or Away") return `Draw or ${away}`;
  if (desc.startsWith("Home (")) return `${home} ${desc.slice(5)}`;
  if (desc.startsWith("Away (")) return `${away} ${desc.slice(5)}`;
  return desc;
}

/**
 * Promote the best deeply-researched picks from EVERY SportyBet category
 * (Premonition, Best Balanced, Best Value, and each Category Winner) into
 * the `predictions` table so board cards, Premonition of the Day, Daily
 * Specials, Auto-Build, and Prompt queries all benefit from 100% full-market
 * research without duplicating already-synced core rows.
 */
export async function promoteResearchedPicksToBoard(
  matchId: string,
  eventId: string,
  sport: string,
  kickOffMs: number,
  research: CachedResearchSummary,
): Promise<void> {
  const candidates = [
    ...(research.premonition ? [research.premonition] : []),
    ...(research.bestBalanced ? [research.bestBalanced] : []),
    ...(research.bestValue ? [research.bestValue] : []),
    ...research.categoryWinners,
  ];
  if (candidates.length === 0) return;

  // Remove previous promoted deep-research picks for this match
  await db
    .delete(predictions)
    .where(and(eq(predictions.matchId, matchId), like(predictions.market, "DEEP_%")));

  const existing = await db
    .select({ sourceMeta: predictions.sourceMeta })
    .from(predictions)
    .where(eq(predictions.matchId, matchId));

  const seen = new Set<string>();
  for (const r of existing) {
    if (r.sourceMeta) {
      seen.add(
        `${r.sourceMeta.marketId}::${r.sourceMeta.specifier ?? ""}::${r.sourceMeta.outcomeId}`,
      );
    }
  }

  const sportId =
    SPORT_ID_MAP[(sport as SportKind) ?? "FOOTBALL"] ?? "sr:sport:1";
  const toInsert: (typeof predictions.$inferInsert)[] = [];

  for (const p of candidates) {
    const key = `${p.marketId}::${p.specifier}::${p.outcomeId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const groupSlug = p.group.toUpperCase().replace(/[^A-Z0-9]/g, "_");
    toInsert.push({
      matchId,
      market: `DEEP_${groupSlug}`,
      marketLabel: p.marketLabel,
      selection: p.selection,
      code: `${p.marketId}:${p.specifier}:${p.outcomeId}`,
      odds: p.odds,
      oddsSource: "SPORTYBET",
      sourceMeta: {
        eventId,
        marketId: p.marketId,
        specifier: p.specifier,
        outcomeId: p.outcomeId,
        sportId,
        startTime: kickOffMs,
      },
      probability: p.probability,
      impliedProb: Math.round((1 / Math.max(1.01, p.odds)) * 1000) / 1000,
      edge: p.edge,
      confidence: p.confidence,
      isValue: p.isValue,
    });
  }

  if (toInsert.length > 0) {
    await db.insert(predictions).values(toInsert);
  }
}

function buildModelFallbackCatalog(match: MatchDTO): EventCatalogDTO {
  const lh = match.modelHomeGoals || 1.4;
  const la = match.modelAwayGoals || 1.1;
  const fp = probsFromLambdas(lh, la);
  const htFp = probsFromLambdas(lh * 0.44, la * 0.44);
  const mk = (
    id: string,
    desc: string,
    specifier: string,
    group: string,
    guide: string,
    items: [string, string, number][],
  ): SBMarketSlice => ({
    marketId: id,
    desc,
    specifier,
    group,
    guide,
    outcomes: items.map(([oid, label, p]) => {
      const clamped = Math.max(0.015, Math.min(0.97, p));
      return {
        id: oid,
        desc: label,
        odds: bookOdds(clamped, 0.05),
        prob: clamped,
        isActive: true,
      };
    }),
  });

  const dnbDen = fp.homeWin + fp.awayWin || 1;
  const h01 = euroHandicapProbs(fp, 0, 1);
  const h10 = euroHandicapProbs(fp, 1, 0);

  const slices: SBMarketSlice[] = [
    mk("1", "1X2", "", "Main", "Who wins in 90 minutes.", [
      ["1", "Home", fp.homeWin],
      ["X", "Draw", fp.draw],
      ["2", "Away", fp.awayWin],
    ]),
    mk("10", "Double Chance", "", "Main", "Covers two of the three match outcomes.", [
      ["1X", "Home or Draw", fp.homeWin + fp.draw],
      ["12", "Home or Away", fp.homeWin + fp.awayWin],
      ["X2", "Draw or Away", fp.draw + fp.awayWin],
    ]),
    mk("11", "Draw No Bet", "", "Main", "Pick the winner — stake refunded if it ends a draw.", [
      ["DH", "Home", fp.homeWin / dnbDen],
      ["DA", "Away", fp.awayWin / dnbDen],
    ]),
    ...(["0.5", "1.5", "2.5", "3.5", "4.5"] as const).map((ln) =>
      mk("18", "Over/Under", `total=${ln}`, "Main", "Total goals scored in 90 minutes.", [
        [`O${ln}`, `Over ${ln}`, fp.overTotals[ln]],
        [`U${ln}`, `Under ${ln}`, 1 - fp.overTotals[ln]],
      ]),
    ),
    mk("29", "GG/NG", "", "Main", "Whether both teams score at least once.", [
      ["GG", "Yes", fp.btts],
      ["NG", "No", 1 - fp.btts],
    ]),
    mk("26", "Odd/Even", "", "Main", "Whether total goals finish odd or even.", [
      ["ODD", "Odd", fp.oddGoals],
      ["EVEN", "Even", 1 - fp.oddGoals],
    ]),
    mk("14", "Handicap 0:1", "hcp=0:1", "Main", "Away team starts with a +1 goal head start.", [
      ["H01_1", "Home (0:1)", h01.home],
      ["H01_X", "Draw (0:1)", h01.draw],
      ["H01_2", "Away (0:1)", h01.away],
    ]),
    mk("14", "Handicap 1:0", "hcp=1:0", "Main", "Home team starts with a +1 goal head start.", [
      ["H10_1", "Home (1:0)", h10.home],
      ["H10_X", "Draw (1:0)", h10.draw],
      ["H10_2", "Away (1:0)", h10.away],
    ]),
    mk("19", `${match.homeTeam} Over/Under`, "total=0.5", "Goals", `Goals by ${match.homeTeam}.`, [
      ["HO0.5", "Over 0.5", fp.homeOver05],
      ["HU0.5", "Under 0.5", 1 - fp.homeOver05],
    ]),
    mk("19", `${match.homeTeam} Over/Under`, "total=1.5", "Goals", `Goals by ${match.homeTeam}.`, [
      ["HO1.5", "Over 1.5", fp.homeOver15],
      ["HU1.5", "Under 1.5", 1 - fp.homeOver15],
    ]),
    mk("20", `${match.awayTeam} Over/Under`, "total=0.5", "Goals", `Goals by ${match.awayTeam}.`, [
      ["AO0.5", "Over 0.5", fp.awayOver05],
      ["AU0.5", "Under 0.5", 1 - fp.awayOver05],
    ]),
    mk("31", `${match.homeTeam} Clean Sheet`, "", "Goals", `${match.homeTeam} concedes zero goals.`, [
      ["HCS_Y", "Yes", fp.homeCleanSheet],
      ["HCS_N", "No", 1 - fp.homeCleanSheet],
    ]),
    mk("60", "1st Half - 1X2", "", "Half", "Result at half-time.", [
      ["HT1", "Home", htFp.homeWin],
      ["HTX", "Draw", htFp.draw],
      ["HT2", "Away", htFp.awayWin],
    ]),
    mk("68", "1st Half - Over/Under", "total=0.5", "Half", "Goals before half-time.", [
      ["HTO0.5", "Over 0.5", htFp.over05],
      ["HTU0.5", "Under 0.5", 1 - htFp.over05],
    ]),
    mk("36", "Over/Under & GG/NG", "total=2.5", "Combo", "Total goals (2.5) + both teams score.", [
      ["O25Y", "Over 2.5 & Yes", fp.over25AndYes],
      ["O25N", "Over 2.5 & No", fp.over25AndNo],
      ["U25Y", "Under 2.5 & Yes", fp.under25AndYes],
      ["U25N", "Under 2.5 & No", fp.under25AndNo],
    ]),
  ];

  const analyzed = analyzeAllMarkets({
    slices,
    sport: match.sport,
    home: match.homeTeam,
    away: match.awayTeam,
    priorLh: lh,
    priorLa: la,
    popularIds: POPULAR_IDS[match.sport] ?? POPULAR_IDS.FOOTBALL,
    groupOrder: SPORT_GROUP_ORDER[match.sport] ?? SPORT_GROUP_ORDER.FOOTBALL,
    cleanGuide,
    humanLabel: humanOutcomeLabel,
    deriveFamily,
  });

  return {
    matchId: match.id,
    eventId: null,
    sport: match.sport,
    source: "MODEL_FALLBACK",
    matchStatus: match.matchState ?? "Not start",
    totalMarkets: analyzed.markets.length,
    totalOutcomes: analyzed.totalOutcomes,
    fetchedAt: new Date().toISOString(),
    groups: analyzed.groups,
    research: analyzed.research,
    markets: analyzed.markets,
  };
}

/**
 * Retrieve and deeply research 100% of every active SportyBet market on a match.
 */
export async function getEventCatalog(
  match: MatchDTO,
  opts?: { forceRefresh?: boolean; region?: SportyRegionCode },
): Promise<EventCatalogDTO> {
  if (match.source !== "SPORTYBET" || !match.sourceId) {
    return buildModelFallbackCatalog(match);
  }

  const eventId = match.sourceId;
  const region = normalizeRegion(opts?.region ?? SB_REGION);

  const [cached] = await db
    .select()
    .from(eventMarketsCache)
    .where(eq(eventMarketsCache.eventId, eventId));

  const isFresh =
    cached &&
    !opts?.forceRefresh &&
    cached.research != null &&
    Date.now() - cached.fetchedAt.getTime() < CACHE_TTL_MS &&
    cached.markets.length > 0;

  if (isFresh) {
    return {
      matchId: match.id,
      eventId,
      sport: match.sport,
      source: "SPORTYBET_LIVE",
      matchStatus: cached.matchStatus,
      totalMarkets: cached.totalMarkets,
      totalOutcomes: cached.totalOutcomes,
      fetchedAt: cached.fetchedAt.toISOString(),
      groups: cached.groups,
      research: cached.research ?? null,
      markets: cached.markets,
    };
  }

  const live = await fetchFullEventMarkets(eventId, region);
  if (live && live.markets.length > 0) {
    const analyzed = analyzeAllMarkets({
      slices: live.markets,
      sport: match.sport,
      home: match.homeTeam,
      away: match.awayTeam,
      priorLh: match.modelHomeGoals,
      priorLa: match.modelAwayGoals,
      popularIds: POPULAR_IDS[match.sport] ?? POPULAR_IDS.FOOTBALL,
      groupOrder: SPORT_GROUP_ORDER[match.sport] ?? SPORT_GROUP_ORDER.FOOTBALL,
      cleanGuide,
      humanLabel: humanOutcomeLabel,
      deriveFamily,
    });

    const now = new Date();
    await db
      .insert(eventMarketsCache)
      .values({
        eventId,
        sport: match.sport,
        matchStatus: live.matchStatus,
        totalMarkets: analyzed.markets.length,
        totalOutcomes: analyzed.totalOutcomes,
        groups: analyzed.groups,
        research: analyzed.research,
        markets: analyzed.markets,
        fetchedAt: now,
      })
      .onConflictDoUpdate({
        target: eventMarketsCache.eventId,
        set: {
          matchStatus: live.matchStatus,
          totalMarkets: analyzed.markets.length,
          totalOutcomes: analyzed.totalOutcomes,
          groups: analyzed.groups,
          research: analyzed.research,
          markets: analyzed.markets,
          fetchedAt: now,
        },
      });

    await db
      .update(matches)
      .set({
        totalMarketSize: analyzed.markets.length,
        researchedMarkets: analyzed.markets.length,
        matchState: live.matchStatus || match.matchState,
      })
      .where(eq(matches.id, match.id))
      .catch(() => {});

    // Promote top researched picks from EVERY category onto the board for this match
    if (live.status === 0 && (!live.matchStatus || /^not\s*start$/i.test(live.matchStatus))) {
      await promoteResearchedPicksToBoard(
        match.id,
        eventId,
        match.sport,
        live.kickOffMs,
        analyzed.research,
      ).catch(() => {});
    }

    return {
      matchId: match.id,
      eventId,
      sport: match.sport,
      source: "SPORTYBET_LIVE",
      matchStatus: live.matchStatus,
      totalMarkets: analyzed.markets.length,
      totalOutcomes: analyzed.totalOutcomes,
      fetchedAt: now.toISOString(),
      groups: analyzed.groups,
      research: analyzed.research,
      markets: analyzed.markets,
    };
  }

  if (cached && cached.markets.length > 0) {
    return {
      matchId: match.id,
      eventId,
      sport: match.sport,
      source: "SPORTYBET_LIVE",
      matchStatus: cached.matchStatus,
      totalMarkets: cached.totalMarkets,
      totalOutcomes: cached.totalOutcomes,
      fetchedAt: cached.fetchedAt.toISOString(),
      groups: cached.groups,
      research: cached.research ?? null,
      markets: cached.markets,
    };
  }

  return buildModelFallbackCatalog(match);
}

/**
 * Verify a single catalog outcome and return its researched probability & live odds.
 */
export async function verifyCatalogOutcome(
  match: MatchDTO,
  meta: { marketId: string; specifier: string; outcomeId: string },
  region?: SportyRegionCode,
): Promise<{
  marketLabel: string;
  selection: string;
  odds: number;
  confidence: number;
  probability: number;
} | null> {
  const catalog = await getEventCatalog(match, { region });
  const spec = meta.specifier ?? "";
  const mkt = catalog.markets.find(
    (m) => m.marketId === String(meta.marketId) && m.specifier === spec,
  );
  if (!mkt) return null;
  const out = mkt.outcomes.find((o) => o.id === String(meta.outcomeId));
  if (!out) return null;
  const label =
    mkt.lineLabel && !mkt.name.includes(mkt.lineLabel)
      ? `${mkt.familyName} (${mkt.lineLabel})`
      : mkt.name;
  return {
    marketLabel: label,
    selection: out.desc,
    odds: out.odds,
    confidence: out.confidence,
    probability: out.probability,
  };
}
