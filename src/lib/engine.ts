// ─────────────────────────────────────────────────────────────
// ODDSFORGE Prediction Engine
// Poisson goal-distribution model driven by attack / defence
// ratings, recent form and home-ice advantage, with market
// margin applied to produce book-style odds.
// ─────────────────────────────────────────────────────────────

export type ModelInput = {
  homeAttack: number;
  awayAttack: number;
  homeDefense: number;
  awayDefense: number;
  homeForm: string; // "WWDLD"
  awayForm: string;
};

export type MarketPrediction = {
  market: MarketCode;
  marketLabel: string;
  selection: string;
  code: string;
  odds: number;
  probability: number;
  impliedProb: number;
  edge: number;
  confidence: number;
  isValue: boolean;
};

export type CoreMarketCode =
  | "1X2"
  | "DOUBLE_CHANCE"
  | "DNB"
  | "OU05"
  | "OU15"
  | "OU25"
  | "OU35"
  | "OU45"
  | "BTTS"
  | "HANDICAP"
  | "ASIAN_HCP"
  | "HOME_OU"
  | "AWAY_OU"
  | "ODD_EVEN"
  | "COMBO_OUGG"
  | "HTFT"
  | "HT_1X2"
  | "HT_OU"
  | "CORNERS_OU"
  | "BOOKINGS_OU"
  | "WINNER"
  | "SPREAD"
  | "TOTALS"
  | "HOME_TOTALS"
  | "AWAY_TOTALS"
  | "HT_SPREAD"
  | "HT_TOTALS"
  | "Q1_1X2"
  | "Q1_TOTALS"
  | "Q1_SPREAD"
  | "TT_TOTALS"
  | "TT_HCP"
  | "TT_CS"
  | "G1_WINNER"
  | "G1_TOTALS"
  | "G1_HCP";

export type MarketCode = CoreMarketCode | (string & {});

export const MARKET_LABELS: Record<CoreMarketCode, string> = {
  "1X2": "1X2",
  DOUBLE_CHANCE: "Double Chance",
  DNB: "Draw No Bet",
  OU05: "Over/Under 0.5",
  OU15: "Over/Under 1.5",
  OU25: "Over/Under 2.5",
  OU35: "Over/Under 3.5",
  OU45: "Over/Under 4.5",
  BTTS: "GG/NG (Both to Score)",
  HANDICAP: "Handicap",
  ASIAN_HCP: "Asian Handicap",
  HOME_OU: "Home Team Over/Under",
  AWAY_OU: "Away Team Over/Under",
  ODD_EVEN: "Odd/Even",
  COMBO_OUGG: "Over/Under & GG/NG",
  HTFT: "Half Time / Full Time",
  HT_1X2: "1st Half - 1X2",
  HT_OU: "1st Half - Over/Under",
  CORNERS_OU: "Corners - Over/Under",
  BOOKINGS_OU: "Bookings - Over/Under",
  WINNER: "Match Winner",
  SPREAD: "Handicap (incl. OT)",
  TOTALS: "Over/Under (incl. OT)",
  HOME_TOTALS: "Home Team Points (incl. OT)",
  AWAY_TOTALS: "Away Team Points (incl. OT)",
  HT_SPREAD: "1st Half - Handicap",
  HT_TOTALS: "1st Half - Over/Under",
  Q1_1X2: "1st Quarter - 1X2",
  Q1_TOTALS: "1st Quarter - Over/Under",
  Q1_SPREAD: "1st Quarter - Handicap",
  TT_TOTALS: "Total Points",
  TT_HCP: "Point Handicap",
  TT_CS: "Correct Score (Games)",
  G1_WINNER: "1st Game - Winner",
  G1_TOTALS: "1st Game - Total Points",
  G1_HCP: "1st Game - Point Handicap",
};

export type MatchModel = {
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  predictedScore: string;
  homeWin: number;
  draw: number;
  awayWin: number;
  over25: number;
  btts: number;
  mostLikelyScores: { score: string; probability: number }[];
};

const LEAGUE_AVG_GOALS = 1.35;
const HOME_ADVANTAGE = 1.26;
const AWAY_PENALTY = 0.88;
const MAX_GOALS = 10;

const factorial = (n: number): number => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};

const poisson = (lambda: number, k: number): number =>
  (Math.pow(lambda, k) * Math.exp(-lambda)) / factorial(k);

const formPoints = (form: string): number =>
  form
    .split("")
    .reduce((acc, r) => acc + (r === "W" ? 3 : r === "D" ? 1 : 0), 0);

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

export function runModel(input: ModelInput): MatchModel {
  const { homeAttack, awayAttack, homeDefense, awayDefense } = input;

  // Base expected goals from attack vs defence ratings
  let lambdaH =
    (homeAttack / LEAGUE_AVG_GOALS) *
    (awayDefense / LEAGUE_AVG_GOALS) *
    LEAGUE_AVG_GOALS *
    HOME_ADVANTAGE;
  let lambdaA =
    (awayAttack / LEAGUE_AVG_GOALS) *
    (homeDefense / LEAGUE_AVG_GOALS) *
    LEAGUE_AVG_GOALS *
    AWAY_PENALTY;

  // Form momentum adjustment (max ±10%)
  const diff = formPoints(input.homeForm) - formPoints(input.awayForm); // -12..12
  lambdaH *= 1 + diff * 0.008;
  lambdaA *= 1 - diff * 0.008;

  lambdaH = clamp(lambdaH, 0.3, 3.6);
  lambdaA = clamp(lambdaA, 0.25, 3.1);

  const ph: number[] = [];
  const pa: number[] = [];
  for (let k = 0; k <= MAX_GOALS; k++) {
    ph.push(poisson(lambdaH, k));
    pa.push(poisson(lambdaA, k));
  }
  const pH = ph.reduce((a, b) => a + b, 0);
  const pA = pa.reduce((a, b) => a + b, 0);
  for (let k = 0; k <= MAX_GOALS; k++) {
    ph[k] /= pH;
    pa[k] /= pA;
  }

  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over25 = 0;
  const scores: { score: string; probability: number }[] = [];

  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      const p = ph[h] * pa[a];
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;
      if (h + a >= 3) over25 += p;
      scores.push({ score: `${h}-${a}`, probability: p });
    }
  }

  const btts = (1 - ph[0]) * (1 - pa[0]);
  scores.sort((x, y) => y.probability - x.probability);

  return {
    expectedHomeGoals: round2(lambdaH),
    expectedAwayGoals: round2(lambdaA),
    predictedScore: scores[0].score,
    homeWin,
    draw,
    awayWin,
    over25,
    btts,
    mostLikelyScores: scores.slice(0, 4),
  };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Bookmaker-style odds with proportional margin. */
function bookOdds(prob: number, margin: number): number {
  const raw = 1 / (prob * (1 + margin));
  // Round like a book: step of 0.01 below 2, 0.05 up to 6, 0.25 up to 15, else 0.5
  if (raw < 2) return Math.max(1.03, Math.floor(raw * 100) / 100);
  if (raw < 6) return Math.floor(raw * 20) / 20;
  if (raw < 15) return Math.floor(raw * 4) / 4;
  return Math.floor(raw * 2) / 2;
}

function confidence(probability: number, edge: number): number {
  const c = 22 + probability * 62 + Math.max(0, edge) * 150;
  return Math.round(clamp(c, 9, 96));
}

export const confidenceFor = confidence;
export { bookOdds };

const detHash = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

/**
 * Simulated market disagreement: the "book" slightly misprices some
 * selections (±10–14%), creating genuine model-vs-market edges.
 */
function marketSkew(key: string): number {
  return ((detHash(key) % 25) - 10) / 100; // -0.10 .. +0.14
}

export function marketLabelFor(market: MarketCode): string {
  return (MARKET_LABELS as Record<string, string>)[market] ?? market;
}

function makeSelection(
  market: CoreMarketCode,
  selection: string,
  code: string,
  probability: number,
  margin: number,
  skewKey: string,
): MarketPrediction {
  const skew = marketSkew(`${skewKey}:${selection}`);
  const marketProb = clamp(probability * (1 + skew), 0.015, 0.985);
  const odds = bookOdds(marketProb, margin);
  const impliedProb = 1 / odds;
  const edge = round2((probability - impliedProb) * 1000) / 1000;
  return {
    market,
    marketLabel: MARKET_LABELS[market],
    selection,
    code,
    odds,
    probability: round2(probability * 1000) / 1000,
    impliedProb: round2(impliedProb * 1000) / 1000,
    edge,
    confidence: confidence(probability, edge),
    isValue: edge >= 0.015 && probability >= 0.3,
  };
}

export function predictMarkets(
  model: MatchModel,
  homeName: string,
  awayName: string,
): MarketPrediction[] {
  const m = model;
  const out: MarketPrediction[] = [];
  const key = `${homeName} v ${awayName}`;

  // 1X2
  out.push(makeSelection("1X2", `${homeName} Win`, "1", m.homeWin, 0.045, key));
  out.push(makeSelection("1X2", "Draw", "X", m.draw, 0.045, key));
  out.push(makeSelection("1X2", `${awayName} Win`, "2", m.awayWin, 0.045, key));

  // Double chance
  out.push(
    makeSelection(
      "DOUBLE_CHANCE",
      `${homeName} or Draw`,
      "1X",
      m.homeWin + m.draw,
      0.05,
      key,
    ),
  );
  out.push(
    makeSelection(
      "DOUBLE_CHANCE",
      `${homeName} or ${awayName}`,
      "12",
      m.homeWin + m.awayWin,
      0.05,
      key,
    ),
  );
  out.push(
    makeSelection(
      "DOUBLE_CHANCE",
      `Draw or ${awayName}`,
      "X2",
      m.draw + m.awayWin,
      0.05,
      key,
    ),
  );

  // Over / Under 2.5
  out.push(
    makeSelection("OU25", "Over 2.5 Goals", "O2.5", m.over25, 0.045, key),
  );
  out.push(
    makeSelection("OU25", "Under 2.5 Goals", "U2.5", 1 - m.over25, 0.045, key),
  );

  // BTTS
  out.push(makeSelection("BTTS", "BTTS — Yes", "GG", m.btts, 0.05, key));
  out.push(makeSelection("BTTS", "BTTS — No", "NG", 1 - m.btts, 0.05, key));

  return out;
}

// ── Builder profiles ──────────────────────────────────────────

export type BuilderProfile = "SAFE" | "BALANCED" | "RISKY";

export const BUILDER_PROFILES: Record<
  BuilderProfile,
  {
    label: string;
    minProb: number;
    maxOdds: number;
    minOdds: number;
    target: number;
    maxLegs: number;
  }
> = {
  SAFE: {
    label: "Banker",
    minProb: 0.52,
    maxOdds: 1.6,
    minOdds: 1.05,
    target: 3.2,
    maxLegs: 6,
  },
  BALANCED: {
    label: "Balanced",
    minProb: 0.4,
    maxOdds: 2.1,
    minOdds: 1.2,
    target: 8.5,
    maxLegs: 8,
  },
  RISKY: {
    label: "Jackpot",
    minProb: 0.24,
    maxOdds: 9,
    minOdds: 1.7,
    target: 30,
    maxLegs: 10,
  },
};

// ── Booking code generator ────────────────────────────────────

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateBookingCode(length = 8): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}
