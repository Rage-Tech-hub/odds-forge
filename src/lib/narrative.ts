import type { MatchModel } from "./engine";
import type { TeamDef } from "./teams";

const pct = (v: number) => `${Math.round(v * 100)}%`;

const formWords = (form: string) => {
  const w = (form.match(/W/g) ?? []).length;
  const d = (form.match(/D/g) ?? []).length;
  const l = (form.match(/L/g) ?? []).length;
  return `W${w} D${d} L${l}`;
};

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/** Build the written research report for a fixture (paragraphs). */
export function buildAnalysis(
  home: TeamDef,
  away: TeamDef,
  model: MatchModel,
  storyline: string,
): string[] {
  const posGap = home.pos - away.pos;

  const p1 = `${storyline} ${home.name} sit ${ordinal(home.pos)} on ${home.pts} points (${formWords(home.form)} across their last five), while ${away.name} travel ${ordinal(away.pos)} with ${away.pts} points (${formWords(away.form)} in the same span). ${home.name} are producing ${home.xg.toFixed(1)} xG per game against a defence conceding ${away.defense.toFixed(1)} goals per outing — a structural mismatch ${posGap <= 0 ? "that leans toward the hosts" : "the visitors will try to negate with a low block"}.`;

  const total = model.expectedHomeGoals + model.expectedAwayGoals;
  const goalRead =
    total >= 3.1
      ? "The goal expectancy is elevated — a high-tempo, end-to-end profile where the Over and BTTS markets carry genuine value."
      : total <= 2.3
        ? "The expectancy curve is flat — a tactical, attrition-heavy profile where the Under and clean-sheet adjacent markets make more appeal."
        : "Expectancy sits in the league-average band — the game state after the opener will dictate total-goals value.";

  const p2 = `The Poisson model projects ${model.expectedHomeGoals.toFixed(2)} – ${model.expectedAwayGoals.toFixed(2)} expected goals in ${home.name}'s favour, pricing the home win at ${pct(model.homeWin)}, the draw at ${pct(model.draw)} and the away win at ${pct(model.awayWin)}. The most probable scoreline is ${model.predictedScore} (${pct(model.mostLikelyScores[0].probability)}). Both-teams-to-score lands in ${pct(model.btts)} of simulations, with Over 2.5 goals at ${pct(model.over25)}. ${goalRead}`;

  return [p1, p2];
}

/** Market-first analysis for fixtures synced from the live feed. */
export function buildMarketAnalysis(opts: {
  home: string;
  away: string;
  league: string;
  kickoff: Date;
  odds: { home: number; draw: number; away: number; over?: number; btts?: number };
  lambdaH: number;
  lambdaA: number;
  homeWin: number;
  draw: number;
  awayWin: number;
  over25: number;
  btts: number;
  predictedScore: string;
  fitQuality: number;
  enriched: boolean;
}): string[] {
  const fav =
    opts.homeWin >= opts.awayWin
      ? { name: opts.home, p: opts.homeWin, o: opts.odds.home }
      : { name: opts.away, p: opts.awayWin, o: opts.odds.away };

  const p1 = `The book makes ${fav.name} the ${Math.round(fav.p * 100)}% favourite at ${fav.o.toFixed(2)}, with the draw holding at ${opts.odds.draw.toFixed(2)} (${Math.round(opts.draw * 100)}% fair). Once the margin is stripped and a Poisson matrix is fitted to the prices, the reverse-engineered expectancy lands on ${opts.lambdaH.toFixed(2)} – ${opts.lambdaA.toFixed(2)} goals in ${opts.home}'s favour${opts.enriched ? ", and the curve is re-weighted against our curated team ratings for a final blended projection" : ""}.`;

  const total = opts.lambdaH + opts.lambdaA;
  const tempo =
    total >= 3.0
      ? "a high-tempo profile where the totals markets deserve respect"
      : total >= 2.35
        ? "a league-average goal curve — game state after the opener decides totals value"
        : "a low-event, tactical profile where the Under and draw-lean prices tighten";

  const p2 = `The most probable scoreline is ${opts.predictedScore}. Over 2.5 goals simulates at ${Math.round(opts.over25 * 100)}%${opts.odds.over ? ` (priced ${opts.odds.over.toFixed(2)})` : ""}, and both teams scoring lands ${Math.round(opts.btts * 100)}% of the time${opts.odds.btts ? ` (priced ${opts.odds.btts.toFixed(2)})` : ""} — ${tempo}. Market-fit confidence is ${Math.round(opts.fitQuality * 100)}%, meaning the model curve hugs the live price board ${opts.fitQuality > 0.9 ? "tightly" : "with visible disagreement — potential edge territory"}.`;

  return [p1, p2];
}

/** Factors for synced fixtures (market-driven). */
export function buildMarketFactors(opts: {
  home: string;
  away: string;
  lambdaH: number;
  lambdaA: number;
  homeWin: number;
  awayWin: number;
  over25: number;
  btts: number;
  predictedScore: string;
  enriched: boolean;
}): string[] {
  const fav =
    opts.homeWin >= opts.awayWin ? opts.home : opts.away;
  const favP = Math.max(opts.homeWin, opts.awayWin);
  const out = [
    `${fav} favoured at ${Math.round(favP * 100)}%`,
    `Goal expectancy ${(opts.lambdaH + opts.lambdaA).toFixed(2)} total xG`,
    `Most likely score: ${opts.predictedScore}`,
    `Over 2.5 lands ${Math.round(opts.over25 * 100)}% of sims`,
    `BTTS ${Math.round(opts.btts * 100)}% · ${opts.btts >= 0.55 ? "both attacks live" : "defences hold the edge"}`,
  ];
  if (opts.enriched) out.push("Blended with curated team ratings");
  else out.push("Prices reverse-engineered from the live feed");
  return out;
}

/** Two-way (basketball / table tennis) market-first analysis. */
export function buildTwoWayAnalysis(opts: {
  home: string;
  away: string;
  sportLabel: string; // "basketball" | "table tennis"
  pHome: number;
  pAway: number;
  oddsHome: number;
  oddsAway: number;
  totalLine: number | null;
  pOver: number | null;
  overOdds?: number;
}): string[] {
  const fav =
    opts.pHome >= opts.pAway
      ? { name: opts.home, p: opts.pHome, o: opts.oddsHome }
      : { name: opts.away, p: opts.pAway, o: opts.oddsAway };
  const dog = fav.name === opts.home ? opts.away : opts.home;

  const p1 = `No draw to hide behind — this ${opts.sportLabel} market is winner-takes-all. With the overround stripped out, the book's own prices read ${fav.name} at ${Math.round(fav.p * 100)}% (${fav.o.toFixed(2)}) against ${Math.round((1 - fav.p) * 100)}% for ${dog}. Two-way markets are the tightest-priced products on any board, so the model treats the de-vigorished price as the truest available signal and layers confidence scoring on top.`;

  const p2 =
    opts.totalLine !== null && opts.pOver !== null
      ? `The main totals line sits at ${opts.totalLine} points — the over carries a ${Math.round(opts.pOver * 100)}% fair chance${opts.overOdds ? ` (priced ${opts.overOdds.toFixed(2)})` : ""}. ${opts.pOver >= 0.55 ? "The market expects a high-scoring contest; the points line leans over." : opts.pOver <= 0.45 ? "The market expects a grind — the under holds the fair edge of the line." : "The line is priced close to a coin flip; discipline says leave totals alone unless the edge widens."}`
      : `No totals line is priced on this fixture yet, so the play stays on the winner market. ${fav.p >= 0.7 ? "The favourite is heavily backed — double-chance style hedging does not exist here, so sizing matters more than selection." : "With both sides live, the winner market is the only disciplined angle."}`;

  return [p1, p2];
}

/** Factors for two-way fixtures. */
export function buildTwoWayFactors(opts: {
  home: string;
  away: string;
  sportLabel: string;
  pHome: number;
  pAway: number;
  totalLine: number | null;
}): string[] {
  const fav = opts.pHome >= opts.pAway ? opts.home : opts.away;
  const favP = Math.max(opts.pHome, opts.pAway);
  const out = [
    `${fav} favoured at ${Math.round(favP * 100)}%`,
    `Two-way market — no draw safety net`,
    opts.sportLabel === "basketball" ? "Prices include overtime" : "Best-of sets winner market",
  ];
  if (opts.totalLine !== null)
    out.push(`Main totals line: ${opts.totalLine} points`);
  out.push("Probabilities de-vigorished from live prices");
  return out;
}

/** Compact key-factor chips for quick scanning. */
export function buildFactors(
  home: TeamDef,
  away: TeamDef,
  model: MatchModel,
): string[] {
  const factors: string[] = [];
  factors.push(
    `${home.name}: ${formWords(home.form)} last five · ${ordinal(home.pos)}`,
  );
  factors.push(`${away.name}: ${formWords(away.form)} last five · ${ordinal(away.pos)}`);
  factors.push(
    `Home attack ${home.attack.toFixed(1)} gpg vs away defence ${away.defense.toFixed(1)}`,
  );
  factors.push(`xG battle: ${home.xg.toFixed(1)} vs ${away.xg.toFixed(1)}`);
  if (home.cleanSheets + away.cleanSheets >= 12)
    factors.push(`${home.cleanSheets + away.cleanSheets} combined clean sheets this season`);
  if (home.btts >= 60 || away.btts >= 60)
    factors.push(`BTTS hits in ${Math.max(home.btts, away.btts)}% of ${Math.max(home.btts, away.btts) === home.btts ? home.name : away.name} games`);
  factors.push(`Most likely score: ${model.predictedScore}`);
  const injuries = home.injuries.length + away.injuries.length;
  factors.push(`${injuries} flagged absentees across both camps`);
  return factors;
}
