"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Plus } from "lucide-react";
import type { MatchDTO, PredictionDTO } from "@/lib/types";
import { premonitionOf } from "@/lib/premonition";
import { useSlip } from "./slip-store";
import { KickoffStamp, ValueTag } from "./widgets";

const SPORT_LABEL: Record<string, string> = {
  BASKETBALL: "Basketball",
  TABLE_TENNIS: "Table Tennis",
};

function shortSelectionLabel(p: PredictionDTO, match: MatchDTO): string {
  if (p.market === "1X2") {
    if (p.code === "1") return "Home";
    if (p.code === "X") return "Draw";
    if (p.code === "2") return "Away";
  }
  if (p.market === "WINNER" || p.market === "G1_WINNER") {
    if (p.selection.startsWith(match.homeTeam)) return match.homeShort;
    if (p.selection.startsWith(match.awayTeam)) return match.awayShort;
  }
  if (p.market === "DOUBLE_CHANCE") return p.code;
  if (p.market === "DNB") {
    return p.code === "DH" ? `${match.homeShort} (DNB)` : `${match.awayShort} (DNB)`;
  }
  if (p.market === "BTTS") return p.code === "GG" ? "Yes (GG)" : "No (NG)";
  return p.selection
    .replace(/ Goals$/i, "")
    .replace(/ Points$/i, "")
    .replace(match.homeTeam, match.homeShort)
    .replace(match.awayTeam, match.awayShort);
}

export default function MatchCard({
  match,
  displayMarkets = ["1X2", "WINNER"],
  displayLabel = "Main",
}: {
  match: MatchDTO;
  displayMarkets?: string[];
  displayLabel?: string;
}) {
  const { addLeg, hasLeg } = useSlip();

  const p1 = match.predictions.find((p) => p.market === "1X2" && p.code === "1");
  const p2 = match.predictions.find((p) => p.market === "1X2" && p.code === "2");
  const wH = match.predictions.find((p) => p.market === "WINNER" && p.code === "H");
  const wA = match.predictions.find((p) => p.market === "WINNER" && p.code === "A");

  // Find predictions for the selected quick market (first matching code in displayMarkets)
  const chosenMarketCode = displayMarkets.find((mc) =>
    match.predictions.some((p) => p.market === mc),
  );
  const shownPreds = chosenMarketCode
    ? match.predictions.filter((p) => p.market === chosenMarketCode).slice(0, 4)
    : [];
  const isDefaultMain =
    chosenMarketCode === "1X2" || chosenMarketCode === "WINNER";

  const pick = premonitionOf(match.predictions);
  const hasValue = match.predictions.some((p) => p.isValue);

  const [pastKickoff, setPastKickoff] = useState(false);
  useEffect(() => {
    const check = () =>
      setPastKickoff(new Date(match.kickOff).getTime() <= Date.now());
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, [match.kickOff]);

  const state = match.matchState ?? "";
  const isEnded = match.settled || /^ended$/i.test(state);
  const isLive =
    !isEnded &&
    (/^(H1|HT|H2|ET|PEN|LIVE|1st|2nd|3rd|4th|Q[1-4]|Set)/i.test(state) ||
      pastKickoff);
  const started = isLive || isEnded;

  const marketCount =
    match.researchedMarkets > 0
      ? match.researchedMarkets
      : match.totalMarketSize > 0
        ? match.totalMarketSize
        : new Set(match.predictions.map((p) => p.market)).size;

  const toLeg = (p: PredictionDTO) => ({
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

  const OddsBtn = ({ p }: { p: PredictionDTO }) => {
    const active = hasLeg(match.id, p.market, p.code, p.sourceMeta);
    return (
      <button
        onClick={() => addLeg(toLeg(p))}
        className={`flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
          active
            ? "border-volt bg-volt font-semibold text-ink"
            : "border-line bg-panel2 text-body hover:border-line2"
        }`}
      >
        <span className={`truncate ${active ? "text-ink/75" : "text-mute"}`}>
          {shortSelectionLabel(p, match)}
        </span>
        <span className="shrink-0 font-mono font-semibold tabular">
          {p.odds.toFixed(2)}
        </span>
      </button>
    );
  };

  const pickSelected = pick
    ? hasLeg(match.id, pick.market, pick.code, pick.sourceMeta)
    : false;

  return (
    <article className="panel flex flex-col p-4 transition-colors hover:border-line2 sm:p-5">
      {/* meta row */}
      <div className="flex items-center justify-between gap-2 text-xs text-mute">
        <div className="flex min-w-0 items-center gap-1.5">
          {SPORT_LABEL[match.sport] && (
            <>
              <span className="shrink-0 text-cyanX">{SPORT_LABEL[match.sport]}</span>
              <span>·</span>
            </>
          )}
          <span className="truncate">{match.league}</span>
          {hasValue && <ValueTag />}
        </div>
        {isLive ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-alert">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-alert" />
            {state && !/^not\s*start$/i.test(state) ? `Live · ${state}` : "In play"}
          </span>
        ) : isEnded ? (
          <span className="shrink-0 text-mute">Finished</span>
        ) : (
          <KickoffStamp iso={match.kickOff} />
        )}
      </div>

      {/* teams */}
      <Link href={`/match/${match.id}`} className="group mt-3 block">
        <div className="flex items-center justify-between gap-3">
          <span className="truncate text-[15px] font-semibold text-white group-hover:text-volt">
            {match.homeTeam}
          </span>
          {started && match.homeScore !== null ? (
            <span className="font-mono text-base font-semibold text-white tabular">
              {match.homeScore}
            </span>
          ) : (p1 ?? wH) ? (
            <span className="text-xs text-mute tabular">
              {Math.round((p1 ?? wH)!.probability * 100)}%
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <span className="truncate text-[15px] font-semibold text-white group-hover:text-volt">
            {match.awayTeam}
          </span>
          {started && match.awayScore !== null ? (
            <span className="font-mono text-base font-semibold text-white tabular">
              {match.awayScore}
            </span>
          ) : (p2 ?? wA) ? (
            <span className="text-xs text-mute tabular">
              {Math.round((p2 ?? wA)!.probability * 100)}%
            </span>
          ) : null}
        </div>
      </Link>

      {/* active quick market buttons */}
      {started ? (
        <div className="mt-3.5 rounded-lg bg-panel2 px-3 py-2 text-center text-xs text-mute">
          {isEnded ? "Match finished" : "In progress — pre-match betting closed"}
        </div>
      ) : shownPreds.length > 0 ? (
        <div className="mt-3.5">
          {!isDefaultMain && (
            <div className="mb-1 text-[11px] text-mute">
              {shownPreds[0].marketLabel}
            </div>
          )}
          <div
            className={`grid gap-1.5 ${
              shownPreds.length === 3
                ? "grid-cols-3"
                : "grid-cols-2"
            }`}
          >
            {shownPreds.map((p) => (
              <OddsBtn key={p.id} p={p} />
            ))}
          </div>
        </div>
      ) : (
        <Link
          href={`/match/${match.id}#markets`}
          className="mt-3.5 block rounded-lg border border-dashed border-line px-3 py-2 text-center text-xs text-mute transition-colors hover:border-line2 hover:text-white"
        >
          {displayLabel} not listed inline — open all {marketCount} markets →
        </Link>
      )}

      {/* premonition + all SportyBet markets link */}
      <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-line pt-3">
        {pick && !started ? (
          <button
            onClick={() => addLeg(toLeg(pick))}
            className="flex min-w-0 items-center gap-2 text-left text-xs transition-opacity hover:opacity-85"
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${
                pickSelected
                  ? "bg-volt text-ink"
                  : "border border-line bg-panel2 text-volt"
              }`}
            >
              {pickSelected ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
            </span>
            <span className="min-w-0 truncate">
              <span className="text-mute">Premonition: </span>
              <span className="font-medium text-white">{pick.selection}</span>
              <span className="ml-1.5 text-volt tabular">
                {Math.round(pick.probability * 100)}%
              </span>
              <span className="ml-1 font-mono text-mute tabular">
                ({pick.odds.toFixed(2)})
              </span>
            </span>
          </button>
        ) : (
          <span className="text-xs text-mute">Full analysis inside</span>
        )}

        <Link
          href={`/match/${match.id}#markets`}
          className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-mute transition-colors hover:text-white tabular"
        >
          All {marketCount} markets
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </article>
  );
}
