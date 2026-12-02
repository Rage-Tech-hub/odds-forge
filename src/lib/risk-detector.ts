// src/lib/risk-detector.ts
// Pure rules. No database or network calls.

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export type RiskFlag = { code: string; points: number; message: string };

export type RiskLegInput = {
  fixture: string;
  selection: string;
  marketDesc: string;
  odds: number;
  liveStatus?: string;
};

export type LegRisk = {
  fixture: string;
  selection: string;
  marketDesc: string;
  odds: number;
  flags: RiskFlag[];
  notice: string | null;
};

export type SlipRisk = {
  score: number;
  level: RiskLevel;
  headline: string;
  slipFlags: RiskFlag[];
  legs: LegRisk[];
  combinedOdds: number;
};

const HIGH_ODDS = 3;
const MAX_SAFE_LEGS = 6;
const LONG_SHOT_ODDS = 20;
const THIN_MARKET = /half|quarter|\bHT\b|\bQ[1-4]\b/i;

export function analyzeSlip(
  legs: RiskLegInput[],
  bookedOdds?: number,
): SlipRisk {
  const combinedOdds =
    bookedOdds ?? legs.reduce((acc, l) => acc * l.odds, 1);

  // Count picks per match to spot picks that can fail together
  const perFixture = new Map<string, number>();
  for (const l of legs) {
    perFixture.set(l.fixture, (perFixture.get(l.fixture) ?? 0) + 1);
  }

  const legReports: LegRisk[] = legs.map((l) => {
    const flags: RiskFlag[] = [];

    if (l.odds > HIGH_ODDS) {
      flags.push({
        code: "HIGH_ODDS",
        points: 12,
        message: `Odds ${l.odds.toFixed(2)} are above ${HIGH_ODDS.toFixed(2)}, so this pick is less likely to land.`,
      });
    }

    if (THIN_MARKET.test(l.marketDesc)) {
      flags.push({
        code: "THIN_MARKET",
        points: 8,
        message:
          "Half and quarter markets have less data behind them, so the result is harder to predict.",
      });
    }

    if ((perFixture.get(l.fixture) ?? 0) > 1) {
      flags.push({
        code: "SAME_MATCH",
        points: 8,
        message:
          "Another pick on this slip is from the same match, so both can fail together.",
      });
    }

    const notice =
      l.liveStatus === "STARTED"
        ? "This match has started, so the pick can't be changed."
        : l.liveStatus === "SUSPENDED"
          ? "This market is closed on SportyBet."
          : null;

    return {
      fixture: l.fixture,
      selection: l.selection,
      marketDesc: l.marketDesc,
      odds: l.odds,
      flags,
      notice,
    };
  });

  const slipFlags: RiskFlag[] = [];

  if (legs.length > MAX_SAFE_LEGS) {
    slipFlags.push({
      code: "MANY_LEGS",
      points: 10,
      message: `${legs.length} picks. Each extra pick compounds the risk. Slips of ${MAX_SAFE_LEGS} or fewer are easier to win.`,
    });
  }

  if (combinedOdds > LONG_SHOT_ODDS) {
    slipFlags.push({
      code: "LONG_SHOT",
      points: 12,
      message: `Combined odds of ${combinedOdds.toFixed(2)} make this a long-shot slip.`,
    });
  }

  const total = [
    ...legReports.flatMap((r) => r.flags),
    ...slipFlags,
  ].reduce((sum, f) => sum + f.points, 0);

  const score = Math.min(100, total);
  const level: RiskLevel = score < 35 ? "LOW" : score < 65 ? "MEDIUM" : "HIGH";

  const headline =
    level === "LOW"
      ? "Few risk flags on this slip. That still isn't a guarantee."
      : level === "MEDIUM"
        ? "Some picks carry extra risk. Review the flagged picks before you book."
        : "Several picks are high risk. Consider removing or replacing the flagged ones.";

  return {
    score,
    level,
    headline,
    slipFlags,
    legs: legReports,
    combinedOdds,
  };
}