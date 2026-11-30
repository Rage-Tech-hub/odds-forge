import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { MatchDTO, PredictionDTO } from "@/lib/types";
import { plainPick } from "@/lib/plain";
import { PickButton } from "./add-pick";
import { KickoffStamp } from "./widgets";

export default function PremonitionBanner({
  match,
  pick,
}: {
  match: MatchDTO;
  pick: PredictionDTO;
}) {
  const fixture = `${match.homeTeam} vs ${match.awayTeam}`;
  const chance = Math.round(pick.probability * 100);
  const explain = plainPick({
    market: pick.market,
    code: pick.code,
    selection: pick.selection,
    fixture,
  })
    .replace(/^You needed /i, "Wins if ")
    .replace(/^You were safe /i, "Wins ");

  return (
    <section className="panel relative overflow-hidden p-5 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-volt to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-volt/10 blur-3xl"
      />

      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-volt">
            <span className="h-1.5 w-1.5 rounded-full bg-volt" />
            <span>Premonition of the day</span>
            <span className="text-mute">· Most likely outcome on today&apos;s list</span>
          </div>
          <Link
            href={`/match/${match.id}`}
            className="mt-2 block text-xl font-semibold tracking-tight text-white transition-colors hover:text-volt sm:text-2xl"
          >
            {pick.selection}
          </Link>
          <p className="mt-1 text-sm text-mute">
            {fixture} · {match.league} · <KickoffStamp iso={match.kickOff} />
          </p>
          <p className="mt-1 text-xs text-mute/90">{explain}.</p>
        </div>

        <div className="flex shrink-0 flex-col gap-4 sm:items-end">
          <div className="w-full sm:w-44">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-3xl font-semibold text-white tabular">
                {chance}%
              </span>
              <span className="text-xs text-mute">chance to win</span>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"
              role="progressbar"
              aria-valuenow={chance}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Chance to win"
            >
              <div
                className="h-full rounded-full bg-volt"
                style={{ width: `${chance}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <PickButton
              match={{
                id: match.id,
                homeTeam: match.homeTeam,
                awayTeam: match.awayTeam,
                league: match.league,
                kickOff: match.kickOff,
              }}
              prediction={pick}
            />
            <Link
              href={`/match/${match.id}`}
              className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs text-mute transition-colors hover:border-line2 hover:text-white"
            >
              Details <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
