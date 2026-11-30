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
  const explain = plainPick({
    market: pick.market,
    code: pick.code,
    selection: pick.selection,
    fixture,
  })
    .replace(/^You needed /i, "Wins if ")
    .replace(/^You were safe /i, "Wins ");

  return (
    <section className="panel p-5 sm:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-volt">
            <span>Premonition of the day</span>
            <span className="text-mute">· Most likely outcome on today&apos;s list</span>
          </div>
          <Link
            href={`/match/${match.id}`}
            className="mt-1.5 block text-lg font-semibold tracking-tight text-white transition-colors hover:text-volt sm:text-xl"
          >
            {pick.selection}
          </Link>
          <p className="mt-0.5 text-sm text-mute">
            {fixture} · {match.league} · <KickoffStamp iso={match.kickOff} />
          </p>
          <p className="mt-1 text-xs text-mute/90">{explain}.</p>
        </div>

        <div className="flex shrink-0 items-center gap-4 sm:gap-5">
          <div className="text-left sm:text-right">
            <div className="text-2xl font-semibold text-white tabular sm:text-3xl">
              {Math.round(pick.probability * 100)}%
            </div>
            <div className="text-xs text-mute">chance to win</div>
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
