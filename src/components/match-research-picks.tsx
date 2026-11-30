"use client";

import { Check, Plus } from "lucide-react";
import type {
  CachedResearchSummary,
  ResearchedPick,
  SourceMeta,
} from "@/lib/types";
import { useSlip } from "./slip-store";

type MatchInfo = {
  id: string;
  eventId: string | null;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickOff: string;
  sport: string;
};

const SPORT_ID_MAP: Record<string, string> = {
  FOOTBALL: "sr:sport:1",
  BASKETBALL: "sr:sport:2",
  TABLE_TENNIS: "sr:sport:20",
};

export default function MatchResearchPicks({
  match,
  research,
  inPlay,
}: {
  match: MatchInfo;
  research: CachedResearchSummary;
  inPlay: boolean;
}) {
  const { addLeg, hasLeg } = useSlip();
  const fixture = `${match.homeTeam} vs ${match.awayTeam}`;
  const sportId = SPORT_ID_MAP[match.sport] ?? "sr:sport:1";
  const kickOffMs = new Date(match.kickOff).getTime();

  const metaOf = (p: ResearchedPick): SourceMeta => ({
    eventId: match.eventId ?? "",
    marketId: p.marketId,
    specifier: p.specifier,
    outcomeId: p.outcomeId,
    sportId,
    startTime: kickOffMs,
  });

  const isPicked = (p: ResearchedPick) =>
    hasLeg(
      match.id,
      `SB_${p.marketId}`,
      `${p.marketId}:${p.specifier}:${p.outcomeId}`,
      metaOf(p),
    );

  const toggle = (p: ResearchedPick) => {
    if (inPlay) return;
    addLeg({
      matchId: match.id,
      fixture,
      league: match.league,
      kickOff: match.kickOff,
      market: `SB_${p.marketId}`,
      marketLabel: p.marketLabel,
      selection: p.selection,
      code: `${p.marketId}:${p.specifier}:${p.outcomeId}`,
      odds: p.odds,
      probability: p.probability,
      confidence: p.confidence,
      reason: p.reason,
      sourceMeta: metaOf(p),
    });
  };

  const headlineCards: { tag: string; accent: string; pick: ResearchedPick }[] = [];
  if (research.premonition) {
    headlineCards.push({
      tag: "Premonition · Safest overall",
      accent: "text-volt",
      pick: research.premonition,
    });
  }
  if (research.bestBalanced) {
    headlineCards.push({
      tag: "Best balanced pick",
      accent: "text-cyanX",
      pick: research.bestBalanced,
    });
  }
  if (research.bestValue) {
    headlineCards.push({
      tag: "Strongest value edge",
      accent: "text-gold",
      pick: research.bestValue,
    });
  }

  return (
    <section className="panel p-5 sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-white">
            Best picks across all {research.researchedMarkets.toLocaleString()}{" "}
            markets
          </h2>
          <p className="mt-0.5 text-xs text-mute">
            Every option checked ({research.researchedOutcomes.toLocaleString()}{" "}
            outcomes
            {research.valueOutcomes > 0
              ? ` · ${research.valueOutcomes} positive-value edges found`
              : ""}
            )
          </p>
        </div>
      </div>

      {/* Model projections strip */}
      {research.metrics.length > 0 && (
        <div
          className={`mt-4 grid gap-2 rounded-xl border border-line bg-panel2 p-3.5 ${
            research.metrics.length >= 4
              ? "grid-cols-2 sm:grid-cols-4"
              : "grid-cols-2 sm:grid-cols-3"
          }`}
        >
          {research.metrics.slice(0, 4).map((mt) => (
            <div key={mt.label}>
              <div className="text-[11px] text-mute">{mt.label}</div>
              <div className="mt-0.5 text-sm font-semibold text-white tabular">
                {mt.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Top overall picks across the entire catalog */}
      {headlineCards.length > 0 && (
        <div
          className={`mt-4 grid gap-2.5 ${
            headlineCards.length === 3
              ? "md:grid-cols-3"
              : headlineCards.length === 2
                ? "md:grid-cols-2"
                : "grid-cols-1"
          }`}
        >
          {headlineCards.map(({ tag, accent, pick }) => {
            const active = isPicked(pick);
            return (
              <div
                key={tag}
                className="flex flex-col justify-between rounded-xl border border-line bg-ink p-4"
              >
                <div>
                  <div className={`text-[11px] font-medium ${accent}`}>
                    {tag}
                  </div>
                  <div className="mt-1 text-[15px] font-semibold text-white">
                    {pick.selection}
                  </div>
                  <div className="mt-0.5 text-xs text-mute">
                    {pick.marketLabel} · {pick.group}
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-mute/90">
                    {pick.reason}
                  </p>
                </div>

                <div className="mt-3.5 flex items-center justify-between border-t border-line pt-3">
                  <span className="text-xs font-medium text-white tabular">
                    {Math.round(pick.probability * 100)}% chance
                  </span>
                  {!inPlay && (
                    <button
                      type="button"
                      onClick={() => toggle(pick)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular transition-colors ${
                        active
                          ? "bg-volt text-ink"
                          : "border border-line bg-panel2 text-white hover:border-line2"
                      }`}
                    >
                      {active ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Plus className="h-3.5 w-3.5 text-volt" />
                      )}
                      {pick.odds.toFixed(2)}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* #1 researched pick inside every SportyBet category tab */}
      {research.categoryWinners.length > 1 && (
        <div className="mt-5">
          <div className="mb-2 text-xs font-medium text-mute">
            Top researched pick in each market category
          </div>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel2">
            {research.categoryWinners.map((pk) => {
              const active = isPicked(pk);
              return (
                <li
                  key={pk.group}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="w-20 shrink-0 font-medium text-mute">
                        {pk.group}
                      </span>
                      <span className="font-medium text-white">
                        {pk.selection}
                      </span>
                      <span className="truncate text-mute">
                        · {pk.marketLabel}
                      </span>
                      {pk.isValue && (
                        <span className="rounded bg-gold/12 px-1.5 py-0.5 text-[10px] font-medium text-gold">
                          +{Math.round(pk.ev * 100)}% value
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5 tabular">
                    <span className="hidden text-xs text-mute sm:inline">
                      {Math.round(pk.probability * 100)}%
                    </span>
                    {!inPlay && (
                      <button
                        type="button"
                        onClick={() => toggle(pk)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                          active
                            ? "bg-volt text-ink"
                            : "border border-line bg-ink text-white hover:border-line2"
                        }`}
                      >
                        {active ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Plus className="h-3 w-3 text-volt" />
                        )}
                        {pk.odds.toFixed(2)}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
