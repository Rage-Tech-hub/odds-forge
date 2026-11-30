import type {
  CachedCatalogGroup,
  CachedCatalogMarket,
  CachedCatalogOutcome,
  CachedResearchSummary,
  H2HEntry,
  MatchStats,
  ResearchedPick,
  SourceMeta,
} from "@/db/schema";
import type { MarketCode, BuilderProfile } from "./engine";

export type {
  MarketCode,
  BuilderProfile,
  SourceMeta,
  CachedCatalogGroup,
  CachedCatalogMarket,
  CachedCatalogOutcome,
  CachedResearchSummary,
  ResearchedPick,
};

export type EventCatalogDTO = {
  matchId: string;
  eventId: string | null;
  sport: string;
  source: "SPORTYBET_LIVE" | "MODEL_FALLBACK";
  matchStatus: string;
  totalMarkets: number;
  totalOutcomes: number;
  fetchedAt: string;
  groups: CachedCatalogGroup[];
  research: CachedResearchSummary | null;
  markets: CachedCatalogMarket[];
};

export type PredictionDTO = {
  id: string;
  matchId: string;
  market: MarketCode;
  marketLabel: string;
  selection: string;
  code: string;
  odds: number;
  oddsSource: "SPORTYBET" | "MODEL";
  sourceMeta: SourceMeta | null;
  probability: number;
  impliedProb: number;
  edge: number;
  confidence: number;
  isValue: boolean;
  settled: boolean;
  hit: boolean | null;
};

export type MatchDTO = {
  id: string;
  source: "SPORTYBET" | "CURATED" | string;
  sourceId: string | null;
  enriched: boolean;
  homeScore: number | null;
  awayScore: number | null;
  matchState: string | null;
  settled: boolean;
  steam: number | null;
  league: string;
  leagueCode: string;
  country: string;
  round: string;
  venue: string;
  referee: string;
  kickOff: string; // ISO

  homeTeam: string;
  awayTeam: string;
  homeShort: string;
  awayShort: string;
  homeColor: string;
  awayColor: string;

  sport: string; // FOOTBALL | BASKETBALL | TABLE_TENNIS
  totalMarketSize: number;
  researchedMarkets: number;
  homeForm: string;
  awayForm: string;
  homePos: number;
  awayPos: number;
  homePoints: number;
  awayPoints: number;

  homeAttack: number;
  awayAttack: number;
  homeDefense: number;
  awayDefense: number;
  homeXg: number;
  awayXg: number;
  homeCleanSheets: number;
  awayCleanSheets: number;

  homeStats: MatchStats;
  awayStats: MatchStats;
  h2h: H2HEntry[];
  homeInjuries: string[];
  awayInjuries: string[];
  keyFactors: string[];
  analysis: string;

  modelHomeGoals: number;
  modelAwayGoals: number;
  predictedScore: string;

  predictions: PredictionDTO[];
};

export type LegDTO = {
  matchId: string;
  fixture: string;
  league: string;
  kickOff: string;
  market: MarketCode;
  marketLabel: string;
  selection: string;
  code: string;
  odds: number;
  probability?: number;
  confidence: number;
  reason?: string;
  sourceMeta?: SourceMeta | null;
  settled?: boolean;
  hit?: boolean | null;
  finalScore?: string | null;
  liveStatus?: "OPEN" | "STARTED" | "SUSPENDED" | "UNAVAILABLE";
};

export type DailySpecialDTO = {
  kind: string;
  label: string;
  blurb: string;
  combinedOdds: number;
  winChancePct: number;
  legsCount: number;
  headlineCode: string;
  internalCode: string;
  sportyRegion: string;
  sportyUrl: string | null;
  earliestKickOff: string | null;
  legs: LegDTO[];
};

export type SlipDTO = {
  id: string;
  code: string;
  stake: number;
  currency: string;
  combinedOdds: number;
  potentialPayout: number;
  legsCount: number;
  riskLabel: string;
  builderProfile: string | null;
  sportyCode: string | null;
  sportyRegion: string;
  sportyUrl: string | null;
  sportyDeadline: string | null;
  verifiedCount?: number;
  status: string;
  createdAt: string;
  legs: LegDTO[];
};
