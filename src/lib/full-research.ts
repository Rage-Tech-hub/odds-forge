// ─────────────────────────────────────────────────────────────
// ODDSFORGE Full-Catalog Quantitative Research Engine
// Researches 100% of every active SportyBet market across
// Football (Dixon-Coles FT/1H/2H + Corners/Cards/Stats/Player
// Poisson + Markov 1UP/2UP), Basketball (Joint Gaussian FT/Half/
// Quarter + Player Prop Poisson/Normal), and Table Tennis
// (Exact 11-pt Markov + Best-of-5 + Game/Match Gaussian),
// combined with Power-Method (Shin-style) de-vigging and margin
// analysis on every single remaining market.
// ─────────────────────────────────────────────────────────────

import type {
  CachedCatalogGroup,
  CachedCatalogMarket,
  CachedCatalogOutcome,
  CachedResearchSummary,
  ResearchedPick,
} from "@/db/schema";
import type { SBMarketSlice } from "./sportybet";

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r1 = (v: number) => Math.round(v * 10) / 10;

// ── Math primitives: Power de-vig, Normal CDF, Poisson, Dixon-Coles ──

/**
 * True when a market's outcomes form a mutually-exclusive partition (2-way O/U,
 * Yes/No, H/A, 3-way 1X2/DC/Handicap, HT/FT, Correct Score, Exact Goals, etc.).
 * False for non-exclusive lists like "Player 1+, 2+, 3+" (sum < 1), Anytime
 * Goalscorer (multiple players can score, sum >> 1.4), or overlapping Multigoals
 * / Goal Bounds ("0-1, 0-2, 0-3", sum >> 2).
 */
export function isMutuallyExclusiveMarket(
  marketId: string,
  odds: number[],
): boolean {
  const NON_EXCLUSIVE_IDS = new Set([
    "10", "63", "85", // Double Chance sums to ~2.12 (each covers 2 of 3 results!)
    "60110", // Double Chance 1UP
    "40", "800109", // Anytime Goalscorer / Not to Score
    "450001", "450002", "450003", "450004", "450005", "450006", // Goal Bounds / Excluded
    "810001", "810002", "548", "552", "553", // Multigoals
    "768", "770", "772", "774", // Player milestone rungs (10+, 15+, 20+)
  ]);
  if (NON_EXCLUSIVE_IDS.has(marketId)) return false;
  if (odds.length < 2) return false;
  const sum = odds.reduce((a, o) => a + (o > 1 ? 1 / o : 0), 0);
  const maxAllowed = odds.length <= 3 ? 1.22 : odds.length <= 10 ? 1.32 : 1.48;
  return sum >= 1.0 && sum <= maxAllowed;
}

export function calcOverround(marketId: string, odds: number[]): number {
  const sum = odds.reduce((a, o) => a + (o > 1 ? 1 / o : 0), 0);
  // Double Chance outcomes cover 2 of 3 disjoint states, so fair probabilities sum to 2.0!
  if (
    (marketId === "10" || marketId === "63" || marketId === "85") &&
    odds.length === 3 &&
    sum > 1.95
  ) {
    return Math.max(0, r3((sum - 2) * 0.5));
  }
  if (!isMutuallyExclusiveMarket(marketId, odds)) {
    return 0.085; // typical prop/milestone bookmaker margin
  }
  return Math.max(0, r3(sum - 1));
}

/**
 * Power-method de-vigging: solves Σ (1/o_i)^k = 1 for k >= 1 on mutually-exclusive
 * markets; handles Double Chance (fair sum = 2.0) and non-exclusive milestone/scorer
 * markets without EVER inflating probabilities above implied odds!
 */
export function powerDeVig(odds: number[], marketId = ""): number[] {
  const n = odds.length;
  if (n === 0) return [];
  const inv = odds.map((o) => clamp(1 / Math.max(1.005, o), 1e-5, 0.995));
  if (n === 1) return [clamp(inv[0] * 0.93, 0.005, 0.98)];

  const rawSum = inv.reduce((a, b) => a + b, 0);

  // Double Chance (1X, 12, X2): fair sum is exactly 2.0
  if (
    (marketId === "10" || marketId === "63" || marketId === "85") &&
    n === 3 &&
    rawSum >= 2.0 &&
    rawSum <= 2.4
  ) {
    return inv.map((p) => clamp((p * 2.0) / rawSum, 0.01, 0.985));
  }

  // Non-exclusive market (e.g. Player 1+/2+/3+ where rawSum < 1, or Goalscorers where rawSum > 2):
  // NEVER normalize to 1 — strip a realistic ~7.5% bookmaker margin per outcome!
  if (marketId && !isMutuallyExclusiveMarket(marketId, odds)) {
    return inv.map((p) => clamp(p * 0.925, 0.003, 0.98));
  }
  if (rawSum < 1.0 || rawSum > 1.55) {
    return inv.map((p) => clamp(p * 0.93, 0.003, 0.98));
  }

  let lo = 1.0;
  let hi = 4.0;
  const f = (k: number) => inv.reduce((s, p) => s + Math.pow(p, k), 0);
  while (f(hi) > 1 && hi < 16) hi *= 2;
  for (let iter = 0; iter < 18; iter++) {
    const mid = (lo + hi) * 0.5;
    if (f(mid) > 1) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) * 0.5;
  const powered = inv.map((p) => Math.pow(p, k));
  const pSum = powered.reduce((a, b) => a + b, 0) || 1;
  return powered.map((p) => p / pSum);
}

/** Abramowitz & Stegun normal CDF Φ(z), max error < 7.5e-8. */
export function normCdf(z: number): number {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const neg = z < 0;
  const x = neg ? -z : z;
  const t = 1 / (1 + 0.2316419 * x);
  const d = 0.3989422804014327 * Math.exp(-0.5 * x * x);
  const p =
    d *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return neg ? p : 1 - p;
}

/** P(Normal(mean, sd) > line). */
const normalOver = (mean: number, sd: number, line: number) =>
  1 - normCdf((line - mean) / Math.max(0.5, sd));

/** Inverse normal CDF Φ^-1(p) (Beasley-Springer-Moro rational approximation). */
function normInv(pIn: number): number {
  const p = clamp(pIn, 0.0005, 0.9995);
  const t = Math.sqrt(-2 * Math.log(p < 0.5 ? p : 1 - p));
  const z =
    t -
    (2.515517 + 0.802853 * t + 0.010328 * t * t) /
      (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
  return p < 0.5 ? -z : z;
}

function poissonPmfArray(lambda: number, maxK: number): number[] {
  const l = clamp(lambda, 0.02, 60);
  const arr = new Array<number>(maxK + 1);
  arr[0] = Math.exp(-l);
  let sum = arr[0];
  for (let k = 1; k <= maxK; k++) {
    arr[k] = (arr[k - 1] * l) / k;
    sum += arr[k];
  }
  if (sum > 0) {
    for (let k = 0; k <= maxK; k++) arr[k] /= sum;
  }
  return arr;
}

/** P(Poisson(λ) > line), with conditional non-push handling for integer lines. */
function poissonOverProb(
  lambda: number,
  line: number,
  refundOnExact = true,
): { over: number; under: number } {
  const l = clamp(lambda, 0.05, 55);
  if (l > 35) {
    const ov = normalOver(l, Math.sqrt(l), line);
    return { over: ov, under: 1 - ov };
  }
  const maxK = Math.max(20, Math.ceil(l + 6 * Math.sqrt(l) + 6));
  const pmf = poissonPmfArray(l, maxK);
  const isInt = Math.abs(line - Math.round(line)) < 1e-6;
  const n = Math.round(line);
  let over = 0;
  let under = 0;
  for (let k = 0; k <= maxK; k++) {
    if (isInt) {
      if (k > n) over += pmf[k];
      else if (k < n) under += pmf[k];
    } else {
      if (k > line) over += pmf[k];
      else under += pmf[k];
    }
  }
  if (isInt && refundOnExact) {
    const den = over + under || 1;
    return { over: over / den, under: under / den };
  }
  return { over, under };
}

/** Fit Poisson λ to a set of observed (line, fairOverProb) pairs. */
function fitPoissonLambda(
  obs: { line: number; pOver: number }[],
): number | null {
  if (obs.length === 0) return null;
  const midLine = obs.reduce((s, x) => s + x.line, 0) / obs.length;
  const lo = Math.max(0.15, midLine * 0.25);
  const hi = Math.min(52, Math.max(midLine * 2.4, midLine + 8));
  const step = Math.max(0.05, (hi - lo) / 90);
  let bestL = midLine + 0.5;
  let bestErr = Infinity;
  for (let l = lo; l <= hi; l += step) {
    let err = 0;
    for (const o of obs) {
      // Weight balanced lines (near 50%) highest — sharpest book information
      const w = 1 - Math.abs(o.pOver - 0.5) * 1.2;
      const pred = poissonOverProb(l, o.line, true).over;
      err += Math.max(0.2, w) * Math.pow(pred - o.pOver, 2);
    }
    if (err < bestErr) {
      bestErr = err;
      bestL = l;
    }
  }
  return Math.round(bestL * 100) / 100;
}

/** Fit Normal (μ, σ) to observed (line, pOver) pairs (used for basketball & TT totals/spreads). */
function fitNormalMeanSd(
  obs: { line: number; pOver: number }[],
  defaultSd: number,
): { mean: number; sd: number } | null {
  const usable = obs.filter((o) => o.pOver > 0.04 && o.pOver < 0.96);
  if (usable.length === 0) return null;

  // Estimate mean from each line via line + sd * Φ^-1(pOver)
  let sd = defaultSd;
  if (usable.length >= 3) {
    // Regress z = Φ^-1(1 - pOver) = (line - μ) / σ
    const zs = usable.map((o) => normInv(1 - o.pOver));
    const ls = usable.map((o) => o.line);
    const mz = zs.reduce((a, b) => a + b, 0) / zs.length;
    const ml = ls.reduce((a, b) => a + b, 0) / ls.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < zs.length; i++) {
      num += (zs[i] - mz) * (ls[i] - ml);
      den += (zs[i] - mz) * (zs[i] - mz);
    }
    if (den > 0.08 && num > 0) {
      const estSd = num / den;
      sd = clamp(estSd, defaultSd * 0.65, defaultSd * 1.45);
    }
  }

  let wSum = 0;
  let mSum = 0;
  for (const o of usable) {
    const w = Math.max(0.15, 1 - Math.abs(o.pOver - 0.5) * 1.6);
    const impliedMean = o.line + sd * normInv(o.pOver);
    mSum += w * impliedMean;
    wSum += w;
  }
  return {
    mean: Math.round((mSum / (wSum || 1)) * 100) / 100,
    sd: Math.round(sd * 100) / 100,
  };
}

export function parseSpec(spec: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!spec) return out;
  for (const part of spec.split("|")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function collectOuObservations(
  slices: SBMarketSlice[],
  filter: (s: SBMarketSlice, sp: Record<string, string>) => boolean,
): { line: number; pOver: number }[] {
  const out: { line: number; pOver: number }[] = [];
  for (const s of slices) {
    const sp = parseSpec(s.specifier);
    if (!sp.total || !filter(s, sp)) continue;
    const line = parseFloat(sp.total);
    if (!Number.isFinite(line)) continue;
    if (s.outcomes.length !== 2) continue;
    const ovIdx = s.outcomes.findIndex((o) => /^over/i.test(o.desc));
    const unIdx = s.outcomes.findIndex((o) => /^under/i.test(o.desc));
    if (ovIdx === -1 || unIdx === -1) continue;
    const fair = powerDeVig(s.outcomes.map((o) => o.odds));
    out.push({ line, pOver: fair[ovIdx] });
  }
  return out;
}

function collectSpreadObservations(
  slices: SBMarketSlice[],
  filter: (s: SBMarketSlice, sp: Record<string, string>) => boolean,
): { line: number; pOver: number }[] {
  // Home (hcp) wins iff (Home - Away) + hcp > 0 <=> Margin > -hcp
  const out: { line: number; pOver: number }[] = [];
  for (const s of slices) {
    const sp = parseSpec(s.specifier);
    if (!sp.hcp || sp.hcp.includes(":") || !filter(s, sp)) continue;
    const hcp = parseFloat(sp.hcp);
    if (!Number.isFinite(hcp) || s.outcomes.length !== 2) continue;
    const hIdx = s.outcomes.findIndex((o) => /^home/i.test(o.desc));
    if (hIdx === -1) continue;
    const fair = powerDeVig(s.outcomes.map((o) => o.odds));
    out.push({ line: -hcp, pOver: fair[hIdx] });
  }
  return out;
}

// ── Dixon-Coles bivariate score matrix for football ──────────

type GoalGrid = {
  lh: number;
  la: number;
  maxG: number;
  grid: number[][]; // [h][a]
  home: number;
  draw: number;
  away: number;
  btts: number;
  btts2Plus: number;
  odd: number;
  homeCS: number;
  awayCS: number;
  homeWinNil: number;
  awayWinNil: number;
  overLine: (line: number, pushRefund?: boolean) => { over: number; under: number };
  teamOver: (side: "H" | "A", line: number) => { over: number; under: number };
  asianHcp: (hcp: number) => { home: number; away: number };
  euroHcp: (hAdd: number, aAdd: number) => { home: number; draw: number; away: number };
  totalInRange: (lo: number, hi: number) => number;
  teamInRange: (side: "H" | "A", lo: number, hi: number) => number;
};

function buildDixonColesGrid(lhIn: number, laIn: number, rho = -0.09): GoalGrid {
  const lh = clamp(lhIn, 0.12, 4.4);
  const la = clamp(laIn, 0.1, 4.0);
  const maxG = 10;
  const ph = poissonPmfArray(lh, maxG);
  const pa = poissonPmfArray(la, maxG);
  const grid: number[][] = [];
  let sum = 0;

  for (let h = 0; h <= maxG; h++) {
    const row = new Array<number>(maxG + 1);
    for (let a = 0; a <= maxG; a++) {
      let tau = 1;
      if (h === 0 && a === 0) tau = 1 - lh * la * rho;
      else if (h === 0 && a === 1) tau = 1 + lh * rho;
      else if (h === 1 && a === 0) tau = 1 + la * rho;
      else if (h === 1 && a === 1) tau = 1 - rho;
      const p = Math.max(0, ph[h] * pa[a] * clamp(tau, 0.5, 1.5));
      row[a] = p;
      sum += p;
    }
    grid.push(row);
  }

  let home = 0,
    draw = 0,
    away = 0,
    btts = 0,
    btts2Plus = 0,
    odd = 0,
    homeCS = 0,
    awayCS = 0,
    homeWinNil = 0,
    awayWinNil = 0;

  for (let h = 0; h <= maxG; h++) {
    for (let a = 0; a <= maxG; a++) {
      grid[h][a] /= sum || 1;
      const p = grid[h][a];
      if (h > a) home += p;
      else if (h === a) draw += p;
      else away += p;
      if (h > 0 && a > 0) btts += p;
      if (h >= 2 && a >= 2) btts2Plus += p;
      if ((h + a) % 2 === 1) odd += p;
      if (a === 0) homeCS += p;
      if (h === 0) awayCS += p;
      if (h > a && a === 0) homeWinNil += p;
      if (a > h && h === 0) awayWinNil += p;
    }
  }

  const overLine = (line: number, pushRefund = true) => {
    const isInt = Math.abs(line - Math.round(line)) < 1e-6;
    const n = Math.round(line);
    let over = 0;
    let under = 0;
    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) {
        const tot = h + a;
        if (isInt) {
          if (tot > n) over += grid[h][a];
          else if (tot < n) under += grid[h][a];
        } else {
          if (tot > line) over += grid[h][a];
          else under += grid[h][a];
        }
      }
    }
    if (isInt && pushRefund) {
      const d = over + under || 1;
      return { over: over / d, under: under / d };
    }
    return { over, under };
  };

  const teamOver = (side: "H" | "A", line: number) => {
    const isInt = Math.abs(line - Math.round(line)) < 1e-6;
    const n = Math.round(line);
    let over = 0;
    let under = 0;
    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) {
        const g = side === "H" ? h : a;
        if (isInt) {
          if (g > n) over += grid[h][a];
          else if (g < n) under += grid[h][a];
        } else {
          if (g > line) over += grid[h][a];
          else under += grid[h][a];
        }
      }
    }
    if (isInt) {
      const d = over + under || 1;
      return { over: over / d, under: under / d };
    }
    return { over, under };
  };

  const singleAh = (hcp: number) => {
    const isInt = Math.abs(hcp - Math.round(hcp)) < 1e-6;
    let hWin = 0;
    let aWin = 0;
    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) {
        const diff = h - a + hcp;
        if (isInt && Math.abs(diff) < 1e-6) continue;
        if (diff > 0) hWin += grid[h][a];
        else aWin += grid[h][a];
      }
    }
    const d = hWin + aWin || 1;
    return { home: hWin / d, away: aWin / d };
  };

  const asianHcp = (hcp: number) => {
    const frac = Math.abs(hcp * 4 - Math.round(hcp * 4));
    const mod = Math.abs(Math.round(hcp * 4)) % 2;
    if (frac < 1e-4 && mod === 1) {
      // Quarter line (.25 / .75): average of adjacent half & whole lines
      const a = singleAh(hcp - 0.25);
      const b = singleAh(hcp + 0.25);
      return { home: 0.5 * (a.home + b.home), away: 0.5 * (a.away + b.away) };
    }
    return singleAh(hcp);
  };

  const euroHcp = (hAdd: number, aAdd: number) => {
    let eh = 0,
      ed = 0,
      ea = 0;
    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) {
        const hs = h + hAdd;
        const as = a + aAdd;
        if (hs > as) eh += grid[h][a];
        else if (hs === as) ed += grid[h][a];
        else ea += grid[h][a];
      }
    }
    return { home: eh, draw: ed, away: ea };
  };

  const totalInRange = (lo: number, hi: number) => {
    let p = 0;
    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) {
        const t = h + a;
        if (t >= lo && t <= hi) p += grid[h][a];
      }
    }
    return p;
  };

  const teamInRange = (side: "H" | "A", lo: number, hi: number) => {
    let p = 0;
    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) {
        const g = side === "H" ? h : a;
        if (g >= lo && g <= hi) p += grid[h][a];
      }
    }
    return p;
  };

  return {
    lh,
    la,
    maxG,
    grid,
    home,
    draw,
    away,
    btts,
    btts2Plus,
    odd,
    homeCS,
    awayCS,
    homeWinNil,
    awayWinNil,
    overLine,
    teamOver,
    asianHcp,
    euroHcp,
    totalInRange,
    teamInRange,
  };
}

/**
 * Exact random-walk probability that given final goals (H, A) uniformly ordered,
 * Home ever leads by at least `k` goals during the match.
 * By reflection principle: if H - A >= k, prob = 1; else if H < k, prob = 0;
 * else C(H+A, H-k) / C(H+A, H).
 */
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let kk = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i;
  }
  return res;
}

function probEverLeadBy(grid: GoalGrid, side: "H" | "A", k: number): number {
  let prob = 0;
  for (let h = 0; h <= grid.maxG; h++) {
    for (let a = 0; a <= grid.maxG; a++) {
      const w = side === "H" ? h : a;
      const l = side === "H" ? a : h;
      const p = grid.grid[h][a];
      if (w - l >= k) prob += p;
      else if (w >= k) {
        const tot = w + l;
        prob += p * (binom(tot, w - k) / Math.max(1, binom(tot, w)));
      }
    }
  }
  return prob;
}

/** Probability that `side` wins OR leads by k goals at any time (SportyBet 1UP / 2UP!). */
function earlyPayoutWinProb(grid: GoalGrid, side: "H" | "A", k: number): number {
  // Since final win implies leading by >=1, and for k>=1 any trajectory hitting +k pays out,
  // P(win OR ever lead by k) = P(win) + P(don't win AND ever lead by k)
  let prob = 0;
  for (let h = 0; h <= grid.maxG; h++) {
    for (let a = 0; a <= grid.maxG; a++) {
      const w = side === "H" ? h : a;
      const l = side === "H" ? a : h;
      const p = grid.grid[h][a];
      if (w > l) prob += p;
      else if (w >= k) {
        const tot = w + l;
        prob += p * (binom(tot, w - k) / Math.max(1, binom(tot, w)));
      }
    }
  }
  return prob;
}

type OutcomeEval = { prob: number; tag: string } | null;
type Researcher = {
  metrics: { label: string; value: string }[];
  evalOutcome: (
    s: SBMarketSlice,
    sp: Record<string, string>,
    oDesc: string,
  ) => OutcomeEval;
};

// ── 1. FOOTBALL ALL-MARKET RESEARCHER ────────────────────────

function buildFootballResearcher(
  slices: SBMarketSlice[],
  priorLh: number,
  priorLa: number,
): Researcher {
  // Fit full-time λH, λA using all available FT goal ladders + 1X2 + Team O/U + prior
  const totObs = collectOuObservations(
    slices,
    (s, sp) => s.marketId === "18" && !sp.minsnr,
  );
  const homeObs = collectOuObservations(slices, (s) => s.marketId === "19");
  const awayObs = collectOuObservations(slices, (s) => s.marketId === "20");

  const fitTot = fitPoissonLambda(totObs);
  const fitHome = fitPoissonLambda(homeObs);
  const fitAway = fitPoissonLambda(awayObs);

  let lh = priorLh > 0.1 ? priorLh : 1.4;
  let la = priorLa > 0.1 ? priorLa : 1.1;

  if (fitHome !== null && fitAway !== null) {
    lh = 0.55 * lh + 0.45 * fitHome;
    la = 0.55 * la + 0.45 * fitAway;
  }
  if (fitTot !== null && lh + la > 0.2) {
    const targetTot = 0.5 * (lh + la) + 0.5 * fitTot;
    const scale = targetTot / (lh + la);
    lh *= scale;
    la *= scale;
  }

  const ft = buildDixonColesGrid(lh, la, -0.09);

  // Fit 1st Half and 2nd Half grids from 60, 68, 69, 70, 90
  const htObs = collectOuObservations(slices, (s) => s.marketId === "68");
  const h2Obs = collectOuObservations(slices, (s) => s.marketId === "90");
  const fitHtTot = fitPoissonLambda(htObs) ?? (lh + la) * 0.44;
  const fitH2Tot = fitPoissonLambda(h2Obs) ?? Math.max(0.3, lh + la - fitHtTot);
  const hShare = lh / Math.max(0.2, lh + la);

  let lh1 = fitHtTot * hShare;
  let la1 = fitHtTot * (1 - hShare);
  const m60 = slices.find((s) => s.marketId === "60" && s.outcomes.length === 3);
  if (m60) {
    const [p1, , p2] = powerDeVig(m60.outcomes.map((o) => o.odds));
    if (p1 + p2 > 0.15) {
      const htShare = 0.5 * hShare + 0.5 * (p1 / (p1 + p2));
      lh1 = fitHtTot * clamp(htShare, 0.15, 0.85);
      la1 = fitHtTot - lh1;
    }
  }
  const ht = buildDixonColesGrid(lh1, la1, -0.05);
  const h2 = buildDixonColesGrid(
    fitH2Tot * hShare,
    fitH2Tot * (1 - hShare),
    -0.05,
  );

  // Fit Corners Poisson curves (FT total 166 + every multi-line corner O/U family)
  const cornerObs = collectOuObservations(
    slices,
    (s) => s.marketId === "166",
  );
  const cornerLambda = fitPoissonLambda(cornerObs);

  // Fit Bookings / Cards Poisson curve (FT total 139)
  const cardObs = collectOuObservations(slices, (s) => s.marketId === "139");
  const cardLambda = fitPoissonLambda(cardObs);

  // Fit statistical curves for EVERY multi-line Over/Under ladder in Corners, Bookings, Match, Teams, Players!
  // Unit-count ladders (corners, cards, shots, fouls, offsides, tackles) use Poisson(λ);
  // Scaled-point ladders (e.g. Booking Points where yellow=10, red=25, spacing >= 5) use Normal(μ, σ)!
  const ladderModels = new Map<
    string,
    | { kind: "POISSON"; lambda: number; label: string }
    | { kind: "NORMAL"; mean: number; sd: number; label: string }
  >();
  const ladderBuckets = new Map<
    string,
    { label: string; obs: { line: number; pOver: number }[] }
  >();
  for (const s of slices) {
    if (["18", "19", "20", "68", "90"].includes(s.marketId)) continue;
    const sp = parseSpec(s.specifier);
    if (!sp.total || s.outcomes.length !== 2) continue;
    const ovIdx = s.outcomes.findIndex((o) => /^over/i.test(o.desc));
    const unIdx = s.outcomes.findIndex((o) => /^under/i.test(o.desc));
    if (ovIdx === -1 || unIdx === -1) continue;
    const line = parseFloat(sp.total);
    if (!Number.isFinite(line)) continue;
    const scopeKey = `${s.marketId}|${sp.player ?? ""}|${sp.minsnr ?? ""}`;
    if (!ladderBuckets.has(scopeKey)) {
      ladderBuckets.set(scopeKey, {
        label: s.desc.replace(/\s+[+-]?\d+(?:\.\d+)?$/, "").trim(),
        obs: [],
      });
    }
    const fair = powerDeVig(s.outcomes.map((o) => o.odds), s.marketId);
    ladderBuckets.get(scopeKey)!.obs.push({ line, pOver: fair[ovIdx] });
  }
  for (const [k, v] of ladderBuckets.entries()) {
    if (v.obs.length < 2) continue;
    const sorted = v.obs.slice().sort((a, b) => a.line - b.line);
    const minStep = sorted
      .slice(1)
      .reduce((mn, x, i) => Math.min(mn, x.line - sorted[i].line), Infinity);
    const isPointsScale = /booking points/i.test(v.label) || minStep >= 4.5;
    if (isPointsScale) {
      const mid = sorted[Math.floor(sorted.length / 2)].line;
      const nm = fitNormalMeanSd(sorted, Math.max(8, mid * 0.48));
      if (nm) ladderModels.set(k, { kind: "NORMAL", ...nm, label: v.label });
    } else {
      const lam = fitPoissonLambda(sorted);
      if (lam !== null)
        ladderModels.set(k, { kind: "POISSON", lambda: lam, label: v.label });
    }
  }

  const shotsEntry = ladderModels.get("900394||");
  const shotsLambda =
    shotsEntry?.kind === "POISSON" ? shotsEntry.lambda : null;

  const metrics: { label: string; value: string }[] = [
    { label: "Expected goals (FT)", value: `${ft.lh.toFixed(2)} – ${ft.la.toFixed(2)} (${(ft.lh + ft.la).toFixed(2)})` },
    { label: "1st / 2nd half xG", value: `${(ht.lh + ht.la).toFixed(2)} / ${(h2.lh + h2.la).toFixed(2)}` },
  ];
  if (cornerLambda !== null)
    metrics.push({ label: "Expected corners", value: `${cornerLambda.toFixed(1)}` });
  if (cardLambda !== null)
    metrics.push({ label: "Expected cards", value: `${cardLambda.toFixed(1)}` });
  if (shotsLambda !== null)
    metrics.push({ label: "Expected shots", value: `${shotsLambda.toFixed(1)}` });

  const evalGridBasic = (
    g: GoalGrid,
    tag: string,
    kind:
      | "1X2"
      | "DC"
      | "DNB"
      | "OU"
      | "HOU"
      | "AOU"
      | "GG"
      | "OE"
      | "HCS"
      | "ACS"
      | "HWN"
      | "AWN"
      | "HCP"
      | "AH"
      | "CS"
      | "RANGE",
    sp: Record<string, string>,
    d: string,
  ): OutcomeEval => {
    switch (kind) {
      case "1X2":
        if (d === "home" || d === "1") return { prob: g.home, tag };
        if (d === "draw" || d === "x") return { prob: g.draw, tag };
        if (d === "away" || d === "2") return { prob: g.away, tag };
        return null;
      case "DC":
        if (d === "home or draw" || d === "1x") return { prob: g.home + g.draw, tag };
        if (d === "home or away" || d === "12") return { prob: g.home + g.away, tag };
        if (d === "draw or away" || d === "x2") return { prob: g.draw + g.away, tag };
        return null;
      case "DNB": {
        const den = g.home + g.away || 1;
        if (d === "home") return { prob: g.home / den, tag };
        if (d === "away") return { prob: g.away / den, tag };
        return null;
      }
      case "OU": {
        const line = parseFloat(sp.total ?? "");
        if (!Number.isFinite(line)) return null;
        const r = g.overLine(line, true);
        if (d.startsWith("over")) return { prob: r.over, tag };
        if (d.startsWith("under")) return { prob: r.under, tag };
        return null;
      }
      case "HOU":
      case "AOU": {
        const line = parseFloat(sp.total ?? "");
        if (!Number.isFinite(line)) return null;
        const r = g.teamOver(kind === "HOU" ? "H" : "A", line);
        if (d.startsWith("over")) return { prob: r.over, tag };
        if (d.startsWith("under")) return { prob: r.under, tag };
        return null;
      }
      case "GG":
        if (d === "yes" || d === "gg") return { prob: g.btts, tag };
        if (d === "no" || d === "ng") return { prob: 1 - g.btts, tag };
        return null;
      case "OE":
        if (d === "odd") return { prob: g.odd, tag };
        if (d === "even") return { prob: 1 - g.odd, tag };
        return null;
      case "HCS":
        if (d === "yes") return { prob: g.homeCS, tag };
        if (d === "no") return { prob: 1 - g.homeCS, tag };
        return null;
      case "ACS":
        if (d === "yes") return { prob: g.awayCS, tag };
        if (d === "no") return { prob: 1 - g.awayCS, tag };
        return null;
      case "HWN":
        if (d === "yes") return { prob: g.homeWinNil, tag };
        if (d === "no") return { prob: 1 - g.homeWinNil, tag };
        return null;
      case "AWN":
        if (d === "yes") return { prob: g.awayWinNil, tag };
        if (d === "no") return { prob: 1 - g.awayWinNil, tag };
        return null;
      case "HCP": {
        if (!sp.hcp || !/^\d+:\d+$/.test(sp.hcp)) return null;
        const [ha, aa] = sp.hcp.split(":").map(Number);
        const eh = g.euroHcp(ha, aa);
        if (d.startsWith("home")) return { prob: eh.home, tag };
        if (d.startsWith("draw")) return { prob: eh.draw, tag };
        if (d.startsWith("away")) return { prob: eh.away, tag };
        return null;
      }
      case "AH": {
        const hcp = parseFloat(sp.hcp ?? "");
        if (!Number.isFinite(hcp)) return null;
        const ah = g.asianHcp(hcp);
        if (d.startsWith("home")) return { prob: ah.home, tag };
        if (d.startsWith("away")) return { prob: ah.away, tag };
        return null;
      }
      case "CS": {
        const m = /^(\d+):(\d+)$/.exec(d);
        if (!m) return null;
        const h = parseInt(m[1], 10);
        const a = parseInt(m[2], 10);
        if (h <= g.maxG && a <= g.maxG) return { prob: g.grid[h][a], tag };
        return null;
      }
      case "RANGE": {
        const exact = /^(\d+)$/.exec(d);
        if (exact) {
          const n = parseInt(exact[1], 10);
          return { prob: g.totalInRange(n, n), tag };
        }
        const rng = /^(\d+)-(\d+)$/.exec(d);
        if (rng) {
          return { prob: g.totalInRange(parseInt(rng[1], 10), parseInt(rng[2], 10)), tag };
        }
        const plus = /^(\d+)\+$/.exec(d);
        if (plus) {
          return { prob: g.totalInRange(parseInt(plus[1], 10), 2 * g.maxG), tag };
        }
        return null;
      }
    }
  };

  const ftTag = `Goal model (${ft.lh.toFixed(1)}–${ft.la.toFixed(1)} xG)`;
  const htTag = `1st-half model (${(ht.lh + ht.la).toFixed(1)} xG)`;
  const h2Tag = `2nd-half model (${(h2.lh + h2.la).toFixed(1)} xG)`;

  const evalOutcome = (
    s: SBMarketSlice,
    sp: Record<string, string>,
    oDesc: string,
  ): OutcomeEval => {
    const id = s.marketId;
    const d = oDesc.trim().toLowerCase();

    // Full-time core & goal markets
    if (id === "1") return evalGridBasic(ft, ftTag, "1X2", sp, d);
    if (id === "10") return evalGridBasic(ft, ftTag, "DC", sp, d);
    if (id === "11") return evalGridBasic(ft, ftTag, "DNB", sp, d);
    if (id === "12") {
      const den = ft.draw + ft.away || 1;
      if (d === "draw") return { prob: ft.draw / den, tag: ftTag };
      if (d === "away") return { prob: ft.away / den, tag: ftTag };
    }
    if (id === "13") {
      const den = ft.home + ft.draw || 1;
      if (d === "home") return { prob: ft.home / den, tag: ftTag };
      if (d === "draw") return { prob: ft.draw / den, tag: ftTag };
    }
    if (id === "14") return evalGridBasic(ft, ftTag, "HCP", sp, d);
    if (id === "16") return evalGridBasic(ft, ftTag, "AH", sp, d);
    if (id === "18" && !sp.minsnr) return evalGridBasic(ft, ftTag, "OU", sp, d);
    if (id === "19") return evalGridBasic(ft, ftTag, "HOU", sp, d);
    if (id === "20") return evalGridBasic(ft, ftTag, "AOU", sp, d);
    if (id === "21" || id === "25" || id === "548" || id === "450001")
      return evalGridBasic(ft, ftTag, "RANGE", sp, d);
    if (id === "450004") {
      const e = evalGridBasic(ft, ftTag, "RANGE", sp, d);
      if (e) return { prob: 1 - e.prob, tag: ftTag };
    }
    if (id === "23" || id === "450002") {
      const ex = /^(\d+)$/.exec(d);
      const rg = /^(\d+)-(\d+)$/.exec(d);
      const pl = /^(\d+)\+$/.exec(d);
      if (ex) return { prob: ft.teamInRange("H", +ex[1], +ex[1]), tag: ftTag };
      if (rg) return { prob: ft.teamInRange("H", +rg[1], +rg[2]), tag: ftTag };
      if (pl) return { prob: ft.teamInRange("H", +pl[1], ft.maxG), tag: ftTag };
    }
    if (id === "24" || id === "450003") {
      const ex = /^(\d+)$/.exec(d);
      const rg = /^(\d+)-(\d+)$/.exec(d);
      const pl = /^(\d+)\+$/.exec(d);
      if (ex) return { prob: ft.teamInRange("A", +ex[1], +ex[1]), tag: ftTag };
      if (rg) return { prob: ft.teamInRange("A", +rg[1], +rg[2]), tag: ftTag };
      if (pl) return { prob: ft.teamInRange("A", +pl[1], ft.maxG), tag: ftTag };
    }
    if (id === "26") return evalGridBasic(ft, ftTag, "OE", sp, d);
    if (id === "29") return evalGridBasic(ft, ftTag, "GG", sp, d);
    if (id === "60000") {
      if (d === "yes") return { prob: ft.btts2Plus, tag: ftTag };
      if (d === "no") return { prob: 1 - ft.btts2Plus, tag: ftTag };
    }
    if (id === "30") {
      const none = ft.grid[0][0];
      const onlyH = ft.homeCS - none;
      const onlyA = ft.awayCS - none;
      if (d === "none") return { prob: none, tag: ftTag };
      if (d === "only home") return { prob: onlyH, tag: ftTag };
      if (d === "only away") return { prob: onlyA, tag: ftTag };
      if (d === "both") return { prob: ft.btts, tag: ftTag };
    }
    if (id === "31") return evalGridBasic(ft, ftTag, "HCS", sp, d);
    if (id === "32") return evalGridBasic(ft, ftTag, "ACS", sp, d);
    if (id === "33") return evalGridBasic(ft, ftTag, "HWN", sp, d);
    if (id === "34") return evalGridBasic(ft, ftTag, "AWN", sp, d);
    if (id === "45") return evalGridBasic(ft, ftTag, "CS", sp, d);
    if (id === "8" || id === "9") {
      const none = ft.grid[0][0];
      const share = ft.lh / Math.max(0.1, ft.lh + ft.la);
      if (d === "none") return { prob: none, tag: ftTag };
      if (d === "home") return { prob: (1 - none) * share, tag: ftTag };
      if (d === "away") return { prob: (1 - none) * (1 - share), tag: ftTag };
    }

    // Early payout & lead markets (1UP, 2UP, Lead by 1/2/3)
    if (id === "60200") {
      if (d === "home") return { prob: earlyPayoutWinProb(ft, "H", 1), tag: "1UP lead model" };
      if (d === "away") return { prob: earlyPayoutWinProb(ft, "A", 1), tag: "1UP lead model" };
      if (d === "draw") return { prob: ft.draw, tag: "1UP lead model" };
    }
    if (id === "60100") {
      if (d === "home") return { prob: earlyPayoutWinProb(ft, "H", 2), tag: "2UP lead model" };
      if (d === "away") return { prob: earlyPayoutWinProb(ft, "A", 2), tag: "2UP lead model" };
      if (d === "draw") return { prob: ft.draw, tag: "2UP lead model" };
    }
    if (id === "60303" || id === "60304" || id === "60305") {
      const k = id === "60303" ? 1 : id === "60304" ? 2 : 3;
      const p = probEverLeadBy(ft, "H", k);
      return { prob: d === "yes" ? p : 1 - p, tag: "Goal-order model" };
    }
    if (id === "60306" || id === "60307" || id === "60308") {
      const k = id === "60306" ? 1 : id === "60307" ? 2 : 3;
      const p = probEverLeadBy(ft, "A", k);
      return { prob: d === "yes" ? p : 1 - p, tag: "Goal-order model" };
    }

    // Combo markets: O/U & GG (36), 1X2 & GG (35), 1X2 & O/U (37), DC & GG (546), DC & O/U (547)
    if (id === "36" && sp.total) {
      const ln = parseFloat(sp.total);
      if (Number.isFinite(ln)) {
        const wantOv = d.includes("over");
        const wantGg = d.includes("yes");
        let p = 0;
        for (let h = 0; h <= ft.maxG; h++) {
          for (let a = 0; a <= ft.maxG; a++) {
            const ovOk = wantOv ? h + a > ln : h + a < ln;
            const ggOk = wantGg ? h > 0 && a > 0 : h === 0 || a === 0;
            if (ovOk && ggOk) p += ft.grid[h][a];
          }
        }
        return { prob: p, tag: ftTag };
      }
    }
    if (id === "35") {
      const wantGg = d.includes("yes");
      let p = 0;
      for (let h = 0; h <= ft.maxG; h++) {
        for (let a = 0; a <= ft.maxG; a++) {
          const rOk = d.startsWith("home")
            ? h > a
            : d.startsWith("draw")
              ? h === a
              : a > h;
          const ggOk = wantGg ? h > 0 && a > 0 : h === 0 || a === 0;
          if (rOk && ggOk) p += ft.grid[h][a];
        }
      }
      return { prob: p, tag: ftTag };
    }
    if (id === "37" && sp.total) {
      const ln = parseFloat(sp.total);
      if (Number.isFinite(ln)) {
        const wantOv = d.includes("over");
        let p = 0;
        for (let h = 0; h <= ft.maxG; h++) {
          for (let a = 0; a <= ft.maxG; a++) {
            const rOk = d.startsWith("home")
              ? h > a
              : d.startsWith("draw")
                ? h === a
                : a > h;
            const ovOk = wantOv ? h + a > ln : h + a < ln;
            if (rOk && ovOk) p += ft.grid[h][a];
          }
        }
        return { prob: p, tag: ftTag };
      }
    }
    if (id === "546") {
      const wantGg = d.includes("yes");
      let p = 0;
      for (let h = 0; h <= ft.maxG; h++) {
        for (let a = 0; a <= ft.maxG; a++) {
          const rOk = d.includes("home/draw") || d.includes("1x")
            ? h >= a
            : d.includes("home/away") || d.includes("12")
              ? h !== a
              : a >= h;
          const ggOk = wantGg ? h > 0 && a > 0 : h === 0 || a === 0;
          if (rOk && ggOk) p += ft.grid[h][a];
        }
      }
      return { prob: p, tag: ftTag };
    }
    if (id === "547" && sp.total) {
      const ln = parseFloat(sp.total);
      if (Number.isFinite(ln)) {
        const wantOv = d.includes("over");
        let p = 0;
        for (let h = 0; h <= ft.maxG; h++) {
          for (let a = 0; a <= ft.maxG; a++) {
            const rOk = d.includes("home/draw") || d.includes("1x")
              ? h >= a
              : d.includes("home/away") || d.includes("12")
                ? h !== a
                : a >= h;
            const ovOk = wantOv ? h + a > ln : h + a < ln;
            if (rOk && ovOk) p += ft.grid[h][a];
          }
        }
        return { prob: p, tag: ftTag };
      }
    }

    // Both-halves cross markets
    if (id === "900984") {
      const p = ht.overLine(0.5).over * h2.overLine(0.5).over;
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "58") {
      const p = ht.overLine(1.5).over * h2.overLine(1.5).over;
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "59") {
      const p = ht.overLine(1.5).under * h2.overLine(1.5).under;
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "56") {
      const p = ht.teamOver("H", 0.5).over * h2.teamOver("H", 0.5).over;
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "57") {
      const p = ht.teamOver("A", 0.5).over * h2.teamOver("A", 0.5).over;
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "48") {
      const p = ht.home * h2.home;
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "49") {
      const p = ht.away * h2.away;
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "50") {
      const p = 1 - (1 - ht.home) * (1 - h2.home);
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }
    if (id === "51") {
      const p = 1 - (1 - ht.away) * (1 - h2.away);
      return { prob: d === "yes" ? p : 1 - p, tag: "Split-half model" };
    }

    // 1st Half markets
    if (id === "60") return evalGridBasic(ht, htTag, "1X2", sp, d);
    if (id === "63") return evalGridBasic(ht, htTag, "DC", sp, d);
    if (id === "64") return evalGridBasic(ht, htTag, "DNB", sp, d);
    if (id === "65") return evalGridBasic(ht, htTag, "HCP", sp, d);
    if (id === "66") return evalGridBasic(ht, htTag, "AH", sp, d);
    if (id === "68") return evalGridBasic(ht, htTag, "OU", sp, d);
    if (id === "69") return evalGridBasic(ht, htTag, "HOU", sp, d);
    if (id === "70") return evalGridBasic(ht, htTag, "AOU", sp, d);
    if (id === "71" || id === "552" || id === "810001")
      return evalGridBasic(ht, htTag, "RANGE", sp, d);
    if (id === "74") return evalGridBasic(ht, htTag, "OE", sp, d);
    if (id === "75") return evalGridBasic(ht, htTag, "GG", sp, d);
    if (id === "76") return evalGridBasic(ht, htTag, "HCS", sp, d);
    if (id === "77") return evalGridBasic(ht, htTag, "ACS", sp, d);
    if (id === "81") return evalGridBasic(ht, htTag, "CS", sp, d);
    if (id === "900036") return evalGridBasic(ht, htTag, "HWN", sp, d);
    if (id === "900037") return evalGridBasic(ht, htTag, "AWN", sp, d);

    // 2nd Half markets
    if (id === "83") return evalGridBasic(h2, h2Tag, "1X2", sp, d);
    if (id === "85") return evalGridBasic(h2, h2Tag, "DC", sp, d);
    if (id === "86") return evalGridBasic(h2, h2Tag, "DNB", sp, d);
    if (id === "87") return evalGridBasic(h2, h2Tag, "HCP", sp, d);
    if (id === "88") return evalGridBasic(h2, h2Tag, "AH", sp, d);
    if (id === "90") return evalGridBasic(h2, h2Tag, "OU", sp, d);
    if (id === "91") return evalGridBasic(h2, h2Tag, "HOU", sp, d);
    if (id === "92") return evalGridBasic(h2, h2Tag, "AOU", sp, d);
    if (id === "93" || id === "553") return evalGridBasic(h2, h2Tag, "RANGE", sp, d);
    if (id === "94") return evalGridBasic(h2, h2Tag, "OE", sp, d);
    if (id === "95") return evalGridBasic(h2, h2Tag, "GG", sp, d);
    if (id === "96") return evalGridBasic(h2, h2Tag, "HCS", sp, d);
    if (id === "97") return evalGridBasic(h2, h2Tag, "ACS", sp, d);
    if (id === "98") return evalGridBasic(h2, h2Tag, "CS", sp, d);
    if (id === "900038") return evalGridBasic(h2, h2Tag, "HWN", sp, d);
    if (id === "900052") return evalGridBasic(h2, h2Tag, "AWN", sp, d);

    // Corners, Bookings, Match Stats, Team Stats & Player multi-line ladders
    if (sp.total) {
      const scopeKey = `${id}|${sp.player ?? ""}|${sp.minsnr ?? ""}`;
      const fitted = ladderModels.get(scopeKey);
      if (fitted) {
        const line = parseFloat(sp.total);
        if (Number.isFinite(line)) {
          if (fitted.kind === "NORMAL") {
            const pOv = normalOver(fitted.mean, fitted.sd, line);
            const tag = `Line model (exp. ${fitted.mean.toFixed(1)})`;
            if (d.startsWith("over")) return { prob: pOv, tag };
            if (d.startsWith("under")) return { prob: 1 - pOv, tag };
          } else {
            const r = poissonOverProb(fitted.lambda, line, true);
            const tag =
              id === "166"
                ? `Corners model (exp. ${fitted.lambda.toFixed(1)})`
                : id === "139"
                  ? `Cards model (exp. ${fitted.lambda.toFixed(1)})`
                  : `Stat model (exp. ${fitted.lambda.toFixed(1)})`;
            if (d.startsWith("over")) return { prob: r.over, tag };
            if (d.startsWith("under")) return { prob: r.under, tag };
          }
        }
      }
    }

    return null;
  };

  return { metrics, evalOutcome };
}

// ── 2. BASKETBALL ALL-MARKET RESEARCHER ──────────────────────

function buildBasketballResearcher(slices: SBMarketSlice[]): Researcher {
  // Full game joint Gaussian: Total ~ N(μ_T, σ_T), Margin (H-A) ~ N(μ_M, σ_M)
  const ftTot = fitNormalMeanSd(
    collectOuObservations(slices, (s) => s.marketId === "225" || s.marketId === "18"),
    13.5,
  );
  const ftSpr = fitNormalMeanSd(
    collectSpreadObservations(slices, (s) => s.marketId === "223"),
    11.8,
  );

  // Also refine margin using Winner incl. OT (219)
  let marginMean = ftSpr?.mean ?? 0;
  const marginSd = ftSpr?.sd ?? 11.8;
  const m219 = slices.find((s) => s.marketId === "219" && s.outcomes.length === 2);
  if (m219) {
    const [pHome] = powerDeVig(m219.outcomes.map((o) => o.odds));
    const winImpliedMargin = marginSd * normInv(pHome);
    marginMean = ftSpr ? 0.65 * ftSpr.mean + 0.35 * winImpliedMargin : winImpliedMargin;
  }

  const totalMean = ftTot?.mean ?? 170;
  const totalSd = ftTot?.sd ?? 13.5;
  const muHome = (totalMean + marginMean) * 0.5;
  const muAway = (totalMean - marginMean) * 0.5;
  const teamSd = Math.sqrt(0.25 * (totalSd * totalSd + marginSd * marginSd));

  // 1st Half & 2nd Half models
  const h1Tot = fitNormalMeanSd(
    collectOuObservations(slices, (s) => s.marketId === "68"),
    9.4,
  ) ?? { mean: totalMean * 0.495, sd: 9.4 };
  const h1Spr = fitNormalMeanSd(
    collectSpreadObservations(slices, (s) => s.marketId === "66"),
    8.2,
  ) ?? { mean: marginMean * 0.5, sd: 8.2 };

  const h2Tot = fitNormalMeanSd(
    collectOuObservations(slices, (s) => s.marketId === "90"),
    9.8,
  ) ?? { mean: totalMean - h1Tot.mean, sd: 9.8 };
  const h2Spr = fitNormalMeanSd(
    collectSpreadObservations(slices, (s) => s.marketId === "88"),
    8.5,
  ) ?? { mean: marginMean - h1Spr.mean, sd: 8.5 };

  // Quarter 1..4 models
  const qTot = new Map<string, { mean: number; sd: number }>();
  const qSpr = new Map<string, { mean: number; sd: number }>();
  for (const q of ["1", "2", "3", "4"]) {
    const qt = fitNormalMeanSd(
      collectOuObservations(
        slices,
        (s, sp) => s.marketId === "236" && sp.quarternr === q,
      ),
      6.6,
    ) ?? { mean: totalMean * 0.25, sd: 6.6 };
    const qs = fitNormalMeanSd(
      collectSpreadObservations(
        slices,
        (s, sp) => s.marketId === "303" && sp.quarternr === q,
      ),
      5.8,
    ) ?? { mean: marginMean * 0.25, sd: 5.8 };
    qTot.set(q, qt);
    qSpr.set(q, qs);
  }

  // Player prop & Team stat cross-line Poisson fitters
  // Cross-checks player O/U (921 pts, 922 ast, 923 reb, 924 3pt) across all lines!
  const propLambdas = new Map<string, number>();
  const propBuckets = new Map<string, { line: number; pOver: number }[]>();
  for (const s of slices) {
    if (!["921", "922", "923", "924", "900967", "900968", "900969", "900975", "900974", "900961", "900962"].includes(s.marketId))
      continue;
    const sp = parseSpec(s.specifier);
    if (!sp.total || s.outcomes.length !== 2) continue;
    const line = parseFloat(sp.total);
    if (!Number.isFinite(line)) continue;
    const ovIdx = s.outcomes.findIndex((o) => /^over/i.test(o.desc));
    if (ovIdx === -1) continue;
    const fair = powerDeVig(s.outcomes.map((o) => o.odds));
    const key = `${s.marketId}|${sp.player ?? ""}`;
    if (!propBuckets.has(key)) propBuckets.set(key, []);
    propBuckets.get(key)!.push({ line, pOver: fair[ovIdx] });
  }
  for (const [k, obs] of propBuckets.entries()) {
    const lam = fitPoissonLambda(obs);
    if (lam !== null) propLambdas.set(k, lam);
  }

  const metrics: { label: string; value: string }[] = [
    { label: "Projected score", value: `${r1(muHome)} – ${r1(muAway)}` },
    { label: "Expected total", value: `${r1(totalMean)} pts` },
    {
      label: "Fair spread",
      value: `${marginMean >= 0 ? "-" : "+"}${Math.abs(r1(marginMean))} home`,
    },
    { label: "1st half total", value: `${r1(h1Tot.mean)} pts` },
  ];

  const evalOutcome = (
    s: SBMarketSlice,
    sp: Record<string, string>,
    oDesc: string,
  ): OutcomeEval => {
    const id = s.marketId;
    const d = oDesc.trim().toLowerCase();
    const gameTag = `Score model (${r1(muHome)}–${r1(muAway)})`;

    if (id === "219" || id === "11") {
      const pH = normalOver(marginMean, marginSd, 0);
      if (d === "home") return { prob: pH, tag: gameTag };
      if (d === "away") return { prob: 1 - pH, tag: gameTag };
    }
    if (id === "220") {
      // Overtime = regulation margin in [-0.5, +0.5]
      const pOt = clamp(
        normCdf((0.5 - marginMean) / marginSd) -
          normCdf((-0.5 - marginMean) / marginSd),
        0.025,
        0.12,
      );
      if (d === "yes") return { prob: pOt, tag: gameTag };
      if (d === "no") return { prob: 1 - pOt, tag: gameTag };
    }
    if (id === "223") {
      const hcp = parseFloat(sp.hcp ?? "");
      if (Number.isFinite(hcp)) {
        const pH = normalOver(marginMean, marginSd, -hcp);
        if (d.startsWith("home")) return { prob: pH, tag: `Spread model (${marginMean >= 0 ? "+" : ""}${r1(marginMean)})` };
        if (d.startsWith("away")) return { prob: 1 - pH, tag: `Spread model (${marginMean >= 0 ? "+" : ""}${r1(marginMean)})` };
      }
    }
    if (id === "225" || id === "18") {
      const line = parseFloat(sp.total ?? "");
      if (Number.isFinite(line)) {
        const pOv = normalOver(totalMean, totalSd, line);
        const t = `Totals model (${r1(totalMean)} pts)`;
        if (d.startsWith("over")) return { prob: pOv, tag: t };
        if (d.startsWith("under")) return { prob: 1 - pOv, tag: t };
      }
    }
    if (id === "227" || id === "228") {
      const line = parseFloat(sp.total ?? "");
      if (Number.isFinite(line)) {
        const m = id === "227" ? muHome : muAway;
        const pOv = normalOver(m, teamSd, line);
        const t = `Team total model (${r1(m)} pts)`;
        if (d.startsWith("over")) return { prob: pOv, tag: t };
        if (d.startsWith("under")) return { prob: 1 - pOv, tag: t };
      }
    }
    if (id === "292" && sp.total) {
      const line = parseFloat(sp.total);
      if (Number.isFinite(line)) {
        const pH = normalOver(marginMean, marginSd, 0);
        const pOv = normalOver(totalMean, totalSd, line);
        const pSide = d.startsWith("home") ? pH : 1 - pH;
        const pTot = d.includes("over") ? pOv : 1 - pOv;
        return { prob: pSide * pTot, tag: gameTag };
      }
    }
    if (id === "229" || id === "74" || id === "94" || id === "304") {
      return { prob: 0.5, tag: "Symmetric 50/50 market" };
    }

    // 1st Half (64, 66, 68, 69, 70) & 2nd Half (86, 88, 90)
    if (id === "64") {
      const pH = normalOver(h1Spr.mean, h1Spr.sd, 0);
      return { prob: d === "home" ? pH : 1 - pH, tag: `1H model (${r1(h1Tot.mean)} pts)` };
    }
    if (id === "66") {
      const hcp = parseFloat(sp.hcp ?? "");
      if (Number.isFinite(hcp)) {
        const pH = normalOver(h1Spr.mean, h1Spr.sd, -hcp);
        return { prob: d.startsWith("home") ? pH : 1 - pH, tag: `1H spread model` };
      }
    }
    if (id === "68") {
      const line = parseFloat(sp.total ?? "");
      if (Number.isFinite(line)) {
        const pOv = normalOver(h1Tot.mean, h1Tot.sd, line);
        return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `1H totals (${r1(h1Tot.mean)} pts)` };
      }
    }
    if (id === "69" || id === "70") {
      const line = parseFloat(sp.total ?? "");
      if (Number.isFinite(line)) {
        const m = (h1Tot.mean + (id === "69" ? h1Spr.mean : -h1Spr.mean)) * 0.5;
        const pOv = normalOver(m, 6.8, line);
        return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `1H team model (${r1(m)} pts)` };
      }
    }
    if (id === "86") {
      const pH = normalOver(h2Spr.mean, h2Spr.sd, 0);
      return { prob: d === "home" ? pH : 1 - pH, tag: `2H model` };
    }
    if (id === "88") {
      const hcp = parseFloat(sp.hcp ?? "");
      if (Number.isFinite(hcp)) {
        const pH = normalOver(h2Spr.mean, h2Spr.sd, -hcp);
        return { prob: d.startsWith("home") ? pH : 1 - pH, tag: `2H spread model` };
      }
    }
    if (id === "90") {
      const line = parseFloat(sp.total ?? "");
      if (Number.isFinite(line)) {
        const pOv = normalOver(h2Tot.mean, h2Tot.sd, line);
        return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `2H totals (${r1(h2Tot.mean)} pts)` };
      }
    }

    // Quarters 1..4 (236, 302, 303, 756, 757)
    if (sp.quarternr && qTot.has(sp.quarternr)) {
      const q = sp.quarternr;
      const qt = qTot.get(q)!;
      const qs = qSpr.get(q)!;
      if (id === "302") {
        const pH = normalOver(qs.mean, qs.sd, 0);
        return { prob: d === "home" ? pH : 1 - pH, tag: `Q${q} model` };
      }
      if (id === "303") {
        const hcp = parseFloat(sp.hcp ?? "");
        if (Number.isFinite(hcp)) {
          const pH = normalOver(qs.mean, qs.sd, -hcp);
          return { prob: d.startsWith("home") ? pH : 1 - pH, tag: `Q${q} spread model` };
        }
      }
      if (id === "236") {
        const line = parseFloat(sp.total ?? "");
        if (Number.isFinite(line)) {
          const pOv = normalOver(qt.mean, qt.sd, line);
          return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `Q${q} totals (${r1(qt.mean)} pts)` };
        }
      }
      if (id === "756" || id === "757") {
        const line = parseFloat(sp.total ?? "");
        if (Number.isFinite(line)) {
          const m = (qt.mean + (id === "756" ? qs.mean : -qs.mean)) * 0.5;
          const pOv = normalOver(m, 4.8, line);
          return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `Q${q} team (${r1(m)} pts)` };
        }
      }
    }

    // Player prop & milestone cross-check (768->921, 770->922, 772->923, 774->924)
    const milestoneToOu: Record<string, string> = {
      "768": "921",
      "770": "922",
      "772": "923",
      "774": "924",
    };
    if (milestoneToOu[id] && sp.variant) {
      const pidMatch = /:(\d+)$/.exec(sp.variant);
      const rungMatch = /(\d+)\+$/.exec(d);
      if (pidMatch && rungMatch) {
        const lam = propLambdas.get(`${milestoneToOu[id]}|sr:player:${pidMatch[1]}`);
        if (lam !== undefined) {
          const target = parseInt(rungMatch[1], 10);
          const p = poissonOverProb(lam, target - 0.5, false).over;
          return { prob: p, tag: `Player projection (${r1(lam)})` };
        }
      }
    }
    if (["921", "922", "923", "924"].includes(id) && sp.total) {
      const lam = propLambdas.get(`${id}|${sp.player ?? ""}`);
      const line = parseFloat(sp.total);
      if (lam !== undefined && Number.isFinite(line)) {
        const r = poissonOverProb(lam, line, true);
        return {
          prob: d.startsWith("over") ? r.over : r.under,
          tag: `Player projection (${r1(lam)})`,
        };
      }
    }

    return null;
  };

  return { metrics, evalOutcome };
}

// ── 3. TABLE TENNIS ALL-MARKET RESEARCHER ────────────────────

/** Exact probability Player 1 wins a single game to 11 (win by 2) given point prob `p`. */
function ttGameWinProb(pIn: number): number {
  const p = clamp(pIn, 0.1, 0.9);
  const q = 1 - p;
  let win = 0;
  for (let k = 0; k <= 9; k++) {
    win += binom(10 + k, k) * Math.pow(p, 11) * Math.pow(q, k);
  }
  const deuce = binom(20, 10) * Math.pow(p, 10) * Math.pow(q, 10);
  win += (deuce * p * p) / (p * p + q * q);
  return win;
}

/** Exact probability a game reaches 10–10 (Extra points / deuce). */
function ttDeuceProb(pIn: number): number {
  const p = clamp(pIn, 0.1, 0.9);
  return binom(20, 10) * Math.pow(p, 10) * Math.pow(1 - p, 10);
}

/** Exact Best-of-5 match win probability given single-game win prob `g`. */
function ttBo5MatchWin(g: number): number {
  const q = 1 - g;
  return g * g * g * (1 + 3 * q + 6 * q * q);
}

/** Invert ttBo5MatchWin(ttGameWinProb(p)) = targetMatchWin for point probability `p`. */
function solveTtPointProb(targetMatchWin: number): number {
  const t = clamp(targetMatchWin, 0.03, 0.97);
  let lo = 0.25;
  let hi = 0.75;
  for (let i = 0; i < 20; i++) {
    const mid = 0.5 * (lo + hi);
    if (ttBo5MatchWin(ttGameWinProb(mid)) < t) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function buildTableTennisResearcher(slices: SBMarketSlice[]): Researcher {
  let pMatchHome = 0.5;
  const m186 = slices.find((s) => s.marketId === "186" && s.outcomes.length === 2);
  if (m186) {
    pMatchHome = powerDeVig(m186.outcomes.map((o) => o.odds))[0];
  }
  const pPt = solveTtPointProb(pMatchHome);
  const g1Model = ttGameWinProb(pPt);
  const q1Model = 1 - g1Model;

  // Blend with observed 1st game winner (245) if available
  const m245 = slices.find((s) => s.marketId === "245" && s.outcomes.length === 2);
  const g = m245
    ? 0.6 * g1Model + 0.4 * powerDeVig(m245.outcomes.map((o) => o.odds))[0]
    : g1Model;
  const q = 1 - g;

  // Best-of-5 exact game score distribution
  const csProbs: Record<string, number> = {
    "3:0": Math.pow(g, 3),
    "3:1": 3 * Math.pow(g, 3) * q,
    "3:2": 6 * Math.pow(g, 3) * q * q,
    "0:3": Math.pow(q, 3),
    "1:3": 3 * Math.pow(q, 3) * g,
    "2:3": 6 * Math.pow(q, 3) * g * g,
  };
  const expGames =
    3 * (csProbs["3:0"] + csProbs["0:3"]) +
    4 * (csProbs["3:1"] + csProbs["1:3"]) +
    5 * (csProbs["3:2"] + csProbs["2:3"]);

  // Fit 1st Game totals & handicaps across all lines
  const g1Tot = fitNormalMeanSd(
    collectOuObservations(slices, (s) => s.marketId === "247"),
    2.6,
  ) ?? { mean: 18.6, sd: 2.6 };
  const g1Spr = fitNormalMeanSd(
    collectSpreadObservations(slices, (s) => s.marketId === "246"),
    4.1,
  ) ?? { mean: (pPt - 0.5) * 20, sd: 4.1 };

  // Match total & point handicap
  const matchTot = fitNormalMeanSd(
    collectOuObservations(slices, (s) => s.marketId === "238"),
    10.5,
  ) ?? { mean: expGames * g1Tot.mean, sd: 10.5 };
  const matchSpr = fitNormalMeanSd(
    collectSpreadObservations(slices, (s) => s.marketId === "237"),
    7.8,
  ) ?? { mean: expGames * g1Spr.mean, sd: 7.8 };

  const deuceP = ttDeuceProb(pPt);

  const metrics: { label: string; value: string }[] = [
    { label: "Point win edge", value: `${r1(pPt * 100)}% – ${r1((1 - pPt) * 100)}%` },
    { label: "1st game win", value: `${Math.round(g * 100)}% – ${Math.round(q * 100)}%` },
    { label: "Expected games", value: `${expGames.toFixed(1)} (Bo5)` },
    { label: "Expected points", value: `${r1(matchTot.mean)} pts (${r1(g1Tot.mean)}/game)` },
  ];

  const evalOutcome = (
    s: SBMarketSlice,
    sp: Record<string, string>,
    oDesc: string,
  ): OutcomeEval => {
    const id = s.marketId;
    const d = oDesc.trim().toLowerCase();

    if (id === "186") {
      const mWin = ttBo5MatchWin(g);
      return { prob: d === "home" ? mWin : 1 - mWin, tag: `Bo5 Markov (${r1(pPt * 100)}% pt)` };
    }
    if (id === "199") {
      const key = d.replace("-", ":");
      if (csProbs[key] !== undefined) {
        return { prob: csProbs[key], tag: `Bo5 set model (${expGames.toFixed(1)} sets)` };
      }
    }
    if (id === "245") {
      return { prob: d === "home" ? g : q, tag: `11-pt game model (${r1(pPt * 100)}% pt)` };
    }
    if (id === "247" && sp.total) {
      const ln = parseFloat(sp.total);
      if (Number.isFinite(ln)) {
        const pOv = normalOver(g1Tot.mean, g1Tot.sd, ln);
        return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `G1 total model (${r1(g1Tot.mean)} pts)` };
      }
    }
    if (id === "246" && sp.hcp) {
      const hcp = parseFloat(sp.hcp);
      if (Number.isFinite(hcp)) {
        const pH = normalOver(g1Spr.mean, g1Spr.sd, -hcp);
        return { prob: d.startsWith("home") ? pH : 1 - pH, tag: `G1 handicap model` };
      }
    }
    if (id === "238" && sp.total) {
      const ln = parseFloat(sp.total);
      if (Number.isFinite(ln)) {
        const pOv = normalOver(matchTot.mean, matchTot.sd, ln);
        return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `Match points (${r1(matchTot.mean)} pts)` };
      }
    }
    if (id === "237" && sp.hcp) {
      const hcp = parseFloat(sp.hcp);
      if (Number.isFinite(hcp)) {
        const pH = normalOver(matchSpr.mean, matchSpr.sd, -hcp);
        return { prob: d.startsWith("home") ? pH : 1 - pH, tag: `Point spread model` };
      }
    }
    if (id === "900103" || id === "900104") {
      const ln = parseFloat(sp.total ?? "");
      if (Number.isFinite(ln)) {
        const m = (matchTot.mean + (id === "900103" ? matchSpr.mean : -matchSpr.mean)) * 0.5;
        const pOv = normalOver(m, 6.2, ln);
        return { prob: d.startsWith("over") ? pOv : 1 - pOv, tag: `Player pts model (${r1(m)} pts)` };
      }
    }
    if (id === "900111") {
      return { prob: d === "yes" ? deuceP : 1 - deuceP, tag: `Deuce model (${Math.round(deuceP * 100)}% 10–10)` };
    }
    if (id === "900105") {
      return { prob: 0.5, tag: "Symmetric 50/50 market" };
    }
    if (id === "248") {
      // In an 11-point win-by-2 game, every deuce game (12:10, 13:11...) ends EVEN (sum = 20 + 2k)!
      // Plus non-deuce 11:1, 11:3, 11:5, 11:7, 11:9 end EVEN! So Even > Odd (~58-62%)!
      let evenP = deuceP;
      const pp = clamp(pPt, 0.15, 0.85);
      const qq = 1 - pp;
      for (const k of [1, 3, 5, 7, 9]) {
        evenP +=
          binom(10 + k, k) *
          (Math.pow(pp, 11) * Math.pow(qq, k) + Math.pow(qq, 11) * Math.pow(pp, k));
      }
      evenP = clamp(evenP, 0.45, 0.68);
      return { prob: d === "even" ? evenP : 1 - evenP, tag: "Deuce-parity model" };
    }

    void q1Model;
    return null;
  };

  return { metrics, evalOutcome };
}

// ── Composite scoring & full catalog analyzer ────────────────

export function scoreResearchedOutcome(opts: {
  probability: number;
  odds: number;
  ev: number;
  overround: number;
  hasPushRisk: boolean;
  isModel: boolean;
  isBetBuilder: boolean;
}): { confidence: number; researchScore: number } {
  const { probability, odds, ev, overround, hasPushRisk, isModel, isBetBuilder } = opts;

  // Margin penalty: sharp markets (~4% vig) beat high-margin props (~14% vig)
  const vigBonus = clamp((0.08 - overround) * 45, -8, 4);
  const evBonus = clamp(ev * 40, -6, 12);
  const modelBonus = isModel ? 3 : 0;
  const pushPenalty = hasPushRisk ? -2 : 0;

  const conf = Math.round(
    clamp(14 + probability * 78 + evBonus + vigBonus * 0.5 + modelBonus, 5, 97),
  );

  // Research score ranks how suitable an outcome is as a smart recommended pick
  const sweetOdds =
    odds >= 1.15 && odds <= 2.4
      ? 6
      : odds >= 1.08 && odds <= 3.4
        ? 2
        : -12;
  const bbPenalty = isBetBuilder ? -20 : 0;
  const researchScore =
    Math.round(
      (probability * 65 +
        clamp(ev, -0.15, 0.25) * 95 +
        vigBonus +
        modelBonus +
        pushPenalty +
        sweetOdds +
        bbPenalty) *
        10,
    ) / 10;

  return { confidence: conf, researchScore };
}

function isWholeNumberPushLine(sp: Record<string, string>): boolean {
  for (const key of ["total", "hcp"]) {
    const val = sp[key];
    if (!val || val.includes(":")) continue;
    const n = parseFloat(val);
    if (Number.isFinite(n) && Math.abs(n - Math.round(n)) < 1e-6) return true;
  }
  return false;
}

export function analyzeAllMarkets(opts: {
  slices: SBMarketSlice[];
  sport: string;
  home: string;
  away: string;
  priorLh: number;
  priorLa: number;
  popularIds: Set<string>;
  groupOrder: string[];
  cleanGuide: (g?: string) => string;
  humanLabel: (desc: string, home: string, away: string) => string;
  deriveFamily: (s: SBMarketSlice) => {
    familyKey: string;
    familyName: string;
    lineLabel: string;
  };
}): {
  markets: CachedCatalogMarket[];
  groups: CachedCatalogGroup[];
  totalOutcomes: number;
  research: CachedResearchSummary;
} {
  const { slices, sport, home, away, priorLh, priorLa } = opts;

  const researcher: Researcher =
    sport === "BASKETBALL"
      ? buildBasketballResearcher(slices)
      : sport === "TABLE_TENNIS"
        ? buildTableTennisResearcher(slices)
        : buildFootballResearcher(slices, priorLh, priorLa);

  const markets: CachedCatalogMarket[] = [];
  const allPicks: ResearchedPick[] = [];
  let totalOutcomes = 0;
  let modelPricedOutcomes = 0;
  let valueOutcomes = 0;
  let marginSum = 0;
  let marginCnt = 0;

  for (const s of slices) {
    const sp = parseSpec(s.specifier);
    const { familyKey, familyName, lineLabel } = opts.deriveFamily(s);
    const isBetBuilder = s.marketId === "820001" || s.marketId === "820002";
    const group = isBetBuilder ? "Bet Builder" : s.group || "Main";
    const name = isBetBuilder ? "Bet Builder" : s.desc || familyName;
    const fName = isBetBuilder ? "Same-Game Bet Builder" : familyName;

    const oddsArr = s.outcomes.map((o) => Math.round(o.odds * 100) / 100);
    const fairArr = powerDeVig(oddsArr, s.marketId);
    const isExclusive = isMutuallyExclusiveMarket(s.marketId, oddsArr);
    const overround = calcOverround(s.marketId, oddsArr);
    if (!isBetBuilder && isExclusive && s.outcomes.length <= 12) {
      marginSum += overround;
      marginCnt++;
    }
    const hasPushRisk = isWholeNumberPushLine(sp);

    const marketDisplayLabel =
      lineLabel && !name.includes(lineLabel) ? `${fName} (${lineLabel})` : name;

    const outcomes: CachedCatalogOutcome[] = s.outcomes.map((o, idx) => {
      const odds = oddsArr[idx];
      const implied = 1 / Math.max(1.005, odds);
      const sbFair =
        o.prob !== undefined &&
        Number.isFinite(o.prob) &&
        o.prob > 0 &&
        o.prob < implied * 1.03
          ? o.prob
          : fairArr[idx];
      const fairProb = clamp(
        isExclusive
          ? 0.65 * fairArr[idx] + 0.35 * sbFair
          : sbFair,
        0.002,
        0.99,
      );

      const evaluated = !isBetBuilder
        ? researcher.evalOutcome(s, sp, o.desc)
        : null;
      // Sanity guard: if a model diverges >12% from the market's sharp fair probability,
      // dampen toward the fair line (prevents overdispersion tail errors while preserving real 2–9% edges!)
      const rawModel =
        evaluated !== null ? clamp(r3(evaluated.prob), 0.002, 0.99) : null;
      const diff = rawModel !== null ? Math.abs(rawModel - fairProb) : 0;
      const modelWeight =
        rawModel === null ? 0 : diff <= 0.09 ? 0.65 : diff <= 0.16 ? 0.4 : 0.15;
      const modelProb = rawModel;

      const rawFinal =
        rawModel !== null
          ? modelWeight * rawModel + (1 - modelWeight) * fairProb
          : fairProb;

      const probability = clamp(r3(rawFinal), 0.002, 0.99);
      const edge = r3(probability - implied);
      const ev = r3(probability * odds - 1);
      const isValue =
        !isBetBuilder &&
        !hasPushRisk &&
        rawModel !== null &&
        diff <= 0.12 &&
        odds >= 1.2 &&
        odds <= 5.0 &&
        probability >= 0.3 &&
        edge >= 0.008 &&
        ev >= 0.012;

      const { confidence, researchScore } = scoreResearchedOutcome({
        probability,
        odds,
        ev,
        overround,
        hasPushRisk,
        isModel: modelProb !== null,
        isBetBuilder,
      });

      const researchSource: "MODEL" | "FAIR_LINE" =
        modelProb !== null ? "MODEL" : "FAIR_LINE";
      if (modelProb !== null) modelPricedOutcomes++;
      if (isValue) valueOutcomes++;

      const pct = Math.round(probability * 100);
      const marginPct = r1(overround * 100);
      const reason = evaluated
        ? `${evaluated.tag} gives ${pct}% chance${ev >= 0.02 ? ` (+${r1(ev * 100)}% value edge)` : ` (${marginPct}% book margin)`}`
        : `De-vigged across all options: ${pct}% true chance (${marginPct}% book margin)`;

      const humanDesc = opts.humanLabel(o.desc, home, away);

      if (!isBetBuilder && odds >= 1.1 && odds <= 6.0) {
        allPicks.push({
          group,
          marketId: s.marketId,
          specifier: s.specifier,
          marketLabel: marketDisplayLabel,
          outcomeId: o.id,
          selection: humanDesc,
          odds,
          probability,
          fairProb: r3(fairProb),
          modelProb,
          edge,
          ev,
          overround,
          confidence,
          researchScore,
          researchSource,
          isValue,
          reason,
        });
      }

      return {
        id: o.id,
        desc: humanDesc,
        odds,
        probability,
        fairProb: r3(fairProb),
        modelProb,
        impliedProb: r3(implied),
        edge,
        ev,
        confidence,
        researchScore,
        researchSource,
        isValue,
        reason,
      };
    });

    totalOutcomes += outcomes.length;
    markets.push({
      key: `${s.marketId}::${s.specifier}`,
      marketId: s.marketId,
      specifier: s.specifier,
      name,
      familyKey,
      familyName: fName,
      lineLabel,
      group,
      guide: isBetBuilder
        ? "Pre-built same-game combinations from SportyBet (book as a single)."
        : opts.cleanGuide(s.guide),
      overround,
      hasPushRisk,
      isPopular: !isBetBuilder && (!!s.favourite || opts.popularIds.has(s.marketId)),
      outcomes,
    });
  }

  // Build ordered group tabs with outcome counts
  const gMap = new Map<
    string,
    { mCount: number; oCount: number; fams: Set<string> }
  >();
  for (const m of markets) {
    if (!gMap.has(m.group))
      gMap.set(m.group, { mCount: 0, oCount: 0, fams: new Set() });
    const g = gMap.get(m.group)!;
    g.mCount++;
    g.oCount += m.outcomes.length;
    g.fams.add(m.familyKey);
  }
  const groups: CachedCatalogGroup[] = [...gMap.entries()]
    .sort((a, b) => {
      const ia = opts.groupOrder.indexOf(a[0]);
      const ib = opts.groupOrder.indexOf(b[0]);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return b[1].mCount - a[1].mCount;
    })
    .map(([name, v]) => ({
      name,
      marketCount: v.mCount,
      familyCount: v.fams.size,
      outcomeCount: v.oCount,
    }));

  // Filter out pure gimmick "No to a rare event" (e.g. "Player NOT to score", "Excluded goals", "No overtime" at 1.04)
  // when crowning headline recommendations so picks are genuine, worthwhile, low-vig bets!
  const GIMMICK_IDS = new Set([
    "450004", "450005", "450006", "810002", "800109", "220",
    "60020", "60021", "60022", "60302", "60305", "60308",
    "1199", "1313", "1314",
  ]);
  const cleanPicks = allPicks.filter(
    (p) => !GIMMICK_IDS.has(p.marketId) && p.overround <= 0.11,
  );
  const pool = cleanPicks.length > 0 ? cleanPicks : allPicks;

  // 1. TRUE PREMONITION: highest-probability worthwhile outcome (odds 1.15–1.80) across ALL markets!
  const safePool = pool.filter(
    (p) => p.odds >= 1.15 && p.odds <= 1.8 && p.probability >= 0.56,
  );
  const premonition =
    safePool.length > 0
      ? safePool.reduce((a, b) => {
          // Score = probability + sharp-EV bonus (breaks ties in favour of lower vig / higher EV)
          const sa = a.probability + clamp(a.ev, -0.08, 0.12) * 0.35 + (a.researchSource === "MODEL" ? 0.015 : 0);
          const sb = b.probability + clamp(b.ev, -0.08, 0.12) * 0.35 + (b.researchSource === "MODEL" ? 0.015 : 0);
          return sb > sa ? b : a;
        })
      : pool
          .filter((p) => p.odds >= 1.12 && p.odds <= 2.3)
          .sort((a, b) => b.probability - a.probability)[0] ?? null;

  // 2. BEST BALANCED: strongest composite researchScore in 1.55–2.45 odds band (distinct from premonition)
  const balancedPool = pool.filter(
    (p) =>
      p.odds >= 1.55 &&
      p.odds <= 2.45 &&
      p.probability >= 0.42 &&
      (!premonition ||
        p.marketId !== premonition.marketId ||
        p.outcomeId !== premonition.outcomeId),
  );
  const bestBalanced =
    balancedPool.sort((a, b) => b.researchScore - a.researchScore)[0] ?? null;

  // 3. BEST VALUE EDGE: highest positive EV across all researched markets
  const valuePool = pool.filter(
    (p) => p.isValue && p.ev >= 0.02 && p.odds >= 1.2 && p.odds <= 4.5,
  );
  const bestValue =
    valuePool.sort((a, b) => b.ev - a.ev || b.probability - a.probability)[0] ??
    null;

  // 4. CATEGORY WINNERS: single best researched pick inside EVERY SportyBet category tab!
  const categoryWinners: ResearchedPick[] = [];
  for (const g of groups) {
    if (g.name === "Bet Builder") continue;
    const inGroup = pool.filter(
      (p) =>
        p.group === g.name &&
        p.odds >= 1.15 &&
        p.odds <= 3.4 &&
        p.probability >= 0.34,
    );
    const candidates =
      inGroup.length > 0
        ? inGroup
        : allPicks.filter((p) => p.group === g.name && p.odds >= 1.12);
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => b.researchScore - a.researchScore);
    categoryWinners.push(candidates[0]);
  }

  const research: CachedResearchSummary = {
    researchedMarkets: markets.length,
    researchedOutcomes: totalOutcomes,
    modelPricedOutcomes,
    valueOutcomes,
    avgMarginPct: marginCnt > 0 ? r1((marginSum / marginCnt) * 100) : 5.5,
    metrics: researcher.metrics,
    premonition,
    bestBalanced,
    bestValue,
    categoryWinners,
  };

  return { markets, groups, totalOutcomes, research };
}
