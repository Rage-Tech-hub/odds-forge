// ─────────────────────────────────────────────────────────────
// Track-record analytics over the immutable results archive.
// ─────────────────────────────────────────────────────────────

import { desc } from "drizzle-orm";
import { db } from "@/db";
import { resultsArchive, slipResults } from "@/db/schema";
import type { resultsArchive as ResultsTable } from "@/db/schema";

type Row = typeof ResultsTable.$inferSelect;

export type PerformanceStats = {
  settledMatches: number;
  settledPredictions: number;
  hits: number;
  winRate: number;
  roi: number; // flat 1-unit staking ROI %
  valueWinRate: number | null;
  valueRoi: number | null;
  enrichedWinRate: number | null;
  slipsTotal: number;
  slipsWon: number;
  slipsLost: number;
  slipWinRate: number | null;
  byMarket: { label: string; n: number; winRate: number; roi: number }[];
  calibration: { bucket: string; predicted: number; actual: number; n: number }[];
  byLeague: { league: string; n: number; winRate: number }[];
  recent: {
    fixture: string;
    league: string;
    score: string;
    settledAt: string;
    hits: number;
    total: number;
  }[];
};

const rate = (hits: number, n: number) => (n ? Math.round((hits / n) * 1000) / 10 : 0);
const roiCalc = (rows: Row[]) => {
  if (!rows.length) return 0;
  const pnl = rows.reduce((acc, r) => acc + (r.hit ? r.odds - 1 : -1), 0);
  return Math.round((pnl / rows.length) * 1000) / 10;
};

export async function getPerformanceStats(): Promise<PerformanceStats | null> {
  const rows = await db
    .select()
    .from(resultsArchive)
    .orderBy(desc(resultsArchive.settledAt));

  const slipsDone = await db.select().from(slipResults);

  if (rows.length === 0 && slipsDone.length === 0) return null;

  const hits = rows.filter((r) => r.hit).length;
  const valueRows = rows.filter((r) => r.isValue);
  const enrichedRows = rows.filter((r) => r.enriched);
  const settledFixtures = new Set(rows.map((r) => r.sourceId)).size;

  // by market
  const marketLabels = new Map<string, string>();
  const marketGroups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!marketGroups.has(r.market)) marketGroups.set(r.market, []);
    marketGroups.get(r.market)!.push(r);
    marketLabels.set(r.market, r.marketLabel);
  }
  const byMarket = [...marketGroups.entries()].map(([code, g]) => ({
    label: marketLabels.get(code) ?? code,
    n: g.length,
    winRate: rate(g.filter((x) => x.hit).length, g.length),
    roi: roiCalc(g),
  }));

  // calibration buckets
  const buckets: [
    string,
    (p: number) => boolean,
    number,
  ][] = [
    ["Under 40%", (p) => p < 0.4, 0.3],
    ["40–55%", (p) => p >= 0.4 && p < 0.55, 0.475],
    ["55–70%", (p) => p >= 0.55 && p < 0.7, 0.625],
    ["70%+", (p) => p >= 0.7, 0.8],
  ];
  const calibration = buckets.map(([label, test, mid]) => {
    const g = rows.filter((r) => test(r.probability));
    return {
      bucket: label,
      predicted: Math.round(mid * 1000) / 10,
      actual: rate(g.filter((x) => x.hit).length, g.length),
      n: g.length,
    };
  });

  // by league (top 6 by volume)
  const leagueGroups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!leagueGroups.has(r.league)) leagueGroups.set(r.league, []);
    leagueGroups.get(r.league)!.push(r);
  }
  const byLeague = [...leagueGroups.entries()]
    .map(([league, g]) => ({
      league,
      n: g.length,
      winRate: rate(g.filter((x) => x.hit).length, g.length),
    }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);

  // recent fixtures roll-up
  const fixtureMap = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.sourceId}`;
    if (!fixtureMap.has(key)) fixtureMap.set(key, []);
    fixtureMap.get(key)!.push(r);
  }
  const recent = [...fixtureMap.values()]
    .map((g) => ({
      fixture: g[0].fixture,
      league: g[0].league,
      score: `${g[0].homeScore}–${g[0].awayScore}`,
      settledAt: g[0].settledAt.toISOString(),
      hits: g.filter((x) => x.hit).length,
      total: g.length,
    }))
    .sort(
      (a, b) =>
        new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime(),
    )
    .slice(0, 12);

  const slipsWon = slipsDone.filter((s) => s.won).length;
  const slipsLost = slipsDone.length - slipsWon;

  return {
    settledMatches: settledFixtures,
    settledPredictions: rows.length,
    hits,
    winRate: rate(hits, rows.length),
    roi: roiCalc(rows),
    valueWinRate: valueRows.length
      ? rate(valueRows.filter((x) => x.hit).length, valueRows.length)
      : null,
    valueRoi: valueRows.length ? roiCalc(valueRows) : null,
    enrichedWinRate: enrichedRows.length
      ? rate(enrichedRows.filter((x) => x.hit).length, enrichedRows.length)
      : null,
    slipsTotal: slipsDone.length,
    slipsWon,
    slipsLost,
    slipWinRate: slipsDone.length
      ? rate(slipsWon, slipsDone.length)
      : null,
    byMarket,
    calibration,
    byLeague,
    recent,
  };
}
