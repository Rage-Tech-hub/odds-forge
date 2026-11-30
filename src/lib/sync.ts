// ─────────────────────────────────────────────────────────────
// Feed sync & board-wide all-market deep research:
// 1. Pulls live SportyBet fixtures across Football, Basketball
//    and Table Tennis, preserving stable match UUIDs on upsert.
// 2. Stores ONLY genuine, active SportyBet outcomes (never fake
//    model-priced rows on live fixtures).
// 3. Runs full-catalog deep research across EVERY active market
//    on upcoming fixtures so Premonition, Daily Specials, Smart
//    Builder, and Prompt queries pick from 100% of markets.
// 4. Never stalls user requests when the board is already warm.
// ─────────────────────────────────────────────────────────────

import { and, desc, eq, inArray, lt, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  eventMarketsCache,
  matches,
  predictions,
  syncLog,
} from "@/db/schema";
import {
  fetchFullEventMarkets,
  fetchUpcomingFootball,
  fetchUpcomingSport,
  selByDesc,
  SPORT_ID_MAP,
  SPORTS,
  type SBEvent,
  type SBMarketSlice,
  type SBOutcome,
} from "./sportybet";
import {
  blendLambdas,
  deVig,
  euroHandicapProbs,
  fitFromMarket,
  probsFromLambdas,
} from "./market-model";
import { powerDeVig } from "./full-research";
import { confidenceFor, runModel } from "./engine";
import { buildStats, TEAMS, type TeamDef } from "./teams";
import {
  buildMarketAnalysis,
  buildMarketFactors,
  buildTwoWayAnalysis,
  buildTwoWayFactors,
} from "./narrative";
import { LEAGUE_CODES, leaguePriority } from "./leagues";
import { getEventCatalog, parseSpecifier } from "./catalog";
import { getBoard } from "./queries";
import { ensureDailySpecials } from "./specials";
import { settleBoard } from "./settle";

export const AUTO_SYNC_INTERVAL_MS = 15 * 60_000; // 15 minutes, 24/7 every day

function leagueCodeFor(league: string, category: string): string {
  for (const [re, code] of LEAGUE_CODES) if (re.test(league)) return code;
  return (
    league
      .replace(/[^a-zA-Z ]/g, "")
      .split(" ")
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || category.slice(0, 3).toUpperCase()
  );
}

const normName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const TEAM_ALIAS: [RegExp, string][] = [
  [/^manchestercity|^mancity/, "MCI"],
  [/^tottenham|^spurs/, "TOT"],
  [/^atleticomadrid/, "ATM"],
  [/^athleticclub|^athleticbilbao/, "ATH"],
  [/^borussiadortmund|^dortmund|^bvb/, "BVB"],
  [/^rbleipzig|^rasenballsportleipzig|^leipzig/, "RBL"],
  [/^eintrachtfrankfurt|^frankfurt/, "SGE"],
  [/^bayern/, "BAY"],
  [/parissaint|^psg/, "PSG"],
  [/olympiquedemarseille|^marseille|^olympiquemarseille/, "OM"],
  [/^fcporto|^porto/, "POR"],
  [/benfica/, "BEN"],
  [/ajax/, "AJA"],
  [/feyenoord/, "FEY"],
  [/^celtic/, "CEL"],
  [/^rangers/, "RAN"],
  [/galatasaray/, "GAL"],
  [/fenerbahce/, "FEN"],
  [/flamengo/, "FLA"],
  [/palmeiras/, "PAL"],
  [/^(fc)?inter(nazionale|nationale)?(milan|milano)?$/, "INT"],
  [/^(as)?roma(fc)?$/, "ROM"],
  [/^sscnapoli|^napoli/, "NAP"],
  [/^astonvilla/, "AVL"],
];

function matchTeam(name: string): TeamDef | null {
  const n = normName(name);
  for (const t of Object.values(TEAMS)) {
    if (normName(t.name) === n) return t;
  }
  for (const [re, key] of TEAM_ALIAS) if (re.test(n)) return TEAMS[key];
  return null;
}

const BADGE_PALETTE = [
  "#C8F64D", "#39D0FF", "#E8C468", "#FF5A5A", "#9B6BDD", "#FF9B3D",
  "#4FCE6E", "#5A8FFF", "#F95D78", "#6CABDD", "#F6E04D", "#C7346E",
];

function teamColor(name: string, curated: TeamDef | null): string {
  if (curated) return curated.color;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BADGE_PALETTE[h % BADGE_PALETTE.length];
}

const shortCode = (name: string, curated: TeamDef | null) =>
  curated?.short ??
  (normName(name).slice(0, 3).toUpperCase() || name.slice(0, 3).toUpperCase());

function humanDesc(desc: string, home: string, away: string): string {
  if (desc === "Home") return `${home} Win`;
  if (desc === "Away") return `${away} Win`;
  if (desc === "Home or Draw") return `${home} or Draw`;
  if (desc === "Home or Away") return `${home} or ${away}`;
  if (desc === "Draw or Away") return `Draw or ${away}`;
  if (desc.startsWith("Home (")) return `${home} ${desc.slice(5)}`;
  if (desc.startsWith("Away (")) return `${away} ${desc.slice(5)}`;
  return desc;
}

/** Upsert match row by `sourceId` so `match.id` UUID NEVER changes across resyncs. */
async function upsertMatchBySourceId(
  sourceId: string,
  values: typeof matches.$inferInsert,
): Promise<string> {
  const [existing] = await db
    .select({ id: matches.id, researchedMarkets: matches.researchedMarkets })
    .from(matches)
    .where(and(eq(matches.source, "SPORTYBET"), eq(matches.sourceId, sourceId)))
    .limit(1);

  if (existing) {
    const { id: _ignore, createdAt: _ca, ...updateVals } = values;
    void _ignore;
    void _ca;
    // Preserve researchedMarkets count if already researched
    if (!updateVals.researchedMarkets && existing.researchedMarkets > 0) {
      updateVals.researchedMarkets = existing.researchedMarkets;
    }
    await db
      .update(matches)
      .set({ ...updateVals, matchState: "Not start", settled: false })
      .where(eq(matches.id, existing.id));
    // Replace non-DEEP predictions (keep DEEP_* until refreshed)
    await db
      .delete(predictions)
      .where(
        and(
          eq(predictions.matchId, existing.id),
          sql`${predictions.market} NOT LIKE 'DEEP_%'`,
        ),
      );
    return existing.id;
  }

  const [inserted] = await db
    .insert(matches)
    .values({ ...values, matchState: "Not start", settled: false })
    .returning({ id: matches.id });
  return inserted.id;
}

function pushLiveSlice(
  rows: (typeof predictions.$inferInsert)[],
  matchId: string,
  e: SBEvent,
  market: string,
  marketLabel: string,
  slice: SBMarketSlice | undefined,
  codePrefix: string,
  opts?: { customProbs?: (o: SBOutcome) => number | null; allowValue?: boolean },
) {
  if (!slice) return;
  const active = slice.outcomes.filter(
    (o) => o.isActive && Number.isFinite(o.odds) && o.odds > 1.01,
  );
  if (active.length === 0) return;
  const devig =
    active.length >= 2
      ? powerDeVig(active.map((o) => o.odds), slice.marketId)
      : active.map((o) => Math.min(0.98, 1 / o.odds));
  const sportId = SPORT_ID_MAP[e.sport];

  active.forEach((o, i) => {
    const odds = Math.round(o.odds * 100) / 100;
    const implied = 1 / odds;
    const custom = opts?.customProbs ? opts.customProbs(o) : null;
    const fair =
      o.prob !== undefined && Number.isFinite(o.prob)
        ? 0.65 * devig[i] + 0.35 * o.prob
        : devig[i];
    const rawP = custom !== null ? 0.65 * custom + 0.35 * fair : fair;
    const prob = Math.max(0.005, Math.min(0.99, Math.round(rawP * 1000) / 1000));
    const edge = Math.round((prob - implied) * 1000) / 1000;
    rows.push({
      matchId,
      market,
      marketLabel,
      selection: humanDesc(o.desc, e.home, e.away),
      code: `${codePrefix}${o.id}`,
      odds,
      oddsSource: "SPORTYBET",
      sourceMeta: {
        eventId: e.eventId,
        marketId: slice.marketId,
        specifier: slice.specifier,
        outcomeId: o.id,
        sportId,
        startTime: e.kickOffMs,
      },
      probability: prob,
      impliedProb: Math.round(implied * 1000) / 1000,
      edge,
      confidence: confidenceFor(prob, opts?.allowValue ? edge : 0),
      isValue:
        !!opts?.allowValue && edge >= 0.018 && prob >= 0.3 && odds >= 1.18 && odds <= 5.5,
    });
  });
}

/**
 * Push a genuine SportyBet outcome ONLY (never inserts fake model-priced
 * outcomes onto a live SportyBet match, so every single pick is 100% bookable).
 */
function pushRealPred(
  rows: (typeof predictions.$inferInsert)[],
  matchId: string,
  e: SBEvent,
  market: string,
  marketLabel: string,
  selection: string,
  code: string,
  modelProb: number,
  outcome: SBOutcome | undefined,
  marketId: string,
  specifier = "",
) {
  if (!outcome || !outcome.isActive || !Number.isFinite(outcome.odds) || outcome.odds <= 1.01) {
    return;
  }
  const odds = Math.round(outcome.odds * 100) / 100;
  const implied = 1 / odds;
  const fair = outcome.prob && Number.isFinite(outcome.prob) ? outcome.prob : implied * 0.95;
  const blended =
    Math.abs(modelProb - fair) > 0.22
      ? 0.35 * modelProb + 0.65 * fair
      : 0.65 * modelProb + 0.35 * fair;
  const prob = Math.max(0.005, Math.min(0.99, Math.round(blended * 1000) / 1000));
  const edge = Math.round((prob - implied) * 1000) / 1000;
  rows.push({
    matchId,
    market,
    marketLabel,
    selection,
    code,
    odds,
    oddsSource: "SPORTYBET",
    sourceMeta: {
      eventId: e.eventId,
      marketId,
      specifier,
      outcomeId: outcome.id,
      sportId: "sr:sport:1",
      startTime: e.kickOffMs,
    },
    probability: prob,
    impliedProb: Math.round(implied * 1000) / 1000,
    edge,
    confidence: confidenceFor(prob, edge),
    isValue: edge >= 0.018 && prob >= 0.3 && odds >= 1.18 && odds <= 5.5,
  });
}

async function analyzeFootball(
  e: SBEvent,
  prevImplied: Map<string, number>,
): Promise<string | null> {
  const oHome = selByDesc(e.oneXtwo, "Home", "1");
  const oDraw = selByDesc(e.oneXtwo, "Draw", "X");
  const oAway = selByDesc(e.oneXtwo, "Away", "2");
  if (!oHome || !oDraw || !oAway) return null;

  const oOver25 = selByDesc(e.ou25, "Over 2.5");
  const oUnder25 = selByDesc(e.ou25, "Under 2.5");
  const oBttsY = selByDesc(e.btts, "Yes", "GG");
  const oBttsN = selByDesc(e.btts, "No", "NG");

  const kickOff = new Date(e.kickOffMs);
  const home = matchTeam(e.home);
  const away = matchTeam(e.away);
  const enriched = !!(home || away);

  const [pH, pD, pA] = powerDeVig([oHome.odds, oDraw.odds, oAway.odds]);
  const pOver =
    oOver25 && oUnder25 ? powerDeVig([oOver25.odds, oUnder25.odds])[0] : undefined;
  const fit = fitFromMarket(pH, pD, pA, pOver);

  let lh = fit.lambdaHome;
  let la = fit.lambdaAway;
  if (home || away) {
    const rating = runModel({
      homeAttack: home?.attack ?? 1.35,
      awayAttack: away?.attack ?? 1.35,
      homeDefense: home?.defense ?? 1.35,
      awayDefense: away?.defense ?? 1.35,
      homeForm: home?.form ?? "DDDDD",
      awayForm: away?.form ?? "DDDDD",
    });
    const b = blendLambdas(
      fit.lambdaHome,
      fit.lambdaAway,
      rating.expectedHomeGoals,
      rating.expectedAwayGoals,
      0.6,
    );
    lh = b.lh;
    la = b.la;
  }

  const probs = probsFromLambdas(lh, la);
  const predicted = probs.scores[0];
  const predictedScore = `${predicted.h}-${predicted.a}`;

  const newImplied = 1 / oHome.odds;
  const oldImplied = prevImplied.get(e.eventId);
  const steam =
    oldImplied !== undefined
      ? Math.round((newImplied - oldImplied) * 1000) / 10
      : null;

  const analysis = buildMarketAnalysis({
    home: e.home,
    away: e.away,
    league: e.league,
    kickoff: kickOff,
    odds: {
      home: oHome.odds,
      draw: oDraw.odds,
      away: oAway.odds,
      over: oOver25?.odds,
      btts: oBttsY?.odds,
    },
    lambdaH: lh,
    lambdaA: la,
    homeWin: probs.homeWin,
    draw: probs.draw,
    awayWin: probs.awayWin,
    over25: probs.over25,
    btts: probs.btts,
    predictedScore,
    fitQuality: fit.fitQuality,
    enriched,
  });

  const factors = buildMarketFactors({
    home: e.home,
    away: e.away,
    lambdaH: lh,
    lambdaA: la,
    homeWin: probs.homeWin,
    awayWin: probs.awayWin,
    over25: probs.over25,
    btts: probs.btts,
    predictedScore,
    enriched,
  });
  if (home && home.injuries.length)
    factors.push(`${e.home}: ${home.injuries.length} flagged absentee(s)`);
  if (away && away.injuries.length)
    factors.push(`${e.away}: ${away.injuries.length} flagged absentee(s)`);
  if (steam !== null && Math.abs(steam) >= 2)
    factors.push(
      steam > 0
        ? `Home odds shortening (+${steam.toFixed(1)}%)`
        : `Home odds drifting (${steam.toFixed(1)}%)`,
    );

  const matchId = await upsertMatchBySourceId(e.eventId, {
    source: "SPORTYBET",
    sourceId: e.eventId,
    sport: "FOOTBALL",
    totalMarketSize: e.totalMarketSize,
    enriched,
    steam,
    league: e.league,
    leagueCode: leagueCodeFor(e.league, e.category),
    country: e.category,
    round: "",
    venue: "",
    referee: "",
    kickOff,
    homeTeam: e.home,
    awayTeam: e.away,
    homeShort: shortCode(e.home, home),
    awayShort: shortCode(e.away, away),
    homeColor: teamColor(e.home, home),
    awayColor: teamColor(e.away, away),
    homeForm: home?.form ?? "",
    awayForm: away?.form ?? "",
    homePos: home?.pos ?? 0,
    awayPos: away?.pos ?? 0,
    homePoints: home?.pts ?? 0,
    awayPoints: away?.pts ?? 0,
    homeAttack: Math.round(lh * 100) / 100,
    awayAttack: Math.round(la * 100) / 100,
    homeDefense: home?.defense ?? Math.round(la * 100) / 100,
    awayDefense: away?.defense ?? Math.round(lh * 100) / 100,
    homeXg: home?.xg ?? Math.round(lh * 100) / 100,
    awayXg: away?.xg ?? Math.round(la * 100) / 100,
    homeCleanSheets: home?.cleanSheets ?? 0,
    awayCleanSheets: away?.cleanSheets ?? 0,
    homeStats: home
      ? buildStats(home)
      : {
          played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0,
          bttsRate: Math.round(probs.btts * 100),
          over25Rate: Math.round(probs.over25 * 100),
          cornersFor: 0, cardsPerGame: 0,
        },
    awayStats: away
      ? buildStats(away)
      : {
          played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0,
          bttsRate: Math.round(probs.btts * 100),
          over25Rate: Math.round(probs.over25 * 100),
          cornersFor: 0, cardsPerGame: 0,
        },
    h2h: [],
    homeInjuries: home?.injuries ?? [],
    awayInjuries: away?.injuries ?? [],
    keyFactors: factors,
    analysis: analysis.join("\n\n"),
    modelHomeGoals: Math.round(lh * 100) / 100,
    modelAwayGoals: Math.round(la * 100) / 100,
    predictedScore,
  });

  const rows: (typeof predictions.$inferInsert)[] = [];
  pushRealPred(rows, matchId, e, "1X2", "1X2", `${e.home} Win`, "1", probs.homeWin, oHome, "1");
  pushRealPred(rows, matchId, e, "1X2", "1X2", "Draw", "X", probs.draw, oDraw, "1");
  pushRealPred(rows, matchId, e, "1X2", "1X2", `${e.away} Win`, "2", probs.awayWin, oAway, "1");

  pushRealPred(rows, matchId, e, "DOUBLE_CHANCE", "Double Chance", `${e.home} or Draw`, "1X", probs.homeWin + probs.draw, selByDesc(e.doubleChance, "Home or Draw", "1X"), "10");
  pushRealPred(rows, matchId, e, "DOUBLE_CHANCE", "Double Chance", `${e.home} or ${e.away}`, "12", probs.homeWin + probs.awayWin, selByDesc(e.doubleChance, "Home or Away", "12"), "10");
  pushRealPred(rows, matchId, e, "DOUBLE_CHANCE", "Double Chance", `Draw or ${e.away}`, "X2", probs.draw + probs.awayWin, selByDesc(e.doubleChance, "Draw or Away", "X2"), "10");

  const dnbDen = probs.homeWin + probs.awayWin || 1;
  pushRealPred(rows, matchId, e, "DNB", "Draw No Bet", `${e.home} (DNB)`, "DH", probs.homeWin / dnbDen, selByDesc(e.dnb, "Home"), "11");
  pushRealPred(rows, matchId, e, "DNB", "Draw No Bet", `${e.away} (DNB)`, "DA", probs.awayWin / dnbDen, selByDesc(e.dnb, "Away"), "11");

  pushRealPred(rows, matchId, e, "OU05", "Over/Under 0.5", "Over 0.5 Goals", "O0.5", probs.over05, selByDesc(e.ou05, "Over 0.5"), "18", "total=0.5");
  pushRealPred(rows, matchId, e, "OU05", "Over/Under 0.5", "Under 0.5 Goals", "U0.5", 1 - probs.over05, selByDesc(e.ou05, "Under 0.5"), "18", "total=0.5");
  pushRealPred(rows, matchId, e, "OU15", "Over/Under 1.5", "Over 1.5 Goals", "O1.5", probs.over15, selByDesc(e.ou15, "Over 1.5"), "18", "total=1.5");
  pushRealPred(rows, matchId, e, "OU15", "Over/Under 1.5", "Under 1.5 Goals", "U1.5", 1 - probs.over15, selByDesc(e.ou15, "Under 1.5"), "18", "total=1.5");
  pushRealPred(rows, matchId, e, "OU25", "Over/Under 2.5", "Over 2.5 Goals", "O2.5", probs.over25, oOver25, "18", "total=2.5");
  pushRealPred(rows, matchId, e, "OU25", "Over/Under 2.5", "Under 2.5 Goals", "U2.5", 1 - probs.over25, oUnder25, "18", "total=2.5");
  pushRealPred(rows, matchId, e, "OU35", "Over/Under 3.5", "Over 3.5 Goals", "O3.5", probs.over35, selByDesc(e.ou35, "Over 3.5"), "18", "total=3.5");
  pushRealPred(rows, matchId, e, "OU35", "Over/Under 3.5", "Under 3.5 Goals", "U3.5", 1 - probs.over35, selByDesc(e.ou35, "Under 3.5"), "18", "total=3.5");
  pushRealPred(rows, matchId, e, "OU45", "Over/Under 4.5", "Over 4.5 Goals", "O4.5", probs.over45, selByDesc(e.ou45, "Over 4.5"), "18", "total=4.5");
  pushRealPred(rows, matchId, e, "OU45", "Over/Under 4.5", "Under 4.5 Goals", "U4.5", 1 - probs.over45, selByDesc(e.ou45, "Under 4.5"), "18", "total=4.5");

  pushRealPred(rows, matchId, e, "BTTS", "GG/NG", "GG (Both Score — Yes)", "GG", probs.btts, oBttsY, "29");
  pushRealPred(rows, matchId, e, "BTTS", "GG/NG", "NG (Both Score — No)", "NG", 1 - probs.btts, oBttsN, "29");

  if (e.handicap) {
    const hcpSpec = parseSpecifier(e.handicap.specifier).hcp ?? "";
    const eh = /^\d+:\d+$/.test(hcpSpec)
      ? euroHandicapProbs(
          probs,
          ...(hcpSpec.split(":").map(Number) as [number, number]),
        )
      : null;
    pushLiveSlice(rows, matchId, e, "HANDICAP", e.handicap.desc || `Handicap ${hcpSpec}`, e.handicap, "HCP_", {
      allowValue: !!eh,
      customProbs: eh
        ? (o) => {
            const d = o.desc.toLowerCase();
            if (d.startsWith("home")) return eh.home;
            if (d.startsWith("draw")) return eh.draw;
            if (d.startsWith("away")) return eh.away;
            return null;
          }
        : undefined,
    });
  }
  pushLiveSlice(rows, matchId, e, "ASIAN_HCP", e.asianHcp?.desc || "Asian Handicap", e.asianHcp, "AH_");
  if (e.homeOu) {
    const ln = parseSpecifier(e.homeOu.specifier).total ?? "";
    pushLiveSlice(rows, matchId, e, "HOME_OU", `${e.home} Over/Under ${ln}`, e.homeOu, "HOU_");
  }
  if (e.awayOu) {
    const ln = parseSpecifier(e.awayOu.specifier).total ?? "";
    pushLiveSlice(rows, matchId, e, "AWAY_OU", `${e.away} Over/Under ${ln}`, e.awayOu, "AOU_");
  }
  pushLiveSlice(rows, matchId, e, "ODD_EVEN", "Odd/Even Goals", e.oddEven, "OE_");
  pushLiveSlice(rows, matchId, e, "COMBO_OUGG", "Over/Under 2.5 & GG/NG", e.comboOuGg, "OUGG_", {
    allowValue: true,
    customProbs: (o) => {
      const d = o.desc.toLowerCase();
      if (d.includes("over") && d.includes("yes")) return probs.over25AndYes;
      if (d.includes("under") && d.includes("yes")) return probs.under25AndYes;
      if (d.includes("over") && d.includes("no")) return probs.over25AndNo;
      if (d.includes("under") && d.includes("no")) return probs.under25AndNo;
      return null;
    },
  });
  pushLiveSlice(rows, matchId, e, "HTFT", "Half Time / Full Time", e.htft, "HTFT_");
  pushLiveSlice(rows, matchId, e, "HT_1X2", "1st Half - 1X2", e.ht1x2, "HT1X2_");
  if (e.htOu) {
    const ln = parseSpecifier(e.htOu.specifier).total ?? "";
    pushLiveSlice(rows, matchId, e, "HT_OU", `1st Half - Over/Under ${ln}`, e.htOu, "HTOU_");
  }
  if (e.cornersOu) {
    const ln = parseSpecifier(e.cornersOu.specifier).total ?? "";
    pushLiveSlice(rows, matchId, e, "CORNERS_OU", `Corners - Over/Under ${ln}`, e.cornersOu, "CRN_");
  }
  if (e.bookingsOu) {
    const ln = parseSpecifier(e.bookingsOu.specifier).total ?? "";
    pushLiveSlice(rows, matchId, e, "BOOKINGS_OU", `Bookings - Over/Under ${ln}`, e.bookingsOu, "BKG_");
  }

  if (rows.length > 0) await db.insert(predictions).values(rows);
  return matchId;
}

function totalLineOf(specifier?: string): number | null {
  const m = /total=([\d.]+)/.exec(specifier ?? "");
  return m ? parseFloat(m[1]) : null;
}

async function hydrateTableTennisEvent(e: SBEvent): Promise<SBEvent> {
  if (e.winner && (e.totals || e.g1Winner)) return e;
  const full = await fetchFullEventMarkets(e.eventId);
  if (!full || full.markets.length === 0 || full.status !== 0) return e;
  const find = (id: string) => full.markets.find((m) => m.marketId === id);
  const findBalanced = (id: string) => {
    const list = full.markets.filter(
      (m) => m.marketId === id && m.outcomes.length >= 2,
    );
    list.sort(
      (a, b) =>
        Math.abs(a.outcomes[0].odds - 1.85) -
        Math.abs(b.outcomes[0].odds - 1.85),
    );
    return list[0];
  };
  return {
    ...e,
    totalMarketSize: full.markets.length,
    winner: e.winner ?? find("186"),
    ttCs: e.ttCs ?? find("199"),
    spread: e.spread ?? findBalanced("237"),
    totals: e.totals ?? findBalanced("238"),
    oddEven: e.oddEven ?? find("900105"),
    g1Winner: e.g1Winner ?? find("245"),
    g1Hcp: e.g1Hcp ?? findBalanced("246"),
    g1Totals: e.g1Totals ?? findBalanced("247"),
  };
}

async function analyzeTwoWay(
  rawEvent: SBEvent,
  prevImplied: Map<string, number>,
): Promise<string | null> {
  const e =
    rawEvent.sport === "TABLE_TENNIS"
      ? await hydrateTableTennisEvent(rawEvent)
      : rawEvent;

  const wh = selByDesc(e.winner, "Home", "1");
  const wa = selByDesc(e.winner, "Away", "2");
  if (!wh || !wa || wh.odds <= 1.01 || wa.odds <= 1.01) return null;

  const [pH, pA] = deVig([wh.odds, wa.odds]);
  const over = e.totals?.outcomes.find((o) => /^over/i.test(o.desc) && o.isActive);
  const under = e.totals?.outcomes.find((o) => /^under/i.test(o.desc) && o.isActive);
  const line = e.totals ? totalLineOf(e.totals.specifier) : null;
  const pOver = over && under ? powerDeVig([over.odds, under.odds])[0] : null;

  const sportLabel = e.sport === "BASKETBALL" ? "basketball" : "table tennis";
  const favIsHome = pH >= pA;
  const sportId = SPORT_ID_MAP[e.sport];

  const newImplied = 1 / wh.odds;
  const oldImplied = prevImplied.get(e.eventId);
  const steam =
    oldImplied !== undefined
      ? Math.round((newImplied - oldImplied) * 1000) / 10
      : null;

  const analysis = buildTwoWayAnalysis({
    home: e.home,
    away: e.away,
    sportLabel,
    pHome: pH,
    pAway: pA,
    oddsHome: wh.odds,
    oddsAway: wa.odds,
    totalLine: line,
    pOver,
    overOdds: over?.odds,
  });
  const factors = buildTwoWayFactors({
    home: e.home,
    away: e.away,
    sportLabel,
    pHome: pH,
    pAway: pA,
    totalLine: line,
  });
  if (e.totalMarketSize > 2) {
    factors.push(`${e.totalMarketSize} SportyBet markets analysed on this match`);
  }

  const matchId = await upsertMatchBySourceId(e.eventId, {
    source: "SPORTYBET",
    sourceId: e.eventId,
    sport: e.sport,
    totalMarketSize: e.totalMarketSize,
    enriched: false,
    steam,
    league: e.league,
    leagueCode: leagueCodeFor(e.league, e.category),
    country: e.category,
    round: "",
    venue: "",
    referee: "",
    kickOff: new Date(e.kickOffMs),
    homeTeam: e.home,
    awayTeam: e.away,
    homeShort: shortCode(e.home, null),
    awayShort: shortCode(e.away, null),
    homeColor: teamColor(e.home, null),
    awayColor: teamColor(e.away, null),
    homeForm: "",
    awayForm: "",
    homePos: 0,
    awayPos: 0,
    homePoints: 0,
    awayPoints: 0,
    homeAttack: 0,
    awayAttack: 0,
    homeDefense: 0,
    awayDefense: 0,
    homeXg: 0,
    awayXg: 0,
    homeCleanSheets: 0,
    awayCleanSheets: 0,
    homeStats: {
      played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0,
      bttsRate: 0, over25Rate: 0, cornersFor: 0, cardsPerGame: 0,
    },
    awayStats: {
      played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0,
      bttsRate: 0, over25Rate: 0, cornersFor: 0, cardsPerGame: 0,
    },
    h2h: [],
    homeInjuries: [],
    awayInjuries: [],
    keyFactors: factors,
    analysis: analysis.join("\n\n"),
    modelHomeGoals: 0,
    modelAwayGoals: 0,
    predictedScore: favIsHome
      ? `${Math.round(pH * 100)}%`
      : `${Math.round(pA * 100)}%`,
  });

  const rows: (typeof predictions.$inferInsert)[] = [];
  const pushWinner = (selection: string, code: string, prob: number, o: SBOutcome) => {
    const odds = Math.round(o.odds * 100) / 100;
    const implied = 1 / odds;
    const edge = Math.round((prob - implied) * 1000) / 1000;
    rows.push({
      matchId,
      market: "WINNER",
      marketLabel: e.sport === "BASKETBALL" ? "Winner (incl. OT)" : "Match Winner",
      selection,
      code,
      odds,
      oddsSource: "SPORTYBET",
      sourceMeta: {
        eventId: e.eventId,
        marketId: e.winner!.marketId,
        specifier: "",
        outcomeId: o.id,
        sportId,
        startTime: e.kickOffMs,
      },
      probability: Math.round(prob * 1000) / 1000,
      impliedProb: Math.round(implied * 1000) / 1000,
      edge,
      confidence: confidenceFor(prob, 0),
      isValue: false,
    });
  };

  pushWinner(`${e.home} Win`, "H", pH, wh);
  pushWinner(`${e.away} Win`, "A", pA, wa);

  if (e.sport === "BASKETBALL") {
    if (e.spread) {
      const hcp = parseSpecifier(e.spread.specifier).hcp ?? "";
      pushLiveSlice(rows, matchId, e, "SPREAD", `Handicap (incl. OT) ${hcp}`.trim(), e.spread, "SPR_");
    }
    if (e.totals && over && under && line !== null) {
      const pushTot = (sel: string, code: string, prob: number, o: SBOutcome) => {
        const odds = Math.round(o.odds * 100) / 100;
        const implied = 1 / odds;
        rows.push({
          matchId,
          market: "TOTALS",
          marketLabel: `Total Points (incl. OT) ${line}`,
          selection: sel,
          code,
          odds,
          oddsSource: "SPORTYBET",
          sourceMeta: {
            eventId: e.eventId,
            marketId: "225",
            specifier: e.totals!.specifier,
            outcomeId: o.id,
            sportId,
            startTime: e.kickOffMs,
          },
          probability: Math.round(prob * 1000) / 1000,
          impliedProb: Math.round(implied * 1000) / 1000,
          edge: Math.round((prob - implied) * 1000) / 1000,
          confidence: confidenceFor(prob, 0),
          isValue: false,
        });
      };
      pushTot(`Over ${line} Points`, `O${line}`, pOver ?? 0.5, over);
      pushTot(`Under ${line} Points`, `U${line}`, 1 - (pOver ?? 0.5), under);
    }
    if (e.homeTotals) {
      const ln = totalLineOf(e.homeTotals.specifier);
      pushLiveSlice(rows, matchId, e, "HOME_TOTALS", `${e.home} Points ${ln ?? ""}`.trim(), e.homeTotals, "HTOT_");
    }
    if (e.awayTotals) {
      const ln = totalLineOf(e.awayTotals.specifier);
      pushLiveSlice(rows, matchId, e, "AWAY_TOTALS", `${e.away} Points ${ln ?? ""}`.trim(), e.awayTotals, "ATOT_");
    }
    pushLiveSlice(rows, matchId, e, "ODD_EVEN", "Odd/Even (incl. OT)", e.oddEven, "OE_");
    pushLiveSlice(rows, matchId, e, "HT_1X2", "1st Half - 1X2", e.ht1x2, "HT1X2_");
    if (e.htSpread) {
      const hcp = parseSpecifier(e.htSpread.specifier).hcp ?? "";
      pushLiveSlice(rows, matchId, e, "HT_SPREAD", `1st Half - Handicap ${hcp}`.trim(), e.htSpread, "HTSPR_");
    }
    if (e.htTotals) {
      const ln = totalLineOf(e.htTotals.specifier);
      pushLiveSlice(rows, matchId, e, "HT_TOTALS", `1st Half - Over/Under ${ln ?? ""}`.trim(), e.htTotals, "HTOU_");
    }
    pushLiveSlice(rows, matchId, e, "Q1_1X2", "1st Quarter - 1X2", e.q1_1x2, "Q1_");
    if (e.q1Totals) {
      const ln = totalLineOf(e.q1Totals.specifier);
      pushLiveSlice(rows, matchId, e, "Q1_TOTALS", `1st Quarter - Over/Under ${ln ?? ""}`.trim(), e.q1Totals, "Q1OU_");
    }
    if (e.q1Spread) {
      const hcp = parseSpecifier(e.q1Spread.specifier).hcp ?? "";
      pushLiveSlice(rows, matchId, e, "Q1_SPREAD", `1st Quarter - Handicap ${hcp}`.trim(), e.q1Spread, "Q1SPR_");
    }
  } else {
    if (e.totals) {
      const ln = totalLineOf(e.totals.specifier);
      pushLiveSlice(rows, matchId, e, "TT_TOTALS", `Total Points ${ln ?? ""}`.trim(), e.totals, "TTOT_");
    }
    if (e.spread) {
      const hcp = parseSpecifier(e.spread.specifier).hcp ?? "";
      pushLiveSlice(rows, matchId, e, "TT_HCP", `Point Handicap ${hcp}`.trim(), e.spread, "TTHCP_");
    }
    pushLiveSlice(rows, matchId, e, "TT_CS", "Correct Score (Games)", e.ttCs, "TTCS_");
    pushLiveSlice(rows, matchId, e, "ODD_EVEN", "Total Points Odd/Even", e.oddEven, "OE_");
    pushLiveSlice(rows, matchId, e, "G1_WINNER", "1st Game - Winner", e.g1Winner, "G1W_");
    if (e.g1Totals) {
      const ln = totalLineOf(e.g1Totals.specifier);
      pushLiveSlice(rows, matchId, e, "G1_TOTALS", `1st Game - Total Points ${ln ?? ""}`.trim(), e.g1Totals, "G1OT_");
    }
    if (e.g1Hcp) {
      const hcp = parseSpecifier(e.g1Hcp.specifier).hcp ?? "";
      pushLiveSlice(rows, matchId, e, "G1_HCP", `1st Game - Point Handicap ${hcp}`.trim(), e.g1Hcp, "G1HCP_");
    }
  }

  if (rows.length > 0) await db.insert(predictions).values(rows);
  return matchId;
}

/**
 * Deeply research 100% of every active SportyBet market across upcoming
 * fixtures on the board (concurrency 6), populating `event_markets_cache`
 * and promoting each match's top all-market & category picks into `predictions`.
 */
let deepResearching = false;

export async function runBoardDeepResearch(maxMatches = 52): Promise<{
  matchesResearched: number;
  totalMarketsResearched: number;
  totalOutcomesResearched: number;
}> {
  if (deepResearching) {
    return { matchesResearched: 0, totalMarketsResearched: 0, totalOutcomesResearched: 0 };
  }
  deepResearching = true;
  try {
    const board = await getBoard();
    const now = Date.now();
    const targets = board
      .filter(
        (m) =>
          m.source === "SPORTYBET" &&
          !!m.sourceId &&
          !m.settled &&
          new Date(m.kickOff).getTime() > now + 5 * 60_000,
      )
      .sort((a, b) => {
        // Unresearched matches first, then highest market count
        const aDone = a.researchedMarkets > 0 ? 1 : 0;
        const bDone = b.researchedMarkets > 0 ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return b.totalMarketSize - a.totalMarketSize;
      })
      .slice(0, maxMatches);

    let matchesResearched = 0;
    let totalMarketsResearched = 0;
    let totalOutcomesResearched = 0;

    for (let i = 0; i < targets.length; i += 3) {
      const batch = targets.slice(i, i + 3);
      const results = await Promise.all(
        batch.map((m) => getEventCatalog(m).catch(() => null)),
      );
      for (const cat of results) {
        if (cat && cat.source === "SPORTYBET_LIVE") {
          matchesResearched++;
          totalMarketsResearched += cat.totalMarkets;
          totalOutcomesResearched += cat.totalOutcomes;
        }
      }
    }

    return {
      matchesResearched,
      totalMarketsResearched,
      totalOutcomesResearched,
    };
  } finally {
    deepResearching = false;
  }
}

// ── Orchestration ────────────────────────────────────────────

let syncPromise: Promise<{
  ok: boolean;
  count: number;
  researchedMarkets?: number;
  message: string;
}> | null = null;

export async function syncFromSportyBet(opts?: {
  deepResearchLimit?: number;
  fastResponse?: boolean;
}): Promise<{
  ok: boolean;
  count: number;
  researchedMarkets?: number;
  message: string;
}> {
  if (syncPromise) return syncPromise;
  syncPromise = (async () => {
    try {
      const bbCfg = SPORTS.find((s) => s.kind === "BASKETBALL")!;
      const ttCfg = SPORTS.find((s) => s.kind === "TABLE_TENNIS")!;
      const [football, basketball, tableTennis] = await Promise.all([
        fetchUpcomingFootball(48, 3),
        fetchUpcomingSport(bbCfg.sportId, bbCfg.marketIds, "BASKETBALL", 48, 2),
        fetchUpcomingSport(ttCfg.sportId, ttCfg.marketIds, "TABLE_TENNIS", 48, 2),
      ]);

      const now = Date.now();
      // Give buffer before kickoff so pre-match codes never die immediately
      const inWindow = (e: SBEvent) => {
        const minBuffer =
          e.sport === "TABLE_TENNIS" ? 15 * 60_000 : 8 * 60_000;
        return (
          e.kickOffMs >= now + minBuffer &&
          e.kickOffMs <= now + 44 * 3_600_000
        );
      };

      const depthBonus = (n: number) =>
        Math.min(18, Math.round(Math.log2(Math.max(1, n)) * 2));

      const rankedFootball = football
        .filter(inWindow)
        .map((e) => ({
          e,
          score:
            leaguePriority(e.league, e.home, e.away) +
            depthBonus(e.totalMarketSize),
        }))
        .sort((a, b) => b.score - a.score || a.e.kickOffMs - b.e.kickOffMs)
        .map((x) => x.e);

      const rankedBasketball = basketball
        .filter(inWindow)
        .map((e) => ({
          e,
          score:
            leaguePriority(e.league, e.home, e.away) +
            depthBonus(e.totalMarketSize) * 1.5,
        }))
        .sort((a, b) => b.score - a.score || a.e.kickOffMs - b.e.kickOffMs)
        .map((x) => x.e);

      const rankedTT = tableTennis
        .filter(inWindow)
        .map((e) => ({
          e,
          score:
            leaguePriority(e.league, e.home, e.away) +
            Math.min(35, e.totalMarketSize * 2),
        }))
        .sort((a, b) => b.score - a.score || a.e.kickOffMs - b.e.kickOffMs)
        .map((x) => x.e);

      const chosen = [
        ...rankedFootball.slice(0, 28),
        ...rankedBasketball.slice(0, 12),
        ...rankedTT.slice(0, 10),
      ];

      if (chosen.length < 4) {
        throw new Error(`feed too thin (${chosen.length} events)`);
      }

      const prevRows = await db
        .select({ sourceId: matches.sourceId, implied: predictions.impliedProb })
        .from(predictions)
        .innerJoin(matches, eq(predictions.matchId, matches.id))
        .where(
          and(
            eq(matches.source, "SPORTYBET"),
            sql`(${predictions.market} = '1X2' AND ${predictions.code} = '1') OR (${predictions.market} = 'WINNER' AND ${predictions.code} = 'H')`,
          ),
        );
      const prevImplied = new Map<string, number>();
      for (const r of prevRows) {
        if (r.sourceId && !prevImplied.has(r.sourceId))
          prevImplied.set(r.sourceId, r.implied);
      }

      const keptIds: string[] = [];
      let inserted = 0;
      for (const e of chosen) {
        try {
          const mid =
            e.sport === "FOOTBALL"
              ? await analyzeFootball(e, prevImplied)
              : await analyzeTwoWay(e, prevImplied);
          if (mid) {
            keptIds.push(mid);
            inserted++;
          }
        } catch (err) {
          console.error("analyze failed for", e.eventId, err);
        }
      }

      // Prune dropped unstarted matches & finished matches older than 4h (preserve in-play for settlement!)
      if (keptIds.length >= 4) {
        const dropCutoff = new Date(now + 2 * 60_000);
        const oldCutoff = new Date(now - 4 * 3_600_000);
        await db
          .delete(matches)
          .where(
            and(
              eq(matches.source, "SPORTYBET"),
              notInArray(matches.id, keptIds),
              sql`(${matches.kickOff} > ${dropCutoff} OR (${matches.settled} = true AND ${matches.kickOff} < ${oldCutoff}))`,
            ),
          )
          .catch(() => {});
      }

      // Prune stale market caches older than 6h
      await db
        .delete(eventMarketsCache)
        .where(lt(eventMarketsCache.fetchedAt, new Date(now - 6 * 3_600_000)))
        .catch(() => {});

      // For interactive clicks (fastResponse), return fresh fixtures in ~3s and finish
      // all 50 full-catalog researches + daily specials + settlements in the background!
      if (opts?.fastResponse) {
        await db.insert(syncLog).values({
          status: "OK",
          count: inserted,
          message: `${inserted} matches synced · researching all markets`,
        });
        void (async () => {
          const deep = await runBoardDeepResearch(opts.deepResearchLimit ?? 50).catch(
            () => ({ totalMarketsResearched: 0 }),
          );
          await ensureDailySpecials().catch(() => {});
          await settleBoard().catch(() => {});
          if (deep.totalMarketsResearched > 0) {
            await db
              .insert(syncLog)
              .values({
                status: "OK",
                count: inserted,
                message: `${inserted} matches synced · ${deep.totalMarketsResearched.toLocaleString()} markets researched`,
              })
              .catch(() => {});
          }
        })();
        const statusNow = await getFeedStatus();
        return {
          ok: true,
          count: inserted,
          researchedMarkets: statusNow.totalResearchedMarkets,
          message: "synced",
        };
      }

      // Full background cycle: research all markets, refresh today's specials, settle finished games
      const deepLimit = opts?.deepResearchLimit ?? 50;
      const deep = await runBoardDeepResearch(deepLimit);
      await ensureDailySpecials().catch(() => {});
      await settleBoard().catch(() => {});

      await db.insert(syncLog).values({
        status: "OK",
        count: inserted,
        message: `${inserted} matches synced · ${deep.totalMarketsResearched.toLocaleString()} markets researched`,
      });
      return {
        ok: true,
        count: inserted,
        researchedMarkets: deep.totalMarketsResearched,
        message: "synced",
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown error";
      await db
        .insert(syncLog)
        .values({ status: "ERROR", count: 0, message })
        .catch(() => {});
      return { ok: false, count: 0, message };
    } finally {
      syncPromise = null;
    }
  })();

  return syncPromise;
}

export async function getFeedStatus(): Promise<{
  mode: "LIVE" | "FALLBACK";
  lastSyncAt: string | null;
  nextSyncAt: string;
  dateKey: string;
  autoUpdate: boolean;
  refreshIntervalMin: number;
  liveCount: number;
  totalResearchedMarkets: number;
  totalResearchedOutcomes: number;
}> {
  const [log] = await db
    .select()
    .from(syncLog)
    .orderBy(desc(syncLog.createdAt))
    .limit(1);
  const live = await db
    .select({
      sourceId: matches.sourceId,
      kickOff: matches.kickOff,
      settled: matches.settled,
      researchedMarkets: matches.researchedMarkets,
    })
    .from(matches)
    .where(eq(matches.source, "SPORTYBET"));

  const now = Date.now();
  const upcoming = live.filter(
    (m) => !m.settled && m.kickOff.getTime() > now,
  );
  const sids = upcoming
    .map((m) => m.sourceId)
    .filter((s): s is string => !!s);

  let totalResearchedMarkets = 0;
  let totalResearchedOutcomes = 0;
  if (sids.length > 0) {
    const caches = await db
      .select({
        tm: eventMarketsCache.totalMarkets,
        to: eventMarketsCache.totalOutcomes,
      })
      .from(eventMarketsCache)
      .where(inArray(eventMarketsCache.eventId, sids));
    for (const c of caches) {
      totalResearchedMarkets += c.tm;
      totalResearchedOutcomes += c.to;
    }
  }

  const lastMs = log?.createdAt?.getTime() ?? now;
  const nextMs = Math.max(now + 60_000, lastMs + AUTO_SYNC_INTERVAL_MS);

  return {
    mode: upcoming.length >= 5 && log?.status === "OK" ? "LIVE" : "FALLBACK",
    lastSyncAt: log?.createdAt?.toISOString() ?? null,
    nextSyncAt: new Date(nextMs).toISOString(),
    dateKey: new Date(now).toISOString().slice(0, 10),
    autoUpdate: true,
    refreshIntervalMin: Math.round(AUTO_SYNC_INTERVAL_MS / 60_000),
    liveCount: upcoming.length,
    totalResearchedMarkets,
    totalResearchedOutcomes,
  };
}

let lastSettle = 0;

/**
 * Fast, non-blocking daily + intraday freshness:
 * - Automatically detects a new calendar day OR a stale feed (>12 min)
 *   and refreshes matches, all SportyBet markets, Today's Specials & results.
 * - Never blocks warm user requests.
 */
export async function ensureFreshBoard(opts?: { backgroundOnly?: boolean }) {
  try {
    const status = await getFeedStatus();
    const todayKey = new Date().toISOString().slice(0, 10);
    const lastDayKey = status.lastSyncAt ? status.lastSyncAt.slice(0, 10) : "";
    const rolledOverNewDay = lastDayKey !== todayKey;

    if (status.liveCount < 5 && !opts?.backgroundOnly) {
      await syncFromSportyBet({ deepResearchLimit: 50, fastResponse: true });
      return;
    }

    const ageMs = status.lastSyncAt
      ? Date.now() - new Date(status.lastSyncAt).getTime()
      : Infinity;

    if (rolledOverNewDay || ageMs > 12 * 60_000) {
      void syncFromSportyBet({ deepResearchLimit: 50 }).catch(() => {});
    } else if (status.totalResearchedMarkets === 0 && status.liveCount > 0) {
      void runBoardDeepResearch(50).catch(() => {});
    }

    if (Date.now() - lastSettle > 4 * 60_000) {
      lastSettle = Date.now();
      void settleBoard().catch((err) =>
        console.error("settlement pass failed", err),
      );
    }
  } catch {
    /* never break user request */
  }
}

/**
 * Background 24/7 daily scheduler: runs automatically inside the Node server
 * so every new day's games, odds, all-market research, Daily Specials, and
 * match results stay fresh even when nobody has visited for hours.
 */
export function startDailyAutoSync() {
  const g = globalThis as typeof globalThis & {
    __oddsforgeAutoSyncStarted?: boolean;
  };
  if (g.__oddsforgeAutoSyncStarted) return;
  g.__oddsforgeAutoSyncStarted = true;

  const runTick = async () => {
    try {
      const st = await getFeedStatus();
      const todayKey = new Date().toISOString().slice(0, 10);
      const lastDay = st.lastSyncAt ? st.lastSyncAt.slice(0, 10) : "";
      const ageMs = st.lastSyncAt
        ? Date.now() - new Date(st.lastSyncAt).getTime()
        : Infinity;

      if (
        lastDay !== todayKey ||
        st.liveCount < 15 ||
        ageMs >= AUTO_SYNC_INTERVAL_MS - 30_000
      ) {
        await syncFromSportyBet({ deepResearchLimit: 50 });
      } else {
        await ensureDailySpecials().catch(() => {});
        await settleBoard().catch(() => {});
      }
    } catch (err) {
      console.error("[auto-sync] tick failed", err);
    }
  };

  // Initial check 20s after server boot, then every 15 minutes 24/7
  const bootTimer = setTimeout(() => {
    void runTick();
  }, 20_000);
  if (typeof bootTimer.unref === "function") bootTimer.unref();

  const interval = setInterval(() => {
    void runTick();
  }, AUTO_SYNC_INTERVAL_MS);
  if (typeof interval.unref === "function") interval.unref();
}
