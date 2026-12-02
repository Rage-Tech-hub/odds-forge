import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export type H2HEntry = {
  date: string;
  fixture: string;
  score: string;
  competition: string;
};

export type MatchStats = {
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  bttsRate: number; // 0-100 percentage of matches with both teams scoring
  over25Rate: number; // 0-100
  cornersFor: number;
  cardsPerGame: number;
};

export const matches = pgTable("matches", {
  id: uuid("id").defaultRandom().primaryKey(),
  source: text("source").notNull().default("CURATED"), // CURATED | SPORTYBET
  sourceId: text("source_id"), // sportybet eventId e.g. sr:match:123
  sport: text("sport").notNull().default("FOOTBALL"), // FOOTBALL | BASKETBALL | TABLE_TENNIS
  totalMarketSize: integer("total_market_size").notNull().default(0),
  researchedMarkets: integer("researched_markets").notNull().default(0),
  enriched: boolean("enriched").notNull().default(false),
  homeScore: integer("home_score"),
  awayScore: integer("away_score"),
  matchState: text("match_state"), // raw "Not start" | "H1" | "HT" | "H2" | "Ended"
  settled: boolean("settled").notNull().default(false),
  steam: real("steam"), // fair-prob drift of home win vs previous sync (%)
  league: text("league").notNull(),
  leagueCode: text("league_code").notNull(),
  country: text("country").notNull(),
  round: text("round").notNull(),
  venue: text("venue").notNull(),
  referee: text("referee").notNull(),
  kickOff: timestamp("kick_off", { withTimezone: true }).notNull(),

  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  homeShort: text("home_short").notNull(),
  awayShort: text("away_short").notNull(),
  homeColor: text("home_color").notNull(),
  awayColor: text("away_color").notNull(),

  homeForm: text("home_form").notNull(), // e.g. "WWDLD"
  awayForm: text("away_form").notNull(),
  homePos: integer("home_pos").notNull(),
  awayPos: integer("away_pos").notNull(),
  homePoints: integer("home_points").notNull(),
  awayPoints: integer("away_points").notNull(),

  homeAttack: real("home_attack").notNull(), // goals scored per game
  awayAttack: real("away_attack").notNull(),
  homeDefense: real("home_defense").notNull(), // goals conceded per game
  awayDefense: real("away_defense").notNull(),
  homeXg: real("home_xg").notNull(),
  awayXg: real("away_xg").notNull(),
  homeCleanSheets: integer("home_clean_sheets").notNull(),
  awayCleanSheets: integer("away_clean_sheets").notNull(),

  homeStats: jsonb("home_stats").$type<MatchStats>().notNull(),
  awayStats: jsonb("away_stats").$type<MatchStats>().notNull(),
  h2h: jsonb("h2h").$type<H2HEntry[]>().notNull(),
  homeInjuries: jsonb("home_injuries").$type<string[]>().notNull(),
  awayInjuries: jsonb("away_injuries").$type<string[]>().notNull(),
  keyFactors: jsonb("key_factors").$type<string[]>().notNull(),
  analysis: text("analysis").notNull(),

  modelHomeGoals: real("model_home_goals").notNull(),
  modelAwayGoals: real("model_away_goals").notNull(),
  predictedScore: text("predicted_score").notNull(),

  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type SourceMeta = {
  eventId: string;
  marketId: string;
  specifier: string;
  outcomeId: string;
  sportId?: string;
  startTime?: number;
};

export const predictions = pgTable("predictions", {
  id: uuid("id").defaultRandom().primaryKey(),
  matchId: uuid("match_id")
    .references(() => matches.id, { onDelete: "cascade" })
    .notNull(),
  market: text("market").notNull(), // "1X2" | "DOUBLE_CHANCE" | "OU25" | "BTTS"
  marketLabel: text("market_label").notNull(),
  selection: text("selection").notNull(), // "Home Win", "Over 2.5 Goals"...
  code: text("code").notNull(), // "1", "X", "2", "1X", "O2.5", "GG"...
  odds: real("odds").notNull(),
  oddsSource: text("odds_source").notNull().default("MODEL"), // SPORTYBET | MODEL
  sourceMeta: jsonb("source_meta").$type<SourceMeta>(),
  probability: real("probability").notNull(), // model probability 0-1
  impliedProb: real("implied_prob").notNull(),
  edge: real("edge").notNull(), // probability - impliedProb
  confidence: integer("confidence").notNull(), // 0-100
  isValue: boolean("is_value").notNull(),
  settled: boolean("settled").notNull().default(false),
  hit: boolean("hit"),
});

export const slips = pgTable("slips", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  stake: real("stake").notNull(),
  currency: text("currency").notNull(),
  combinedOdds: real("combined_odds").notNull(),
  potentialPayout: real("potential_payout").notNull(),
  legsCount: integer("legs_count").notNull(),
  riskLabel: text("risk_label").notNull(),
  builderProfile: text("builder_profile"),
  sportyCode: text("sporty_code"),
  sportyRegion: text("sporty_region").notNull().default("ng"),
  sportyUrl: text("sporty_url"),
  sportyDeadline: timestamp("sporty_deadline", { withTimezone: true }),
  status: text("status").notNull().default("OPEN"), // OPEN | WON | LOST
  settledAt: timestamp("settled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const slipLegs = pgTable("slip_legs", {
  id: uuid("id").defaultRandom().primaryKey(),
  slipId: uuid("slip_id")
    .references(() => slips.id, { onDelete: "cascade" })
    .notNull(),
  matchId: uuid("match_id").references(() => matches.id, {
    onDelete: "set null",
  }),
  fixture: text("fixture").notNull(),
  league: text("league").notNull(),
  kickOff: timestamp("kick_off", { withTimezone: true }).notNull(),
  market: text("market").notNull(),
  marketLabel: text("market_label").notNull(),
  selection: text("selection").notNull(),
  code: text("code").notNull(),
  odds: real("odds").notNull(),
  confidence: integer("confidence").notNull(),
  position: integer("position").notNull(),
  sourceMeta: jsonb("source_meta").$type<SourceMeta>(),
  settled: boolean("settled").notNull().default(false),
  hit: boolean("hit"),
  finalScore: text("final_score"),
});

export const dailySpecials = pgTable("daily_specials", {
  id: uuid("id").defaultRandom().primaryKey(),
  dateKey: text("date_key").notNull(), // UTC yyyy-mm-dd
  region: text("region").notNull().default("ng"),
  kind: text("kind").notNull(), // SAFE | BALANCED | ACCA
  slipId: uuid("slip_id")
    .references(() => slips.id, { onDelete: "cascade" })
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Immutable grading archive — written once per settled prediction,
 * survives feed resyncs so the track record can never be wiped.
 */
export const resultsArchive = pgTable("results_archive", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceId: text("source_id").notNull(), // eventId
  fixture: text("fixture").notNull(),
  league: text("league").notNull(),
  kickOff: timestamp("kick_off", { withTimezone: true }).notNull(),
  homeScore: integer("home_score").notNull(),
  awayScore: integer("away_score").notNull(),
  market: text("market").notNull(),
  marketLabel: text("market_label").notNull(),
  selection: text("selection").notNull(),
  code: text("code").notNull(),
  odds: real("odds").notNull(),
  probability: real("probability").notNull(),
  confidence: integer("confidence").notNull(),
  isValue: boolean("is_value").notNull(),
  hit: boolean("hit").notNull(),
  enriched: boolean("enriched").notNull(),
  settledAt: timestamp("settled_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const slipResults = pgTable("slip_results", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  sportyCode: text("sporty_code"),
  combinedOdds: real("combined_odds").notNull(),
  legsCount: integer("legs_count").notNull(),
  riskLabel: text("risk_label").notNull(),
  won: boolean("won").notNull(),
  settledAt: timestamp("settled_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type CachedCatalogOutcome = {
  id: string;
  desc: string;
  odds: number;
  probability: number;
  fairProb?: number;
  modelProb?: number | null;
  impliedProb: number;
  edge: number;
  ev?: number;
  confidence: number;
  researchScore?: number;
  researchSource?: "MODEL" | "FAIR_LINE";
  isValue: boolean;
  reason?: string;
};

export type CachedCatalogMarket = {
  key: string; // `${marketId}::${specifier}`
  marketId: string;
  specifier: string;
  name: string;
  familyKey: string;
  familyName: string;
  lineLabel: string;
  group: string;
  guide: string;
  overround?: number;
  hasPushRisk?: boolean;
  isPopular: boolean;
  outcomes: CachedCatalogOutcome[];
};

export type CachedCatalogGroup = {
  name: string;
  marketCount: number;
  familyCount: number;
  outcomeCount?: number;
};

export type ResearchedPick = {
  group: string;
  marketId: string;
  specifier: string;
  marketLabel: string;
  outcomeId: string;
  selection: string;
  odds: number;
  probability: number;
  fairProb: number;
  modelProb: number | null;
  edge: number;
  ev: number;
  overround: number;
  confidence: number;
  researchScore: number;
  researchSource: "MODEL" | "FAIR_LINE";
  isValue: boolean;
  reason: string;
};

export type CachedResearchSummary = {
  researchedMarkets: number;
  researchedOutcomes: number;
  modelPricedOutcomes: number;
  valueOutcomes: number;
  avgMarginPct: number;
  metrics: { label: string; value: string }[];
  premonition: ResearchedPick | null;
  bestBalanced: ResearchedPick | null;
  bestValue: ResearchedPick | null;
  categoryWinners: ResearchedPick[];
};

export const eventMarketsCache = pgTable("event_markets_cache", {
  eventId: text("event_id").primaryKey(),
  sport: text("sport").notNull(),
  matchStatus: text("match_status").notNull().default(""),
  totalMarkets: integer("total_markets").notNull().default(0),
  totalOutcomes: integer("total_outcomes").notNull().default(0),
  groups: jsonb("groups").$type<CachedCatalogGroup[]>().notNull(),
  research: jsonb("research").$type<CachedResearchSummary>(),
  markets: jsonb("markets").$type<CachedCatalogMarket[]>().notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const syncLog = pgTable("sync_log", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  status: text("status").notNull(), // OK | ERROR
  count: integer("count").notNull().default(0),
  message: text("message").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
export * from "./auth-schema";
export * from "./billing-schema";