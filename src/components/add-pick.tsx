"use client";

import { Check, Plus } from "lucide-react";
import type { MatchDTO, PredictionDTO } from "@/lib/types";
import { useSlip } from "./slip-store";

type PickMeta = Pick<
  MatchDTO,
  "id" | "homeTeam" | "awayTeam" | "league" | "kickOff"
>;

export function useLegBuilder(match: PickMeta) {
  const { addLeg, hasLeg } = useSlip();
  const toggle = (p: PredictionDTO) =>
    addLeg({
      matchId: match.id,
      fixture: `${match.homeTeam} vs ${match.awayTeam}`,
      league: match.league,
      kickOff: match.kickOff,
      market: p.market,
      marketLabel: p.marketLabel,
      selection: p.selection,
      code: p.code,
      odds: p.odds,
      probability: p.probability,
      confidence: p.confidence,
      sourceMeta: p.sourceMeta,
    });
  const active = (p: PredictionDTO) =>
    hasLeg(match.id, p.market, p.code, p.sourceMeta);
  return { toggle, active };
}

export function PickButton({
  match,
  prediction,
}: {
  match: PickMeta;
  prediction: PredictionDTO;
}) {
  const { toggle, active } = useLegBuilder(match);
  const isActive = active(prediction);
  return (
    <button
      onClick={() => toggle(prediction)}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular transition-colors ${
        isActive
          ? "bg-volt text-ink"
          : "border border-line bg-ink text-white hover:border-line2"
      }`}
    >
      {isActive ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5 text-volt" />}
      {prediction.odds.toFixed(2)}
    </button>
  );
}

export function BigOddsButton({
  match,
  prediction,
  label,
}: {
  match: PickMeta;
  prediction: PredictionDTO;
  label: string;
}) {
  const { toggle, active } = useLegBuilder(match);
  const isActive = active(prediction);
  return (
    <button
      onClick={() => toggle(prediction)}
      className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
        isActive
          ? "border-volt bg-volt font-semibold text-ink"
          : "border-line bg-panel2 text-white hover:border-line2"
      }`}
    >
      <span className={`truncate text-xs ${isActive ? "text-ink/75" : "text-mute"}`}>
        {label}
      </span>
      <span className="font-mono font-semibold tabular">
        {prediction.odds.toFixed(2)}
      </span>
    </button>
  );
}
