// ─────────────────────────────────────────────────────────────
// Market-inversion model: reverse-engineer goal expectancies
// (λh, λa) from the book's 1X2 (and Over 2.5) prices by fitting
// a Poisson scoreline matrix to de-vigorished probabilities.
// ─────────────────────────────────────────────────────────────

const MAX_GOALS = 9;

const fact = (n: number): number => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const pois = (l: number, k: number) => (Math.pow(l, k) * Math.exp(-l)) / fact(k);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Remove overround from a set of decimal odds → fair probabilities. */
export function deVig(odds: number[]): number[] {
  const inv = odds.map((o) => 1 / o);
  const sum = inv.reduce((a, b) => a + b, 0);
  return inv.map((p) => p / sum);
}

export type OutcomeProbs = {
  homeWin: number;
  draw: number;
  awayWin: number;
  over05: number;
  over15: number;
  over25: number;
  over35: number;
  over45: number;
  btts: number;
  oddGoals: number;
  homeOver05: number;
  homeOver15: number;
  homeOver25: number;
  awayOver05: number;
  awayOver15: number;
  awayOver25: number;
  homeCleanSheet: number;
  awayCleanSheet: number;
  homeWinToNil: number;
  awayWinToNil: number;
  over25AndYes: number;
  under25AndYes: number;
  over25AndNo: number;
  under25AndNo: number;
  /** Probability over a given half-goal total line (e.g. 0.5, 1.5, 2.5, 3.5, 4.5, 5.5) */
  overTotals: Record<string, number>;
  /** Full 0..MAX_GOALS matrix for exact handicap / correct-score evaluation */
  scores: { h: number; a: number; p: number }[];
  allScores: { h: number; a: number; p: number }[];
};

/** Full probability profile for a pair of goal expectancies. */
export function probsFromLambdas(lh: number, la: number): OutcomeProbs {
  const ph: number[] = [];
  const pa: number[] = [];
  for (let k = 0; k <= MAX_GOALS; k++) {
    ph.push(pois(lh, k));
    pa.push(pois(la, k));
  }
  const sh = ph.reduce((a, b) => a + b, 0);
  const sa = pa.reduce((a, b) => a + b, 0);
  for (let k = 0; k <= MAX_GOALS; k++) {
    ph[k] /= sh;
    pa[k] /= sa;
  }
  let homeWin = 0,
    draw = 0,
    awayWin = 0,
    over05 = 0,
    over15 = 0,
    over25 = 0,
    over35 = 0,
    over45 = 0,
    over55 = 0,
    oddGoals = 0,
    homeWinToNil = 0,
    awayWinToNil = 0,
    over25AndYes = 0,
    under25AndYes = 0,
    over25AndNo = 0,
    under25AndNo = 0;
  const scores: OutcomeProbs["scores"] = [];
  const allScores: OutcomeProbs["allScores"] = [];
  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      const p = ph[h] * pa[a];
      const tot = h + a;
      const gg = h > 0 && a > 0;
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p; 
      if (tot >= 1) over05 += p;
      if (tot >= 2) over15 += p;
      if (tot >= 3) over25 += p;
      if (tot >= 4) over35 += p;
      if (tot >= 5) over45 += p;
      if (tot >= 6) over55 += p;
      if (tot % 2 === 1) oddGoals += p;
      if (h > a && a === 0) homeWinToNil += p;
      if (a > h && h === 0) awayWinToNil += p;
      if (tot >= 3 && gg) over25AndYes += p;
      else if (tot <= 2 && gg) under25AndYes += p;
      else if (tot >= 3 && !gg) over25AndNo += p;
      else under25AndNo += p;
      allScores.push({ h, a, p });
      if (p > 0.005) scores.push({ h, a, p });
    }
  }
  scores.sort((x, y) => y.p - x.p);
  return {
    homeWin,
    draw,
    awayWin,
    over05,
    over15,
    over25,
    over35,
    over45,
    btts: (1 - ph[0]) * (1 - pa[0]),
    oddGoals,
    homeOver05: 1 - ph[0],
    homeOver15: 1 - ph[0] - ph[1],
    homeOver25: 1 - ph[0] - ph[1] - ph[2],
    awayOver05: 1 - pa[0],
    awayOver15: 1 - pa[0] - pa[1],
    awayOver25: 1 - pa[0] - pa[1] - pa[2],
    homeCleanSheet: pa[0],
    awayCleanSheet: ph[0],
    homeWinToNil,
    awayWinToNil,
    over25AndYes,
    under25AndYes,
    over25AndNo,
    under25AndNo,
    overTotals: {
      "0.5": over05,
      "1.5": over15,
      "2.5": over25,
      "3.5": over35,
      "4.5": over45,
      "5.5": over55,
    },
    scores,
    allScores,
  };
}

/** Evaluate 3-way European handicap (specifier like `hcp=0:1` or `hcp=1:0`). */
export function euroHandicapProbs(
  probs: OutcomeProbs,
  hAdd: number,
  aAdd: number,
): { home: number; draw: number; away: number } {
  let home = 0,
    draw = 0,
    away = 0;
  for (const s of probs.allScores) {
    const hs = s.h + hAdd;
    const as = s.a + aAdd;
    if (hs > as) home += s.p;
    else if (hs === as) draw += s.p;
    else away += s.p;
  }
  return { home, draw, away };
}

export type FittedModel = {
  lambdaHome: number;
  lambdaAway: number;
  probs: OutcomeProbs;
  /** 0..1 agreement between fitted lambdas and the market */
  fitQuality: number;
};

/**
 * Least-squares fit of λh/λa to market probabilities (1X2 always,
 * Over 2.5 when priced). Deterministic and fast (~5k evaluations).
 */
export function fitFromMarket(
  pHome: number,
  pDraw: number,
  pAway: number,
  pOver25?: number,
): FittedModel {
  let best: FittedModel | null = null;
  let bestErr = Infinity;
  for (let lh = 0.25; lh <= 3.6; lh += 0.05) {
    for (let la = 0.2; la <= 3.1; la += 0.05) {
      const pr = probsFromLambdas(lh, la);
      let err =
        Math.pow(pr.homeWin - pHome, 2) +
        Math.pow(pr.draw - pDraw, 2) +
        Math.pow(pr.awayWin - pAway, 2);
      if (pOver25 !== undefined)
        err += Math.pow(pr.over25 - pOver25, 2) * 0.9;
      if (err < bestErr) {
        bestErr = err;
        best = { lambdaHome: lh, lambdaAway: la, probs: pr, fitQuality: 0 };
      }
    }
  }
  const fitted = best!;
  // Fit quality: tiny SSE → ~1. Comparing max possible residual scale.
  fitted.fitQuality = clamp(1 - bestErr * 14, 0.5, 1);
  return fitted;
}

/** Blend two goal-expectancy pairs (market prior + rating prior). */
export function blendLambdas(
  mH: number,
  mA: number,
  rH: number,
  rA: number,
  marketWeight = 0.55,
): { lh: number; la: number } {
  return {
    lh: marketWeight * mH + (1 - marketWeight) * rH,
    la: marketWeight * mA + (1 - marketWeight) * rA,
  };
}
