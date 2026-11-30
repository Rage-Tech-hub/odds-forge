// ─────────────────────────────────────────────────────────────
// ODDSFORGE All-Market Query & Instruction Engine
// Interprets any plain-English bet request or match research
// question, searches 100% of every deeply-researched SportyBet
// market across Football, Basketball & Table Tennis, and solves
// for the optimal highest-probability combination.
// ─────────────────────────────────────────────────────────────

import { inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  eventMarketsCache,
  type CachedCatalogMarket,
  type CachedCatalogOutcome,
} from "@/db/schema";
import { BUILDER_PROFILES, type BuilderProfile } from "./engine";
import { getEventCatalog } from "./catalog";
import { isBookablePreMatch, solveOptimalAccumulator } from "./queries";
import { SPORT_ID_MAP, type SportKind } from "./sportybet";
import { leaguePriority } from "./leagues";
import { SPORTY_REGIONS, type SportyRegionCode } from "./format";
import type { LegDTO, MatchDTO } from "./types";

type CatalogMatcher = {
  label: string;
  sportHint?: SportKind;
  test: (
    mkt: CachedCatalogMarket,
    out: CachedCatalogOutcome,
    sport: string,
    home: string,
    away: string,
  ) => boolean;
};

export type PromptPlan = {
  raw: string;
  intent: "BUILD_SLIP" | "MATCH_RESEARCH";
  profile: BuilderProfile;
  targetOdds: number | null;
  desiredLegs: number | null;
  maxLegs: number | null;
  minLegOdds: number | null;
  maxLegOdds: number | null;
  leagueKeywords: string[];
  matchedTeams: { matchId: string; label: string }[];
  sports: SportKind[] | null;
  diversifySports: boolean;
  kickoff: { minH: number; maxH: number } | null;
  valueOnly: boolean;
  stake: number | null;
  currency: string | null;
  region: SportyRegionCode | null;
  marketLabels: string[];
  excludeLabels: string[];
  notes: string[];
  // Non-serialized matchers
  matchers: CatalogMatcher[];
  excluders: ((mkt: CachedCatalogMarket, out: CachedCatalogOutcome) => boolean)[];
};

export type SerializedPromptPlan = Omit<PromptPlan, "matchers" | "excluders">;

export type MatchInsightDTO = {
  matchId: string;
  fixture: string;
  league: string;
  sport: string;
  totalMarkets: number;
  totalOutcomes: number;
  metrics: { label: string; value: string }[];
  summary: string;
  alternatives: { label: string; marketLabel: string; selection: string; odds: number; chancePct: number }[];
};

export type PromptResult = {
  plan: SerializedPromptPlan;
  answer: string;
  legs: LegDTO[];
  combinedOdds: number;
  winChancePct: number;
  researchedMatches: number;
  researchedMarkets: number;
  researchedOutcomes: number;
  matchInsights: MatchInsightDTO[];
  warnings: string[];
};

const LEAGUE_WORDS: { kw: string; label: string; re: RegExp; sport?: SportKind }[] = [
  { kw: "champions league", label: "Champions League", re: /champions league|\bucl\b/i, sport: "FOOTBALL" },
  { kw: "europa league", label: "Europa League", re: /europa league|\buel\b/i, sport: "FOOTBALL" },
  { kw: "conference league", label: "Conference League", re: /conference league|\buecl\b/i, sport: "FOOTBALL" },
  { kw: "premier league", label: "Premier League", re: /premier league|\bepl\b/i, sport: "FOOTBALL" },
  { kw: "la liga", label: "La Liga", re: /\bla ?liga\b/i, sport: "FOOTBALL" },
  { kw: "serie a", label: "Serie A", re: /\bserie ?a\b/i, sport: "FOOTBALL" },
  { kw: "bundesliga", label: "Bundesliga", re: /\bbundesliga\b/i, sport: "FOOTBALL" },
  { kw: "ligue 1", label: "Ligue 1", re: /\bligue ?1\b/i, sport: "FOOTBALL" },
  { kw: "eredivisie", label: "Eredivisie", re: /\beredivisie\b/i, sport: "FOOTBALL" },
  { kw: "nations league", label: "Nations League", re: /nations league|\bunl\b/i, sport: "FOOTBALL" },
  { kw: "concacaf", label: "CONCACAF", re: /\bconcacaf\b/i, sport: "FOOTBALL" },
  { kw: "internationals", label: "International", re: /\binternational|world cup|friendl/i, sport: "FOOTBALL" },
  { kw: "primeira", label: "Primeira Liga", re: /\bprimeira|liga portugal/i, sport: "FOOTBALL" },
  { kw: "super lig", label: "Süper Lig", re: /\bs[uü]per lig\b/i, sport: "FOOTBALL" },
  { kw: "brasileir", label: "Brasileirão", re: /brasileir|\bbrazil\b/i, sport: "FOOTBALL" },
  { kw: "copa", label: "Cup / Copa", re: /\bcopa\b|\bfa cup\b|\befl\b/i, sport: "FOOTBALL" },
  { kw: "nba", label: "NBA", re: /\bnba\b/i, sport: "BASKETBALL" },
  { kw: "euroleague", label: "EuroLeague", re: /euroleague|eurocup|fiba|champions league americas/i, sport: "BASKETBALL" },
  { kw: "setka", label: "Setka Cup", re: /\bsetka\b/i, sport: "TABLE_TENNIS" },
  { kw: "wtt", label: "WTT / Challenger", re: /\bwtt\b|challenger series|\bittf\b/i, sport: "TABLE_TENNIS" },
];

const REGION_WORDS: [RegExp, SportyRegionCode][] = [
  [/\bghana(?:ian)?\b|\bghs\b|gh₵|\bcedis?\b/i, "gh"],
  [/\bkenya(?:n)?\b|\bkes\b|\bksh\b|\bshillings?\b/i, "ke"],
  [/\btanzania(?:n)?\b|\btzs\b|\btsh\b/i, "tz"],
  [/\bzambia(?:n)?\b|\bzmw\b|\bkwacha\b/i, "zm"],
  [/\bsouth africa(?:n)?\b|\bzar\b|\brands?\b/i, "za"],
  [/\bcameroon\b|\bxaf\b|\bcfa\b/i, "cm"],
  [/\bnigeria(?:n)?\b|\bngn\b|₦|\bnaira\b/i, "ng"],
  [/\busd\b|\bdollars?\b|\$/i, "int"],
];

function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[₦$€,\s]/g, "").replace(/^(gh₵|ksh|tsh|zk|fcfa)/i, "");
  const km = /^([\d.]+)k$/i.exec(cleaned);
  if (km) return Math.round(parseFloat(km[1]) * 1000);
  const m = /^([\d.]+)m$/i.exec(cleaned);
  if (m) return Math.round(parseFloat(m[1]) * 1_000_000);
  return Math.round(parseFloat(cleaned));
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Find specific board matches named in the user's prompt (handles full names + key words like "Lakers", "Portugal"). */
function findMentionedMatches(
  prompt: string,
  board: MatchDTO[],
): { matchId: string; label: string }[] {
  const GENERIC_TOKENS = new Set([
    "club", "city", "united", "real", "sport", "sporting", "athletic", "atletico",
    "deportivo", "nacional", "union", "racing", "town", "rovers", "county",
    "basket", "basketball", "football", "fc", "sc", "ac", "bc", "cd", "ca", "cf",
    "sk", "kk", "fk", "as", "ss", "cr", "ec", "saint", "san", "los", "las", "new",
    "north", "south", "east", "west", "central", "junior", "juniors", "olympic",
    "safe", "over", "under", "home", "away", "draw", "game", "half", "team", "odds",
    "goals", "points", "match", "today", "tonight", "best", "pick", "picks", "win",
  ]);

  const found: { matchId: string; label: string; strength: number }[] = [];
  for (const m of board) {
    let strength = 0;
    for (const team of [m.homeTeam, m.awayTeam]) {
      const clean = team.replace(/[,()]/g, " ").trim();
      if (
        clean.length >= 4 &&
        new RegExp(`\\b${escapeRe(clean)}\\b`, "i").test(prompt)
      ) {
        strength += 3;
        continue;
      }
      // Check distinctive words (>=5 chars, not generic, not a league/country keyword)
      const tokens = clean
        .split(/\s+/)
        .filter((w) => w.length >= 5 && !GENERIC_TOKENS.has(w.toLowerCase()));
      for (const tok of tokens) {
        if (new RegExp(`\\b${escapeRe(tok)}\\b`, "i").test(prompt)) {
          strength += 2;
          break;
        }
      }
    }
    if (strength > 0) {
      found.push({
        matchId: m.id,
        label: `${m.homeTeam} vs ${m.awayTeam}`,
        strength,
      });
    }
  }

  return found
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 8)
    .map(({ matchId, label }) => ({ matchId, label }));
}

export function interpretPrompt(prompt: string, board: MatchDTO[]): PromptPlan {
  const text = prompt.trim().toLowerCase();
  const notes: string[] = [];
  const matchers: CatalogMatcher[] = [];
  const excluders: PromptPlan["excluders"] = [];
  const marketLabels: string[] = [];
  const excludeLabels: string[] = [];

  const plan: PromptPlan = {
    raw: prompt,
    intent: "BUILD_SLIP",
    profile: "BALANCED",
    targetOdds: null,
    desiredLegs: null,
    maxLegs: null,
    minLegOdds: null,
    maxLegOdds: null,
    leagueKeywords: [],
    matchedTeams: [],
    sports: null,
    diversifySports: false,
    kickoff: null,
    valueOnly: false,
    stake: null,
    currency: null,
    region: null,
    marketLabels,
    excludeLabels,
    notes,
    matchers,
    excluders,
  };

  // ── 1. Per-leg odds constraints FIRST (so they don't confuse target odds!) ──
  const eachRange =
    /(?:each|per\s*(?:leg|game|pick|match)|individual)\s*(?:odds?\s*)?(?:between|from)\s*([\d.]+)\s*(?:and|to|-)\s*([\d.]+)/i.exec(
      text,
    ) ||
    /odds?\s*(?:between|from)\s*([\d.]+)\s*(?:and|to|-)\s*([\d.]+)\s*(?:each|per\s*(?:leg|game|pick))/i.exec(
      text,
    );
  const minLegM =
    /(?:min(?:imum)?\s*odds?|odds?\s*(?:above|over|at least|>=?)|each\s*(?:game|leg|pick)?\s*(?:above|over|at least))\s*([\d.]+)/i.exec(
      text,
    );
  const maxLegM =
    /(?:max(?:imum)?\s*odds?|(?:each|per\s*(?:leg|game|pick))\s*(?:under|below|max|<=?)|odds?\s*(?:under|below)\s*([\d.]+)\s*(?:each|per))/i.exec(
      text,
    );

  if (eachRange) {
    plan.minLegOdds = parseFloat(eachRange[1]);
    plan.maxLegOdds = parseFloat(eachRange[2]);
    notes.push(`Each pick: ${plan.minLegOdds}–${plan.maxLegOdds} odds`);
  } else {
    if (minLegM) {
      const v = parseFloat(minLegM[1]);
      if (v >= 1.02 && v <= 10) {
        plan.minLegOdds = v;
        notes.push(`Min per pick: ${v}`);
      }
    }
    if (maxLegM) {
      const v = parseFloat(maxLegM[1] ?? maxLegM[2]);
      if (v >= 1.08 && v <= 20) {
        plan.maxLegOdds = v;
        notes.push(`Max per pick: ${v}`);
      }
    }
  }

  // ── 2. Total target odds (avoid matching "odd/even" or "odd goals" or per-leg odds) ──
  const strippedForTarget = text
    .replace(/(?:min(?:imum)?|max(?:imum)?)\s*odds?\s*[\d.]+/gi, "")
    .replace(/[\d.]+\s*odd\s*(?:goals?|points?|or\s*even)/gi, "");

  const rangeM =
    /(?:between|from)\s*([\d.]+)\s*(?:and|to|-)\s*([\d.]+)\s*odds?\b/i.exec(
      strippedForTarget,
    ) || /(\d+(?:\.\d+)?)\s*(?:to|-)\s*(\d+(?:\.\d+)?)\s*odds?\b/i.exec(strippedForTarget);
  const targetM =
    /(?:target(?:ing)?|make|reach|around|about|total(?:ing)?|of|give me|want|need|build|get me)?\s*(\d+(?:\.\d+)?)\s*(?:total\s*)?odds?\b/i.exec(
      strippedForTarget,
    ) ||
    /\bodds?\s*(?:of\s*|around\s*)?(\d+(?:\.\d+)?)\b/i.exec(strippedForTarget) ||
    /\b(\d+(?:\.\d+)?)\s*x\b|\bx\s*(\d+(?:\.\d+)?)\b/i.exec(strippedForTarget);

  if (rangeM && !eachRange) {
    const lo = parseFloat(rangeM[1]);
    const hi = parseFloat(rangeM[2]);
    if (lo > 1 && hi >= lo && hi <= 5000) {
      plan.targetOdds = Math.round(Math.sqrt(lo * hi) * 100) / 100;
      notes.push(`Target odds: ${lo}–${hi}`);
    }
  } else if (targetM) {
    const v = parseFloat(targetM[1] ?? targetM[2]);
    if (v >= 1.15 && v <= 5000) {
      plan.targetOdds = v;
      notes.push(`Target odds: ${v}`);
    }
  }

  // ── 3. Number of picks / legs (handles "6 games" AND "6 safe games" / "4 sure picks") ──
  const legsM =
    /(\d{1,2})\s*(?:(?:safe|safest|sure|best|risky|balanced|good|value|strong|top|mixed|football|basketball|nba)\s+){0,2}(?:-\s*)?(?:legs?|folds?|games?|picks?|matches|selections?|events?)\b/i.exec(
      text,
    );
  if (
    /\bsingle\b|\bone\s+(?:sure\s+)?(?:game|pick|bet|match)\b|\bbest\s+(?:single\s+)?(?:bet|pick|premonition)\b|\bsafest\s+(?:single\s+)?(?:bet|pick|game)\b|\bpremonition\b/i.test(
      text,
    ) &&
    !legsM &&
    (!plan.targetOdds || plan.targetOdds <= 2.5)
  ) {
    plan.desiredLegs = 1;
    plan.maxLegs = 1;
    notes.push("Single best pick");
  } else if (/\btreble\b|\btriple\b/i.test(text)) {
    plan.desiredLegs = 3;
    plan.maxLegs = 3;
    notes.push("3 picks");
  } else if (/\bdouble\b/i.test(text) && !/double\s*chance|double\s*result/i.test(text)) {
    plan.desiredLegs = 2;
    plan.maxLegs = 2;
    notes.push("2 picks");
  } else if (/\ball\s+(?:the\s+)?(?:games|matches)\b/i.test(text) && !legsM) {
    plan.desiredLegs = 50;
    plan.maxLegs = 50;
    notes.push("All open matches (up to 50)");
  } else if (legsM) {
    const n = parseInt(legsM[1], 10);
    if (n >= 1 && n <= 50) {
      plan.desiredLegs = n;
      plan.maxLegs = n;
      notes.push(`${n} ${n === 1 ? "pick" : "picks"}`);
    }
  }

  // ── 4. Risk style ──
  const isSafe =
    /\bsafe|safest|sure|surest|banker|low[- ]?risk|careful|steady|conservative|reliable|high[- ]?(?:chance|prob|accuracy|win)|lock|easy\b/i.test(
      text,
    );
  const isRisky =
    /\bjackpot|risky|long[- ]?shot|big\s*odds|high\s*odds|mega|boom|lotto|monster|huge|aggressive|correct\s*score|goalscorer|ht\/ft\b/i.test(
      text,
    );
  const isBalanced = /\bbalanced?|medium|moderate|mid[- ]?risk\b/i.test(text);

  if (isSafe && !isRisky) plan.profile = "SAFE";
  else if (isRisky && !isSafe) plan.profile = "RISKY";
  else if (isBalanced) plan.profile = "BALANCED";
  else if (plan.targetOdds !== null) {
    // Infer sensible style from target odds and leg count
    const perLeg = plan.desiredLegs
      ? Math.pow(plan.targetOdds, 1 / plan.desiredLegs)
      : plan.targetOdds <= 4
        ? 1.35
        : plan.targetOdds <= 15
          ? 1.65
          : 2.05;
    if (perLeg <= 1.5 || plan.targetOdds <= 3.5) plan.profile = "SAFE";
    else if (perLeg >= 1.95 || plan.targetOdds >= 22) plan.profile = "RISKY";
    else plan.profile = "BALANCED";
  } else if (plan.desiredLegs === 1) {
    plan.profile = "SAFE";
  }

  // ── 5. Sports scope & multi-sport mix ──
  const sports = new Set<SportKind>();
  if (/\ball\s*(?:3|three)?\s*sports\b|\bmix(?:ed)?\s*sports?\b|\bevery\s*sport\b|\bacross\s*sports\b/i.test(text)) {
    sports.add("FOOTBALL");
    sports.add("BASKETBALL");
    sports.add("TABLE_TENNIS");
    plan.diversifySports = true;
  }
  if (/\bfootball|soccer|footy\b/i.test(text)) sports.add("FOOTBALL");
  if (/\bbasketball|bball|hoops|\bnba\b|euroleague\b/i.test(text)) sports.add("BASKETBALL");
  if (/table\s*tennis|ping\s*pong|\bsetka\b|\bwtt\b|\btt\b/i.test(text)) sports.add("TABLE_TENNIS");

  // ── 6. Leagues ──
  for (const lw of LEAGUE_WORDS) {
    if (lw.re.test(text)) {
      if (!plan.leagueKeywords.includes(lw.kw)) {
        plan.leagueKeywords.push(lw.kw);
      }
      if (lw.sport && sports.size === 0) sports.add(lw.sport);
    }
  }
  if (/top\s*(?:five|5)?\s*leagues|major\s*leagues|big\s*leagues/i.test(text)) {
    plan.leagueKeywords.push("__top__");
  }

  // ── 7. Negations / exclusions (process BEFORE positive markets so "no corners" doesn't select corners!) ──
  const negClause =
    /(?:no|without|avoid|exclude|skip|don'?t\s*(?:use|include|add|pick))\s+(btts|gg|both teams to score|overs?|unders?|draws?|double chance|corners?|cards?|bookings?|handicaps?|spreads?|basketball|table tennis|football|1x2|straight wins?)/gi;
  let nm: RegExpExecArray | null;
  const negatedWords = new Set<string>();
  while ((nm = negClause.exec(text)) !== null) {
    const bad = nm[1].toLowerCase();
    negatedWords.add(bad);
    excludeLabels.push(bad);
    if (bad.includes("btts") || bad === "gg" || bad.includes("both teams")) {
      excluders.push((m) => ["29", "75", "95", "60000"].includes(m.marketId));
    } else if (bad.startsWith("over")) {
      excluders.push((_, o) => /^over\b/i.test(o.desc));
    } else if (bad.startsWith("under")) {
      excluders.push((_, o) => /^under\b/i.test(o.desc));
    } else if (bad.startsWith("draw")) {
      excluders.push((_, o) => /^draw$/i.test(o.desc));
    } else if (bad.includes("double")) {
      excluders.push((m) => ["10", "63", "85"].includes(m.marketId));
    } else if (bad.startsWith("corner")) {
      excluders.push((m) => m.group === "Corners" || /corner/i.test(m.name));
    } else if (bad.startsWith("card") || bad.startsWith("booking")) {
      excluders.push((m) => m.group === "Bookings" || /booking|card/i.test(m.name));
    } else if (bad.startsWith("handicap") || bad.startsWith("spread")) {
      excluders.push((m) => /handicap/i.test(m.name));
    } else if (bad === "1x2" || bad.includes("straight")) {
      excluders.push((m) => m.marketId === "1" || m.marketId === "219" || m.marketId === "186");
    } else if (bad === "basketball") {
      sports.delete("BASKETBALL");
      if (sports.size === 0) { sports.add("FOOTBALL"); sports.add("TABLE_TENNIS"); }
    } else if (bad === "table tennis") {
      sports.delete("TABLE_TENNIS");
      if (sports.size === 0) { sports.add("FOOTBALL"); sports.add("BASKETBALL"); }
    } else if (bad === "football") {
      sports.delete("FOOTBALL");
      if (sports.size === 0) { sports.add("BASKETBALL"); sports.add("TABLE_TENNIS"); }
    }
  }

  // Strip negated clauses before detecting positive market wishes
  const posText = text.replace(
    /(?:no|without|avoid|exclude|skip|don'?t\s*(?:use|include|add|pick))\s+(?:btts|gg|both teams to score|overs?|unders?|draws?|double chance|corners?|cards?|bookings?|handicaps?|spreads?|basketball|table tennis|football|1x2|straight wins?)/gi,
    " ",
  );

  const dirOver = /\bovers?\b/i.test(posText) && !/\bunders?\b/i.test(posText);
  const dirUnder = /\bunders?\b/i.test(posText) && !/\bovers?\b/i.test(posText);
  const matchDir = (desc: string) =>
    dirOver ? /^over\b/i.test(desc) : dirUnder ? /^under\b/i.test(desc) : true;

  const addMatcher = (m: CatalogMatcher) => {
    matchers.push(m);
    marketLabels.push(m.label);
  };

  // ── 8. Additive all-market matchers (users can combine ANY SportyBet markets!) ──

  // Corners (all lines + team/half corners)
  if (/\bcorners?\b/i.test(posText)) {
    const cLine = /(?:over|under)\s*(\d+(?:\.\d+)?)\s*corners?|corners?\s*(?:over|under)\s*(\d+(?:\.\d+)?)/i.exec(posText);
    const wantLine = cLine ? cLine[1] ?? cLine[2] : null;
    addMatcher({
      label: wantLine ? `Corners ${dirUnder ? "Under" : "Over"} ${wantLine}` : `Corners${dirOver ? " Over" : dirUnder ? " Under" : ""}`,
      sportHint: "FOOTBALL",
      test: (m, o, sp) =>
        sp === "FOOTBALL" &&
        (m.group === "Corners" || m.marketId === "166" || /corners/i.test(m.name)) &&
        (!wantLine || m.specifier.includes(`total=${wantLine}`)) &&
        ((dirOver || dirUnder) ? matchDir(o.desc) : true),
    });
  }

  // Bookings / Cards
  if (/\bbookings?|\bcards?\b|yellow\s*cards?|red\s*cards?/i.test(posText)) {
    const bLine = /(?:over|under)\s*(\d+(?:\.\d+)?)\s*(?:cards?|bookings?)|(?:cards?|bookings?)\s*(?:over|under)\s*(\d+(?:\.\d+)?)/i.exec(posText);
    const wantLine = bLine ? bLine[1] ?? bLine[2] : null;
    const redOnly = /red\s*card/i.test(posText);
    addMatcher({
      label: redOnly ? "Red Card" : wantLine ? `Bookings ${dirUnder ? "Under" : "Over"} ${wantLine}` : "Bookings / Cards",
      sportHint: "FOOTBALL",
      test: (m, o, sp) =>
        sp === "FOOTBALL" &&
        (m.group === "Bookings" || m.marketId === "139") &&
        (!redOnly || /sending off|red card/i.test(m.name)) &&
        (!wantLine || m.specifier.includes(`total=${wantLine}`)) &&
        ((dirOver || dirUnder) ? matchDir(o.desc) : true),
    });
  }

  // Early Payout: 2UP / 1UP / Never Down
  if (/\b2\s*up\b/i.test(posText)) {
    addMatcher({
      label: "1X2 - 2UP",
      sportHint: "FOOTBALL",
      test: (m, o) => m.marketId === "60100" && !/^draw$/i.test(o.desc),
    });
  }
  if (/\b1\s*up\b/i.test(posText)) {
    addMatcher({
      label: "1UP Early Payout",
      sportHint: "FOOTBALL",
      test: (m, o) =>
        (m.marketId === "60200" || m.marketId === "60110") &&
        !/^draw$/i.test(o.desc),
    });
  }

  // Clean sheet & Win to Nil
  if (/clean\s*sheet/i.test(posText)) {
    addMatcher({
      label: "Clean Sheet",
      sportHint: "FOOTBALL",
      test: (m, o) =>
        ["31", "32", "76", "77", "96", "97"].includes(m.marketId) &&
        /^yes$/i.test(o.desc),
    });
  }
  if (/win\s*to\s*nil/i.test(posText)) {
    addMatcher({
      label: "Win to Nil",
      sportHint: "FOOTBALL",
      test: (m, o) =>
        ["33", "34", "900036", "900037"].includes(m.marketId) &&
        /^yes$/i.test(o.desc),
    });
  }

  // Shots / Fouls / Offsides (Match & Teams groups)
  if (/\bshots?\b|\bsot\b|shots on target|\bfouls?\b|\boffsides?\b/i.test(posText)) {
    const statRe = /shots on target|\bsot\b/i.test(posText)
      ? /shots on target/i
      : /\bshots?\b/i.test(posText)
        ? /\bshots\b/i
        : /\boffsides?\b/i.test(posText)
          ? /offside/i
          : /foul/i;
    addMatcher({
      label: "Match / Team Stats",
      sportHint: "FOOTBALL",
      test: (m, o) =>
        (m.group === "Match" || m.group === "Teams" || m.group === "Players") &&
        statRe.test(m.name) &&
        matchDir(o.desc),
    });
  }

  // Goalscorers (strict — NEVER matches "both teams to score" or "over 1.5 goals"!)
  if (/goalscorer|(?:anytime|first|1st|last)\s*scorer|player\s*to\s*score/i.test(posText)) {
    const first = /first|1st/i.test(posText);
    addMatcher({
      label: first ? "1st Goalscorer" : "Anytime Goalscorer",
      sportHint: "FOOTBALL",
      test: (m) => m.marketId === (first ? "38" : "40"),
    });
  }

  // Basketball player props & team stats
  if (/player\s*points|rebounds?|assists?|3[- ]?point|three[- ]?point|free\s*throws?/i.test(posText)) {
    const propRe = /rebound/i.test(posText)
      ? /rebound/i
      : /assist/i.test(posText)
        ? /assist/i
        : /3[- ]?point|three[- ]?point/i.test(posText)
          ? /3-point|3 pts/i
          : /free\s*throw/i.test(posText)
            ? /free throw/i
            : /points/i;
    addMatcher({
      label: "Basketball Player / Stat Props",
      sportHint: "BASKETBALL",
      test: (m, o, sp) =>
        sp === "BASKETBALL" &&
        (m.group === "Players" || m.group === "Stats") &&
        propRe.test(m.name) &&
        ((dirOver || dirUnder) ? matchDir(o.desc) : true),
    });
  }

  // Basketball quarters (Q1..Q4)
  if (/\b(?:1st|2nd|3rd|4th|first|second|third|fourth)\s*quarter\b|\bq[1-4]\b|\bquarters?\b/i.test(posText)) {
    const qNum = /2nd|second|\bq2\b/i.test(posText)
      ? "2"
      : /3rd|third|\bq3\b/i.test(posText)
        ? "3"
        : /4th|fourth|\bq4\b/i.test(posText)
          ? "4"
          : /1st|first|\bq1\b/i.test(posText)
            ? "1"
            : null;
    const wantHcp = /handicap|spread/i.test(posText);
    const wantTot = dirOver || dirUnder || /total|points/i.test(posText);
    addMatcher({
      label: qNum ? `Quarter ${qNum}` : "Quarter Markets",
      sportHint: "BASKETBALL",
      test: (m, o, sp) =>
        sp === "BASKETBALL" &&
        (m.group === "Quarters" || m.specifier.includes("quarternr=")) &&
        (!qNum || m.specifier.includes(`quarternr=${qNum}`)) &&
        (!wantHcp || /handicap/i.test(m.name)) &&
        (!wantTot || (m.specifier.includes("total=") && matchDir(o.desc))),
    });
  }

  // Table Tennis 1st Game / Game markets
  if (/\b(?:1st|first)\s*game\b|\bgame\s*1\b|extra\s*points|deuce/i.test(posText)) {
    const isDeuce = /extra\s*points|deuce/i.test(posText);
    const wantHcp = /handicap|spread/i.test(posText);
    const wantTot = dirOver || dirUnder || /total|points/i.test(posText);
    const wantWin = /winner|\bwins?\b/i.test(posText);
    addMatcher({
      label: isDeuce
        ? "1st Game Extra Points"
        : wantWin
          ? "1st Game Winner"
          : wantTot
            ? "1st Game Total Points"
            : wantHcp
              ? "1st Game Handicap"
              : "1st Game (Table Tennis)",
      sportHint: "TABLE_TENNIS",
      test: (m, o, sp) => {
        if (sp !== "TABLE_TENNIS") return false;
        if (isDeuce) return m.marketId === "900111";
        if (wantHcp) return m.marketId === "246";
        if (wantTot) return m.marketId === "247" && matchDir(o.desc);
        if (wantWin) return m.marketId === "245";
        return m.marketId === "245" || m.group === "Game";
      },
    });
  }

  // 1st Half & 2nd Half markets (SPORT-SAFE: "goals" -> Football only; "basketball" -> Basketball only!)
  const has1H = /\b(?:1st|first)\s*half\b|\bht\b(?!\s*\/\s*ft)/i.test(posText);
  const has2H = /\b(?:2nd|second)\s*half\b/i.test(posText);
  if (/\bht\s*\/\s*ft\b|half\s*time\s*\/\s*full\s*time/i.test(posText)) {
    addMatcher({
      label: "Half Time / Full Time",
      test: (m) => m.marketId === "47",
    });
  } else if (has1H || has2H) {
    const pfx = has2H ? "2nd" : "1st";
    const mentionsGoals = /\bgoals?|0\.5|1\.5|2\.5\b/i.test(posText);
    const hLine = /(?:over|under)\s*(0\.5|1\.5|2\.5)/i.exec(posText)?.[1] ?? null;
    const wantHcp = /handicap|spread/i.test(posText);
    const wantGg = /btts|\bgg\b|both teams/i.test(posText);
    const wantDc = /double chance|\bdc\b/i.test(posText);
    const wantTot = dirOver || dirUnder || mentionsGoals || /total|points/i.test(posText);
    addMatcher({
      label: `${pfx} Half${hLine ? ` ${dirUnder ? "Under" : "Over"} ${hLine}` : dirOver ? " Over" : dirUnder ? " Under" : ""}`,
      sportHint: mentionsGoals && !sports.has("BASKETBALL") ? "FOOTBALL" : undefined,
      test: (m, o, sp) => {
        if (mentionsGoals && !sports.has("BASKETBALL") && sp !== "FOOTBALL")
          return false;
        if (has1H) {
          if (wantGg) return m.marketId === "75" && /^yes/i.test(o.desc);
          if (wantDc) return m.marketId === "63";
          if (wantHcp) return m.marketId === "65" || m.marketId === "66";
          if (wantTot) {
            return (
              m.marketId === "68" &&
              (!hLine || m.specifier === `total=${hLine}`) &&
              matchDir(o.desc)
            );
          }
          return ["60", "63", "64", "68"].includes(m.marketId);
        }
        // 2nd half
        if (wantGg) return m.marketId === "95" && /^yes/i.test(o.desc);
        if (wantDc) return m.marketId === "85";
        if (wantHcp) return m.marketId === "87" || m.marketId === "88";
        if (wantTot) {
          return (
            m.marketId === "90" &&
            (!hLine || m.specifier === `total=${hLine}`) &&
            matchDir(o.desc)
          );
        }
        return ["83", "85", "86", "90"].includes(m.marketId);
      },
    });
  }

  // Both halves / Win either half / Multigoals
  if (/goal\s*in\s*both\s*halves|both\s*halves/i.test(posText)) {
    addMatcher({
      label: "Both Halves Goals",
      sportHint: "FOOTBALL",
      test: (m, o) => ["900984", "58", "59", "56", "57"].includes(m.marketId) && /^yes$/i.test(o.desc),
    });
  }
  if (/win\s*either\s*half/i.test(posText)) {
    addMatcher({
      label: "Win Either Half",
      sportHint: "FOOTBALL",
      test: (m, o) => (m.marketId === "50" || m.marketId === "51") && /^yes$/i.test(o.desc),
    });
  }
  if (/multi\s*goals?|goal\s*range|goal\s*bounds/i.test(posText)) {
    addMatcher({
      label: "Multigoals / Goal Range",
      sportHint: "FOOTBALL",
      test: (m) => ["25", "548", "450001"].includes(m.marketId),
    });
  }

  // Correct Score
  if (/correct\s*score|exact\s*score/i.test(posText)) {
    addMatcher({
      label: "Correct Score",
      test: (m) => m.marketId === "45" || m.marketId === "199",
    });
  }

  // Combo markets (e.g. "over 2.5 and gg", "1x2 & over", "combo")
  const isCombo =
    /\bcombos?\b|(?:1x2|win|dc|double chance)\s*(?:&|and)\s*(?:over|under|gg|btts)|(?:over|under)\s*[\d.]*\s*(?:&|and)\s*(?:gg|btts)/i.test(
      posText,
    );
  if (isCombo) {
    addMatcher({
      label: "Combo Markets",
      test: (m) =>
        m.group === "Combo" ||
        ["35", "36", "37", "546", "547", "292", "1174"].includes(m.marketId),
    });
  }

  // BTTS / GG / NG
  if (
    !isCombo &&
    !has1H &&
    !has2H &&
    /\bbtts\b|both\s*teams\s*(?:to\s*)?score|\bgg\b|\bng\b|no\s*goal/i.test(posText)
  ) {
    const wantNo = /\bng\b|no\s*goal|btts\s*no/i.test(posText);
    addMatcher({
      label: wantNo ? "GG/NG — No" : "GG/NG — Yes",
      sportHint: "FOOTBALL",
      test: (m, o) =>
        m.marketId === "29" &&
        (wantNo ? /^no|\bng\b/i.test(o.desc) : /^yes|\bgg\b/i.test(o.desc)),
    });
  }

  // Specific football Over/Under goal lines (0.5, 1.5, 2.5, 3.5, 4.5)
  if (!isCombo && !has1H && !has2H && !/corners?|cards?|bookings?/i.test(posText)) {
    const goalLineRe = /\b(over|under|o|u)\s*(0\.5|1\.5|2\.5|3\.5|4\.5)\b/gi;
    let gm: RegExpExecArray | null;
    while ((gm = goalLineRe.exec(posText)) !== null) {
      const isOv = gm[1].toLowerCase().startsWith("o");
      const ln = gm[2];
      addMatcher({
        label: `${isOv ? "Over" : "Under"} ${ln} Goals`,
        sportHint: "FOOTBALL",
        test: (m, o, sp) =>
          sp === "FOOTBALL" &&
          m.marketId === "18" &&
          m.specifier === `total=${ln}` &&
          (isOv ? /^over/i.test(o.desc) : /^under/i.test(o.desc)),
      });
    }
  }

  // Team totals (Home/Away O/U goals or points)
  if (/(?:home|away)\s*(?:team\s*)?(?:over|under|goals|points|total)/i.test(posText)) {
    const isHome = /home/i.test(posText);
    addMatcher({
      label: isHome ? "Home Team Over/Under" : "Away Team Over/Under",
      test: (m, o) =>
        (isHome
          ? ["19", "227", "900103"].includes(m.marketId)
          : ["20", "228", "900104"].includes(m.marketId)) && matchDir(o.desc),
    });
  }

  // Handicaps / Spreads
  if (!has1H && !has2H && !/quarter|1st game/i.test(posText) && /\bhandicaps?|\bspreads?|\bah\b/i.test(posText)) {
    const asianOnly = /asian|\bah\b/i.test(posText);
    addMatcher({
      label: asianOnly ? "Asian Handicap" : "Handicap / Spread",
      test: (m) =>
        asianOnly
          ? m.marketId === "16"
          : ["14", "16", "223", "237"].includes(m.marketId),
    });
  }

  // Double Chance & Draw No Bet
  if (!has1H && !has2H && !isCombo && /double\s*chance|\bdc\b|\b1x\b|\bx2\b|\b12\b/i.test(posText)) {
    const only1x = /\b1x\b/i.test(posText);
    const onlyX2 = /\bx2\b/i.test(posText);
    addMatcher({
      label: "Double Chance",
      sportHint: "FOOTBALL",
      test: (m, o) =>
        m.marketId === "10" &&
        (!only1x || /or draw$|^1x$/i.test(o.desc)) &&
        (!onlyX2 || /^draw or|^x2$/i.test(o.desc)),
    });
  }
  if (!has1H && !has2H && /draw\s*no\s*bet|\bdnb\b/i.test(posText)) {
    addMatcher({
      label: "Draw No Bet",
      sportHint: "FOOTBALL",
      test: (m) => m.marketId === "11",
    });
  }

  // Odd/Even (STRICT — never matches "5 odd" or "even slip"!)
  if (
    /\bodd\s*(?:\/|or)\s*even\b|\b(?:odd|even)\s*(?:goals?|points?|total)\b/i.test(
      posText,
    )
  ) {
    const onlyOdd = /\bodd\s*(?:goals?|points?)/i.test(posText);
    const onlyEven = /\beven\s*(?:goals?|points?)/i.test(posText);
    addMatcher({
      label: "Odd/Even",
      test: (m, o) =>
        ["26", "229", "900105"].includes(m.marketId) &&
        (!onlyOdd || /^odd$/i.test(o.desc)) &&
        (!onlyEven || /^even$/i.test(o.desc)),
    });
  }

  // Straight wins / Home wins / Away wins / Draws / 1X2 / Moneyline
  if (
    !isCombo &&
    !has1H &&
    !has2H &&
    /straight\s*wins?|wins?\s*only|money\s*line|\b1x2\b|home\s*wins?|away\s*wins?|\bdraws?\s*only|\bfull\s*time\s*draws?\b/i.test(
      posText,
    )
  ) {
    const onlyHome = /home\s*wins?/i.test(posText);
    const onlyAway = /away\s*wins?/i.test(posText);
    const onlyDraw = /draws?\s*only|full\s*time\s*draws?/i.test(posText);
    addMatcher({
      label: onlyDraw
        ? "Draw (1X2)"
        : onlyHome
          ? "Home Win"
          : onlyAway
            ? "Away Win"
            : "Match Winner / 1X2",
      test: (m, o, _sp, home, away) => {
        if (!["1", "219", "186"].includes(m.marketId)) return false;
        if (onlyDraw) return /^draw$/i.test(o.desc);
        if (onlyHome) return o.desc.startsWith(home) || /^home/i.test(o.desc);
        if (onlyAway) return o.desc.startsWith(away) || /^away/i.test(o.desc);
        return !/^draw$/i.test(o.desc);
      },
    });
  }

  // Generic "overs" / "unders" / "goals" / "total points" when no more specific O/U matcher fired
  if (
    matchers.length === 0 &&
    (dirOver || dirUnder || /\btotal\s*(?:goals?|points?)\b/i.test(posText))
  ) {
    const goalsOnly = /\bgoals?\b/i.test(posText) && !sports.has("BASKETBALL") && !sports.has("TABLE_TENNIS");
    addMatcher({
      label: dirUnder ? "Under Totals" : dirOver ? "Over Totals" : "Over/Under",
      sportHint: goalsOnly ? "FOOTBALL" : undefined,
      test: (m, o, sp) => {
        if (goalsOnly && sp !== "FOOTBALL") return false;
        return ["18", "225", "238"].includes(m.marketId) && matchDir(o.desc);
      },
    });
  }

  // Apply sportHint ONLY when user didn't explicitly name multiple sports
  if (sports.size === 0 && matchers.length > 0) {
    const hints = new Set(
      matchers.map((m) => m.sportHint).filter((x): x is SportKind => !!x),
    );
    if (hints.size > 0 && matchers.every((m) => !!m.sportHint)) {
      for (const h of hints) sports.add(h);
    }
  }

  if (sports.size > 0) {
    plan.sports = [...sports];
    if (sports.size > 1) plan.diversifySports = true;
    const lbls = [...sports].map((s) =>
      s === "TABLE_TENNIS"
        ? "Table Tennis"
        : s.charAt(0) + s.slice(1).toLowerCase(),
    );
    notes.push(`Sport: ${lbls.join(" + ")}`);
  }

  if (marketLabels.length > 0) {
    notes.push(`Markets: ${[...new Set(marketLabels)].join(" + ")}`);
  } else {
    notes.push("Markets: All SportyBet markets");
  }
  if (excludeLabels.length > 0) {
    notes.push(`Excluded: ${excludeLabels.join(", ")}`);
  }
  if (plan.leagueKeywords.length > 0) {
    notes.push(
      `Leagues: ${plan.leagueKeywords
        .map((k) => (k === "__top__" ? "Top leagues" : k))
        .join(", ")}`,
    );
  }

  // ── 9. Named teams & Match Research intent ──
  plan.matchedTeams = findMentionedMatches(prompt, board);
  if (plan.matchedTeams.length > 0) {
    notes.push(
      `Matches: ${plan.matchedTeams
        .slice(0, 3)
        .map((t) => t.label)
        .join(", ")}`,
    );
    // If user is asking about 1–2 specific matches without asking for a big multi-leg acca
    if (
      plan.matchedTeams.length <= 2 &&
      !plan.desiredLegs &&
      (!plan.targetOdds || plan.targetOdds <= 4)
    ) {
      plan.intent = "MATCH_RESEARCH";
      plan.desiredLegs = plan.matchedTeams.length;
      plan.maxLegs = plan.matchedTeams.length;
    }
  } else if (
    /^(?:research|analyse|analyze|predict|who\s+will\s+win|tell\s+me\s+about)\b/i.test(
      text,
    ) &&
    !plan.desiredLegs &&
    !plan.targetOdds
  ) {
    plan.intent = "MATCH_RESEARCH";
  }

  // ── 10. Kick-off window ──
  const nextH = /(?:next|within)\s*(\d{1,2})\s*(?:hours?|hrs?|h)\b/i.exec(text);
  if (nextH) {
    const h = Math.max(1, Math.min(48, parseInt(nextH[1], 10)));
    plan.kickoff = { minH: 0, maxH: h };
    notes.push(`Next ${h}h`);
  } else if (/\btonight|this evening\b/i.test(text)) {
    plan.kickoff = { minH: 0, maxH: 15 };
    notes.push("Tonight");
  } else if (/\btomorrow\b/i.test(text)) {
    plan.kickoff = { minH: 10, maxH: 44 };
    notes.push("Tomorrow");
  } else if (/\btoday\b/i.test(text)) {
    plan.kickoff = { minH: 0, maxH: 24 };
    notes.push("Today");
  }

  // ── 11. Value filter ──
  if (/\bvalue|mispriced|\bedge\b|\b\+ev\b|sharp\b/i.test(text)) {
    plan.valueOnly = true;
    notes.push("Positive value edges");
  }

  // ── 12. Region, Currency & Stake (STRICT — never confuses "for 5 odds" or "bet 3 games"!) ──
  for (const [re, reg] of REGION_WORDS) {
    if (re.test(text)) {
      plan.region = reg;
      plan.currency = SPORTY_REGIONS[reg].currency;
      notes.push(`Country: SportyBet ${SPORTY_REGIONS[reg].label}`);
      break;
    }
  }
  if (!plan.currency && /\beur\b|\beuros?\b|€/i.test(text)) {
    plan.currency = "EUR";
  }

  const stakeM =
    /\bstake\s*(?:of\s*)?([₦$€]?\s*\d[\d,.]*\s*[km]?)\b/i.exec(text) ||
    /(?:₦|gh₵|ksh|tsh|zk|fcfa|\$|€)\s*(\d[\d,.]*\s*[km]?)\b/i.exec(text) ||
    /\b(\d[\d,.]*\s*[km]?)\s*(?:naira|ngn|ghs|cedis?|kes|ksh|shillings?|tzs|zmw|zar|rands?|xaf|cfa|usd|dollars?|eur|euros?)\b/i.exec(
      text,
    );
  if (stakeM) {
    const v = parseAmount(stakeM[1]);
    if (Number.isFinite(v) && v >= 5 && v <= 10_000_000) {
      plan.stake = v;
      notes.push(`Stake: ${v.toLocaleString()}${plan.currency ? ` ${plan.currency}` : ""}`);
    }
  }

  notes.push(`Style: ${BUILDER_PROFILES[plan.profile].label}`);
  return plan;
}

function matchInScope(
  plan: PromptPlan,
  m: MatchDTO,
  ignoreTime = false,
): boolean {
  if (!isBookablePreMatch(m)) return false;
  if (plan.sports && !plan.sports.includes(m.sport as SportKind)) return false;
  if (plan.leagueKeywords.length > 0) {
    const hay = `${m.league} ${m.country}`.toLowerCase();
    const ok = plan.leagueKeywords.some((kw) =>
      kw === "__top__"
        ? leaguePriority(m.league, m.homeTeam, m.awayTeam) >= 72
        : kw === "internationals"
          ? /international|nations|world cup|friendl/i.test(hay)
          : hay.includes(kw),
    );
    if (!ok) return false;
  }
  if (!ignoreTime && plan.kickoff) {
    const h = (new Date(m.kickOff).getTime() - Date.now()) / 3_600_000;
    if (h < plan.kickoff.minH || h > plan.kickoff.maxH) return false;
  }
  return true;
}

const GIMMICK_MARKET_IDS = new Set([
  "450004", "450005", "450006", "810002", "800109",
  "60020", "60021", "60022", "60302", "60305", "60308",
  "1199", "1313", "1314", "820001", "820002",
]);

function serializePlan(plan: PromptPlan): SerializedPromptPlan {
  const { matchers, excluders, ...rest } = plan;
  void matchers;
  void excluders;
  return rest;
}

/**
 * Execute the interpreted plan across 100% of all deeply-researched
 * SportyBet markets on every eligible upcoming match.
 */
export async function selectLegsAsync(
  plan: PromptPlan,
  board: MatchDTO[],
): Promise<PromptResult> {
  const warnings: string[] = [];
  const cfg = BUILDER_PROFILES[plan.profile];
  const pinnedIds = new Set(plan.matchedTeams.map((t) => t.matchId));

  // 1. Identify eligible upcoming matches
  let scoped =
    pinnedIds.size > 0
      ? board.filter((m) => pinnedIds.has(m.id) && isBookablePreMatch(m, 2))
      : board.filter((m) => matchInScope(plan, m, false));

  if (scoped.length === 0 && plan.kickoff && pinnedIds.size === 0) {
    scoped = board.filter((m) => matchInScope(plan, m, true));
    if (scoped.length > 0) {
      warnings.push("Included upcoming matches slightly outside that time window");
    }
  }
  if (scoped.length === 0 && plan.leagueKeywords.length > 0 && pinnedIds.size === 0) {
    scoped = board.filter(
      (m) =>
        isBookablePreMatch(m) &&
        (!plan.sports || plan.sports.includes(m.sport as SportKind)),
    );
    if (scoped.length > 0) {
      warnings.push(
        `No open matches in ${plan.leagueKeywords.join(", ")} today — searched all open leagues instead`,
      );
    }
  }

  // Prefer live SportyBet fixtures so every code works natively on SportyBet
  const liveScoped = scoped.filter((m) => m.source === "SPORTYBET" && !!m.sourceId);
  if (liveScoped.length > 0) scoped = liveScoped;

  // 2. Load full researched SportyBet catalogs for ALL scoped matches from DB cache
  //    (and fetch on the fly for any uncached pinned/top matches up to 8!)
  const sids = scoped
    .map((m) => m.sourceId)
    .filter((x): x is string => !!x);
  const cachedRows =
    sids.length > 0
      ? await db
          .select()
          .from(eventMarketsCache)
          .where(inArray(eventMarketsCache.eventId, sids))
      : [];
  const catalogByEvent = new Map(cachedRows.map((c) => [c.eventId, c]));

  // Live-fetch any missing catalogs for pinned matches or up to 6 top matches
  const uncached = scoped
    .filter((m) => m.sourceId && !catalogByEvent.has(m.sourceId))
    .sort((a, b) => b.totalMarketSize - a.totalMarketSize)
    .slice(0, pinnedIds.size > 0 ? 6 : 6);

  if (uncached.length > 0) {
    const fetched = await Promise.all(
      uncached.map((m) =>
        getEventCatalog(m, { region: plan.region ?? undefined }).catch(() => null),
      ),
    );
    for (const cat of fetched) {
      if (cat && cat.eventId) {
        catalogByEvent.set(cat.eventId, {
          eventId: cat.eventId,
          sport: cat.sport,
          matchStatus: cat.matchStatus,
          totalMarkets: cat.totalMarkets,
          totalOutcomes: cat.totalOutcomes,
          groups: cat.groups,
          research: cat.research,
          markets: cat.markets,
          fetchedAt: new Date(cat.fetchedAt),
        });
      }
    }
  }

  // Build match research insight cards when user asked to research specific game(s)
  const matchInsights: MatchInsightDTO[] = [];
  if (plan.intent === "MATCH_RESEARCH") {
    const insightMatches =
      pinnedIds.size > 0 ? scoped.slice(0, 3) : scoped.slice(0, 2);
    for (const m of insightMatches) {
      const cat = m.sourceId ? catalogByEvent.get(m.sourceId) : undefined;
      const r = cat?.research;
      if (cat && r) {
        const alts: MatchInsightDTO["alternatives"] = [];
        if (r.premonition) {
          alts.push({
            label: "Safest (Premonition)",
            marketLabel: r.premonition.marketLabel,
            selection: r.premonition.selection,
            odds: r.premonition.odds,
            chancePct: Math.round(r.premonition.probability * 100),
          });
        }
        if (r.bestBalanced) {
          alts.push({
            label: "Best Balanced",
            marketLabel: r.bestBalanced.marketLabel,
            selection: r.bestBalanced.selection,
            odds: r.bestBalanced.odds,
            chancePct: Math.round(r.bestBalanced.probability * 100),
          });
        }
        if (r.bestValue) {
          alts.push({
            label: "Best Value Edge",
            marketLabel: r.bestValue.marketLabel,
            selection: r.bestValue.selection,
            odds: r.bestValue.odds,
            chancePct: Math.round(r.bestValue.probability * 100),
          });
        }
        matchInsights.push({
          matchId: m.id,
          fixture: `${m.homeTeam} vs ${m.awayTeam}`,
          league: m.league,
          sport: m.sport,
          totalMarkets: cat.totalMarkets,
          totalOutcomes: cat.totalOutcomes,
          metrics: r.metrics,
          summary: r.premonition
            ? `Researched all ${cat.totalMarkets} markets (${cat.totalOutcomes.toLocaleString()} options). Strongest outcome is ${r.premonition.selection} in ${r.premonition.marketLabel} at ${r.premonition.odds.toFixed(2)} (${Math.round(r.premonition.probability * 100)}% chance).`
            : `Researched all ${cat.totalMarkets} markets on this match.`,
          alternatives: alts,
        });
      }
    }
  }

  // 3. Determine sensible per-leg odds bounds from user prompt + target + leg count
  const hasMatchers = plan.matchers.length > 0;
  const desiredK = plan.desiredLegs;
  const effectiveTarget =
    plan.targetOdds ??
    (desiredK
      ? Math.round(
          Math.pow(
            plan.profile === "SAFE"
              ? 1.35
              : plan.profile === "BALANCED"
                ? 1.65
                : 2.15,
            desiredK,
          ) * 100,
        ) / 100
      : cfg.target);

  const maxLegs =
    desiredK ??
    Math.max(
      1,
      Math.min(
        18,
        plan.targetOdds
          ? Math.max(
              cfg.maxLegs,
              Math.ceil(Math.log(effectiveTarget) / Math.log(1.26)) + 1,
            )
          : cfg.maxLegs,
      ),
    );

  // If user asked e.g. "5 games for 3 odds", ideal leg is 3^(1/5)=1.25; allow [1.10..1.70]
  const idealLeg = desiredK
    ? Math.pow(Math.max(1.15, effectiveTarget), 1 / desiredK)
    : null;

  const autoMinOdds =
    plan.minLegOdds ??
    (idealLeg
      ? Math.max(1.08, idealLeg * 0.72)
      : plan.profile === "SAFE"
        ? 1.12
        : plan.profile === "BALANCED"
          ? 1.18
          : 1.45);
  const autoMaxOdds =
    plan.maxLegOdds ??
    (hasMatchers && /correct score|goalscorer|ht\/ft/i.test(plan.marketLabels.join(" "))
      ? 25
      : idealLeg
        ? Math.max(2.1, idealLeg * 1.65)
        : plan.profile === "SAFE"
          ? 1.85
          : plan.profile === "BALANCED"
            ? 2.65
            : 5.5);
  const minProb =
    hasMatchers && /correct score|goalscorer|ht\/ft/i.test(plan.marketLabels.join(" "))
      ? 0.05
      : plan.profile === "SAFE"
        ? Math.min(0.52, 0.9 / Math.max(1.15, autoMaxOdds))
        : plan.profile === "BALANCED"
          ? 0.35
          : 0.18;

  // 4. Scan EVERY market & outcome across every scoped match!
  let researchedMarkets = 0;
  let researchedOutcomes = 0;

  const gatherCandidates = (strictValue: boolean, wideOdds: boolean) => {
    const lo = wideOdds ? 1.06 : autoMinOdds;
    const hi = wideOdds ? 15 : autoMaxOdds;
    const pFloor = wideOdds ? 0.08 : minProb;
    const list: {
      leg: LegDTO;
      probability: number;
      ev: number;
      sport: string;
    }[] = [];

    for (const m of scoped) {
      const cat = m.sourceId ? catalogByEvent.get(m.sourceId) : undefined;
      const sportId =
        SPORT_ID_MAP[(m.sport as SportKind) ?? "FOOTBALL"] ?? "sr:sport:1";
      const matchPicks: {
        leg: LegDTO;
        probability: number;
        ev: number;
        rank: number;
        sport: string;
      }[] = [];

      if (cat && cat.markets.length > 0 && m.sourceId) {
        if (!wideOdds && strictValue === plan.valueOnly) {
          researchedMarkets += cat.totalMarkets;
          researchedOutcomes += cat.totalOutcomes;
        }
        for (const mkt of cat.markets) {
          if (!hasMatchers && GIMMICK_MARKET_IDS.has(mkt.marketId)) continue;
          if (mkt.marketId === "820001" || mkt.marketId === "820002") continue;
          const overround = mkt.overround ?? 0.06;
          if (!hasMatchers && overround > 0.12) continue;

          for (const o of mkt.outcomes) {
            if (o.odds < lo || o.odds > hi) continue;
            if (o.probability < pFloor) continue;
            if (strictValue && !o.isValue) continue;
            if (plan.excluders.some((ex) => ex(mkt, o))) continue;
            if (
              hasMatchers &&
              !plan.matchers.some((mt) =>
                mt.test(mkt, o, m.sport, m.homeTeam, m.awayTeam),
              )
            ) {
              continue;
            }

            const ev =
              o.ev ?? Math.round((o.probability * o.odds - 1) * 1000) / 1000;
            const label =
              mkt.lineLabel && !mkt.name.includes(mkt.lineLabel)
                ? `${mkt.familyName} (${mkt.lineLabel})`
                : mkt.name;
            const rank = o.researchScore ?? o.probability * 65 + ev * 80;
            matchPicks.push({
              probability: o.probability,
              ev,
              rank,
              sport: m.sport,
              leg: {
                matchId: m.id,
                fixture: `${m.homeTeam} vs ${m.awayTeam}`,
                league: m.league,
                kickOff: m.kickOff,
                market: `SB_${mkt.marketId}`,
                marketLabel: label,
                selection: o.desc,
                code: `${mkt.marketId}:${mkt.specifier}:${o.id}`,
                odds: o.odds,
                probability: o.probability,
                confidence: o.confidence,
                reason: o.reason,
                sourceMeta: {
                  eventId: m.sourceId,
                  marketId: mkt.marketId,
                  specifier: mkt.specifier,
                  outcomeId: o.id,
                  sportId,
                  startTime: new Date(m.kickOff).getTime(),
                },
              },
            });
          }
        }
      } else {
        // Fallback to match.predictions if full catalog wasn't cached yet
        if (!wideOdds && strictValue === plan.valueOnly) {
          researchedMarkets += new Set(m.predictions.map((x) => x.market)).size;
          researchedOutcomes += m.predictions.length;
        }
        for (const p of m.predictions) {
          if (m.source === "SPORTYBET" && !p.sourceMeta?.eventId) continue;
          if (p.odds < lo || p.odds > hi || p.probability < pFloor) continue;
          if (strictValue && !p.isValue) continue;
          const synthMkt: CachedCatalogMarket = {
            key: `${p.sourceMeta?.marketId ?? p.market}::${p.sourceMeta?.specifier ?? ""}`,
            marketId: p.sourceMeta?.marketId ?? p.market,
            specifier: p.sourceMeta?.specifier ?? "",
            name: p.marketLabel,
            familyKey: p.sourceMeta?.marketId ?? p.market,
            familyName: p.marketLabel,
            lineLabel: "",
            group: "Main",
            guide: "",
            isPopular: true,
            outcomes: [],
          };
          const synthOut: CachedCatalogOutcome = {
            id: p.sourceMeta?.outcomeId ?? p.code,
            desc: p.selection,
            odds: p.odds,
            probability: p.probability,
            impliedProb: p.impliedProb,
            edge: p.edge,
            confidence: p.confidence,
            isValue: p.isValue,
          };
          if (plan.excluders.some((ex) => ex(synthMkt, synthOut))) continue;
          if (
            hasMatchers &&
            !plan.matchers.some((mt) =>
              mt.test(synthMkt, synthOut, m.sport, m.homeTeam, m.awayTeam),
            )
          ) {
            continue;
          }
          const ev = Math.round((p.probability * p.odds - 1) * 1000) / 1000;
          matchPicks.push({
            probability: p.probability,
            ev,
            rank: p.probability * 65 + ev * 80,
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

      // Keep top 12 diverse-odds researched options per match so the combinatorial
      // solver can hit ANY target odds cleanly while always picking top-ranked markets!
      matchPicks.sort((a, b) => b.rank - a.rank);
      for (const mp of matchPicks.slice(0, 12)) {
        list.push({
          leg: mp.leg,
          probability: mp.probability,
          ev: mp.ev,
          sport: mp.sport,
        });
      }
    }
    return list;
  };

  let candidates = gatherCandidates(plan.valueOnly, false);
  if (candidates.length === 0 && plan.valueOnly) {
    candidates = gatherCandidates(false, false);
    if (candidates.length > 0) {
      warnings.push("Expanded from strict value edges to highest-probability picks");
    }
  }
  if (candidates.length === 0 && !plan.minLegOdds && !plan.maxLegOdds) {
    candidates = gatherCandidates(false, true);
  }

  // 5. Solve for the mathematically best combination!
  // For a single pick with no explicit odds target, directly crown the highest-probability/EV outcome!
  const topSingle =
    desiredK === 1 && !plan.targetOdds && candidates.length > 0
      ? candidates
          .filter((c) => c.leg.odds >= (plan.minLegOdds ?? 1.15))
          .sort(
            (a, b) =>
              b.probability + b.ev * 0.35 - (a.probability + a.ev * 0.35),
          )[0] ?? candidates[0]
      : null;

  const solved = topSingle
    ? {
        legs: [topSingle.leg],
        combinedOdds: topSingle.leg.odds,
        jointProbability: topSingle.probability,
      }
    : solveOptimalAccumulator({
        candidates,
        targetOdds: effectiveTarget,
        desiredLegs: desiredK,
        maxLegs,
        minLegs: desiredK === 1 || effectiveTarget <= 1.85 ? 1 : 2,
        profile: plan.profile,
        diversifySports: plan.diversifySports ? plan.sports : null,
      });

  const winChancePct = solved.legs.length
    ? Math.max(1, Math.round(solved.jointProbability * 100))
    : 0;

  if (solved.legs.length === 0) {
    warnings.push(
      "No open pre-match markets satisfied every rule — try loosening the odds or market filter.",
    );
  } else if (
    plan.targetOdds &&
    (solved.combinedOdds < plan.targetOdds * 0.78 ||
      solved.combinedOdds > plan.targetOdds * 1.45)
  ) {
    warnings.push(
      `Closest safe fit within your rules is ${solved.combinedOdds.toFixed(2)} odds (you asked for ${plan.targetOdds})`,
    );
  }

  // 6. Compose clear, plain-English analyst answer
  let answer: string;
  if (solved.legs.length === 0) {
    answer = `Checked ${researchedMarkets.toLocaleString()} live SportyBet markets across ${scoped.length} upcoming matches, but none matched every single rule in your request.`;
  } else if (plan.intent === "MATCH_RESEARCH" && matchInsights.length === 1) {
    answer = matchInsights[0].summary;
  } else if (solved.legs.length === 1) {
    const l = solved.legs[0];
    answer = `Researched ${researchedMarkets.toLocaleString()} markets (${researchedOutcomes.toLocaleString()} options) across ${scoped.length} matches. Top single pick: ${l.fixture} — ${l.selection} (${l.marketLabel}) at ${l.odds.toFixed(2)} with a ${Math.round((l.probability ?? 0.65) * 100)}% chance to win.`;
  } else {
    answer = `Researched ${researchedMarkets.toLocaleString()} SportyBet markets (${researchedOutcomes.toLocaleString()} options) across ${scoped.length} upcoming matches. Picked the strongest ${solved.legs.length}-game combination at ${solved.combinedOdds.toFixed(2)} total odds (~${winChancePct}% chance every pick lands).`;
  }

  return {
    plan: serializePlan(plan),
    answer,
    legs: solved.legs,
    combinedOdds: solved.combinedOdds,
    winChancePct,
    researchedMatches: scoped.length,
    researchedMarkets,
    researchedOutcomes,
    matchInsights,
    warnings,
  };
}
