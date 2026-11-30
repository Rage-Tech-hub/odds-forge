// ─────────────────────────────────────────────────────────────
// Dummy-proof language: turns bet-speak into plain sentences a
// first-time bettor can understand across EVERY SportyBet market.
// ─────────────────────────────────────────────────────────────

import type { LegDTO } from "./types";

const scoreWithDash = (s?: string | null) => (s ? s.replace(":", "–") : null);

/** What the pick needed to happen, in plain English. */
export function plainPick(leg: {
  market: string;
  marketLabel?: string;
  code: string;
  selection: string;
  fixture: string;
}): string {
  const [home, away] = leg.fixture.split(" vs ");
  const sel = leg.selection;
  const lbl = (leg.marketLabel ?? "").toLowerCase();

  switch (leg.market) {
    case "1X2":
      if (leg.code === "1") return `You needed ${home ?? "the home team"} to win`;
      if (leg.code === "2") return `You needed ${away ?? "the away team"} to win`;
      return `You needed the match to end in a draw`;
    case "DOUBLE_CHANCE":
      if (leg.code === "1X") return `You were safe unless ${away ?? "the away team"} won`;
      if (leg.code === "X2") return `You were safe unless ${home ?? "the home team"} won`;
      return `You were safe as long as it did not end in a draw`;
    case "DNB":
      return `You needed ${sel.replace(/\s*\((DNB|draw refunds)\)$/i, "")} to win (a draw refunds your stake)`;
    case "OU05":
      return leg.code === "O0.5"
        ? `You needed at least 1 goal in the match`
        : `You needed a 0–0 draw`;
    case "OU15":
      return leg.code === "O1.5"
        ? `You needed at least 2 goals in the match`
        : `You needed 0 or 1 goal in the match`;
    case "OU25":
      return leg.code === "O2.5"
        ? `You needed at least 3 goals in the match`
        : `You needed 2 goals or fewer in the match`;
    case "OU35":
      return leg.code === "O3.5"
        ? `You needed at least 4 goals in the match`
        : `You needed 3 goals or fewer in the match`;
    case "OU45":
      return leg.code === "O4.5"
        ? `You needed at least 5 goals in the match`
        : `You needed 4 goals or fewer in the match`;
    case "BTTS":
      return leg.code === "GG"
        ? `You needed both teams to score at least once`
        : `You needed at least one team not to score`;
    case "ODD_EVEN":
      return /^odd/i.test(sel)
        ? `You needed the final total to be an odd number (1, 3, 5…)`
        : `You needed the final total to be an even number (0, 2, 4…)`;
    case "CORNERS_OU":
      return `You needed total match corners to finish ${sel.toLowerCase()}`;
    case "BOOKINGS_OU":
      return `You needed total cards shown to finish ${sel.toLowerCase()}`;
    case "HT_1X2":
      return `You needed ${sel} at half-time`;
    case "HT_OU":
      return `You needed 1st-half goals to finish ${sel.toLowerCase()}`;
    case "HTFT":
      return `You needed half-time / full-time result: ${sel}`;
    case "COMBO_OUGG":
      return `You needed ${sel.replace("Yes", "both teams score").replace("No", "not both score")}`;
    case "HANDICAP":
    case "ASIAN_HCP":
    case "SPREAD":
    case "TT_HCP":
    case "HT_SPREAD":
    case "Q1_SPREAD":
    case "G1_HCP":
      return `You needed ${sel.replace(/^Home\b/, home ?? "Home").replace(/^Away\b/, away ?? "Away")} after applying the handicap`;
    case "HOME_OU":
    case "HOME_TOTALS":
      return `You needed ${home ?? "home"} to score ${sel.toLowerCase()}`;
    case "AWAY_OU":
    case "AWAY_TOTALS":
      return `You needed ${away ?? "away"} to score ${sel.toLowerCase()}`;
    case "WINNER":
      return `You needed ${sel.replace(/ Win$/, "")} to win the match`;
    case "G1_WINNER":
      return `You needed ${sel.replace(/ Win$/, "")} to win the 1st game`;
    case "Q1_1X2":
      return `You needed ${sel} in the 1st quarter`;
    case "TOTALS":
    case "TT_TOTALS":
    case "HT_TOTALS":
    case "Q1_TOTALS":
    case "G1_TOTALS":
      return `You needed total points to finish ${sel.toLowerCase()}`;
    case "TT_CS":
      return `You needed an exact game score of ${sel}`;
    default: {
      if (lbl.includes("2up")) return `You needed ${sel} to win or lead by 2 goals at any point`;
      if (lbl.includes("1up")) return `You needed ${sel} to win or lead by 1 goal at any point`;
      if (lbl.includes("clean sheet"))
        return sel === "Yes"
          ? `You needed a clean sheet (${leg.marketLabel})`
          : `You needed the opposing side to score (${leg.marketLabel})`;
      if (lbl.includes("win to nil"))
        return sel === "Yes"
          ? `You needed a win without conceding (${leg.marketLabel})`
          : `You needed that side not to win to nil`;
      if (lbl.includes("corner")) return `You needed corners: ${sel}`;
      if (lbl.includes("booking") || lbl.includes("card")) return `You needed cards: ${sel}`;
      if (lbl.includes("goalscorer")) return `You needed ${sel} to score`;
      return leg.marketLabel ? `${leg.marketLabel}: ${sel}` : `Pick: ${sel}`;
    }
  }
}

/** Full plain sentence once a leg is settled. */
export function plainLegResult(leg: LegDTO): string | null {
  if (!leg.settled) return null;
  const score = scoreWithDash(leg.finalScore);
  const need = plainPick(leg);
  if (!score) return need;
  if (leg.hit === null)
    return `${need}. Final score ${score} — refunded, so your stake comes back.`;
  if (leg.hit) return `${need}. Final score ${score} — won.`;
  return `${need}. Final score ${score} — missed.`;
}

/** One-line plain verdict for a whole slip. */
export function plainSlipVerdict(status: string, legs: LegDTO[]): string {
  const graded = legs.filter((l) => l.settled);
  const won = graded.filter((l) => l.hit === true).length;
  const voided = graded.filter((l) => l.hit === null).length;
  if (status === "WON")
    return voided > 0
      ? `Your slip won — every live pick landed (${voided} refunded).`
      : "Your slip won — every single pick landed.";
  if (status === "LOST")
    return `${won} of ${legs.length} pick${legs.length === 1 ? "" : "s"} landed — one miss is enough to lose an accumulator.`;
  if (graded.length > 0)
    return `${won} of ${graded.length} finished picks won so far — waiting on the remaining matches.`;
  return "Waiting for these matches to play.";
}
