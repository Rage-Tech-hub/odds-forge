// ─────────────────────────────────────────────────────────────
// Premonition: the single highest-probability worthwhile outcome
// chosen across ALL deeply researched SportyBet markets on a match
// (and across the entire board for Premonition of the Day).
// ─────────────────────────────────────────────────────────────

import type { MatchDTO, PredictionDTO } from "./types";

/** Per match: highest-probability worthwhile pick across all researched markets. */
export function premonitionOf(preds: PredictionDTO[]): PredictionDTO | null {
  const c = preds.filter(
    (p) => p.odds >= 1.15 && p.odds <= 1.95 && p.probability >= 0.55,
  );
  if (c.length > 0) {
    return c.reduce((a, b) => {
      // Score blends win probability with expected value so sharper lines win ties
      const sa = a.probability + Math.max(-0.08, a.probability * a.odds - 1) * 0.3;
      const sb = b.probability + Math.max(-0.08, b.probability * b.odds - 1) * 0.3;
      return sb > sa ? b : a;
    });
  }
  const fallback = preds.filter((p) => p.odds >= 1.12 && p.probability >= 0.45);
  if (fallback.length === 0) return null;
  return fallback.reduce((a, b) => (b.probability > a.probability ? b : a));
}

/** Across the whole board: the single strongest pre-match pick across ALL markets. */
export function boardPremonition(
  matches: MatchDTO[],
): { match: MatchDTO; pick: PredictionDTO } | null {
  const minKickOff = Date.now() + 12 * 60_000;
  let best: { match: MatchDTO; pick: PredictionDTO; score: number } | null = null;

  for (const m of matches) {
    if (m.settled) continue;
    if (m.matchState && !/^not\s*start$/i.test(m.matchState)) continue;
    if (new Date(m.kickOff).getTime() <= minKickOff) continue;

    for (const p of m.predictions) {
      if (m.source === "SPORTYBET" && !p.sourceMeta?.eventId) continue;
      if (p.odds < 1.16 || p.odds > 1.85 || p.probability < 0.6) continue;
      const ev = p.probability * p.odds - 1;
      const score = p.probability + Math.max(-0.06, Math.min(0.12, ev)) * 0.35;
      if (!best || score > best.score) {
        best = { match: m, pick: p, score };
      }
    }
  }
  return best ? { match: best.match, pick: best.pick } : null;
}
