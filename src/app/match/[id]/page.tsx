import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { getMatchDetail } from "@/lib/queries";
import { getEventCatalog } from "@/lib/catalog";
import SiteHeader from "@/components/site-header";
import MarketBrowser from "@/components/market-browser";
import MatchResearchPicks from "@/components/match-research-picks";
import { BigOddsButton } from "@/components/add-pick";
import {
  FormChips,
  KickoffStamp,
  ProbTri,
  SectionHead,
  StatRow,
} from "@/components/widgets";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const m = await getMatchDetail(id);
  if (!m) return { title: "Match not found — Oddsforge" };
  return {
    title: `${m.homeTeam} vs ${m.awayTeam} — Oddsforge`,
    description: `All SportyBet markets, research and premonition for ${m.homeTeam} vs ${m.awayTeam}.`,
  };
}

export default async function MatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const m = await getMatchDetail(id);
  if (!m) notFound();

  const catalog = await getEventCatalog(m);

  const meta = {
    id: m.id,
    homeTeam: m.homeTeam,
    awayTeam: m.awayTeam,
    league: m.league,
    kickOff: m.kickOff,
    sport: m.sport,
  };
  const fixture = `${m.homeTeam} vs ${m.awayTeam}`;

  const isFootball = m.sport === "FOOTBALL";
  const p1 = m.predictions.find((p) => p.market === "1X2" && p.code === "1");
  const px = m.predictions.find((p) => p.market === "1X2" && p.code === "X");
  const p2 = m.predictions.find((p) => p.market === "1X2" && p.code === "2");
  const wH = m.predictions.find((p) => p.market === "WINNER" && p.code === "H");
  const wA = m.predictions.find((p) => p.market === "WINNER" && p.code === "A");

  void fixture;
  const totalXg = m.modelHomeGoals + m.modelAwayGoals;
  const paragraphs = m.analysis.split("\n\n");
  const effectiveState = m.matchState || catalog.matchStatus || "";
  const inPlay =
    (!!effectiveState && !/not\s*start/i.test(effectiveState)) ||
    new Date(m.kickOff).getTime() <= Date.now();

  return (
    <main className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-4xl space-y-6 px-4 pt-8 pb-24 sm:px-6">
        <Link
          href="/#board"
          className="inline-flex items-center gap-1.5 text-xs text-mute transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All matches
        </Link>

        {/* match header */}
        <section className="panel p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mute">
            <span>
              {m.sport === "BASKETBALL"
                ? "Basketball · "
                : m.sport === "TABLE_TENNIS"
                  ? "Table Tennis · "
                  : ""}
              {m.league}
              {m.country ? ` · ${m.country}` : ""}
              {m.venue ? ` · ${m.venue}` : ""}
            </span>
            <KickoffStamp iso={m.kickOff} long />
          </div>

          <div className="mt-5 grid items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white">
                {m.homeTeam}
              </h1>
              {m.homePos > 0 && (
                <div className="mt-1 text-xs text-mute">
                  #{m.homePos} in table · {m.homePoints} pts
                </div>
              )}
              {m.homeForm && (
                <div className="mt-2">
                  <FormChips form={m.homeForm} size="sm" />
                </div>
              )}
            </div>

            <div className="text-left sm:text-center">
              <div className="text-[11px] text-mute">
                {effectiveState === "Ended"
                  ? "Final score"
                  : inPlay
                    ? `Live · ${effectiveState}`
                    : isFootball
                      ? "Likely score"
                      : "Favourite"}
              </div>
              <div className="mt-0.5 font-mono text-3xl font-semibold text-white tabular sm:text-4xl">
                {m.homeScore !== null && m.awayScore !== null
                  ? `${m.homeScore}–${m.awayScore}`
                  : m.predictedScore}
              </div>
            </div>

            <div className="sm:text-right">
              <h1 className="text-2xl font-semibold tracking-tight text-white">
                {m.awayTeam}
              </h1>
              {m.awayPos > 0 && (
                <div className="mt-1 text-xs text-mute">
                  #{m.awayPos} in table · {m.awayPoints} pts
                </div>
              )}
              {m.awayForm && (
                <div className="mt-2 flex sm:justify-end">
                  <FormChips form={m.awayForm} size="sm" />
                </div>
              )}
            </div>
          </div>

          <div className="mt-6 border-t border-line pt-5">
            {isFootball && p1 && px && p2 ? (
              <ProbTri
                home={p1.probability}
                draw={px.probability}
                away={p2.probability}
                homeShort={m.homeShort}
                awayShort={m.awayShort}
              />
            ) : wH && wA ? (
              <div>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/6">
                  <div className="bg-volt" style={{ width: `${wH.probability * 100}%` }} />
                  <div className="bg-cyanX" style={{ width: `${wA.probability * 100}%` }} />
                </div>
                <div className="mt-1.5 flex justify-between text-xs text-mute tabular">
                  <span>{m.homeTeam} {Math.round(wH.probability * 100)}%</span>
                  <span>{m.awayTeam} {Math.round(wA.probability * 100)}%</span>
                </div>
              </div>
            ) : null}

            {inPlay ? (
              <div className="mt-4 rounded-xl bg-panel2 px-4 py-2.5 text-center text-xs text-mute">
                Match has started — pre-match booking is closed
              </div>
            ) : isFootball && p1 && px && p2 ? (
              <div className="mt-4 grid grid-cols-3 gap-2">
                <BigOddsButton match={meta} prediction={p1} label="Home" />
                <BigOddsButton match={meta} prediction={px} label="Draw" />
                <BigOddsButton match={meta} prediction={p2} label="Away" />
              </div>
            ) : wH && wA ? (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <BigOddsButton match={meta} prediction={wH} label={m.homeShort} />
                <BigOddsButton match={meta} prediction={wA} label={m.awayShort} />
              </div>
            ) : null}
          </div>
        </section>

        {/* complete all-market research verdict: Premonition, Balanced, Value & every Category Winner */}
        {catalog.research && (
          <MatchResearchPicks
            match={{ ...meta, eventId: catalog.eventId }}
            research={catalog.research}
            inPlay={inPlay}
          />
        )}

        {/* complete SportyBet market browser (every group, line & outcome) */}
        <MarketBrowser
          match={meta}
          initialCatalog={catalog}
          inPlay={inPlay}
        />

        {/* plain research summary */}
        <section className="panel p-6 sm:p-7">
          <SectionHead title="Match research" />

          {isFootball && totalXg > 0 && (
            <div className="mb-5 grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-panel2 py-3 text-center">
              <div>
                <div className="text-sm font-semibold text-white tabular">
                  {m.modelHomeGoals.toFixed(1)}
                </div>
                <div className="text-[11px] text-mute">{m.homeShort} exp. goals</div>
              </div>
              <div>
                <div className="text-sm font-semibold text-white tabular">
                  {totalXg.toFixed(1)}
                </div>
                <div className="text-[11px] text-mute">Total exp. goals</div>
              </div>
              <div>
                <div className="text-sm font-semibold text-white tabular">
                  {m.modelAwayGoals.toFixed(1)}
                </div>
                <div className="text-[11px] text-mute">{m.awayShort} exp. goals</div>
              </div>
            </div>
          )}

          <div className="space-y-3 text-sm leading-relaxed text-body/90">
            {paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>

          <ul className="mt-5 flex flex-wrap gap-1.5 border-t border-line pt-4">
            {m.keyFactors.map((f) => (
              <li
                key={f}
                className="rounded-md bg-panel2 px-2.5 py-1 text-xs text-mute"
              >
                {f}
              </li>
            ))}
          </ul>
        </section>

        {(m.enriched || m.homeStats.played > 0) && (
          <section className="panel p-6 sm:p-7">
            <SectionHead title="Team comparison (this season)" />
            <StatRow label="Goals scored / game" homeVal={m.homeAttack} awayVal={m.awayAttack} max={3} />
            <StatRow label="Conceded / game" homeVal={m.homeDefense} awayVal={m.awayDefense} max={2.2} />
            <StatRow label="Clean sheets" homeVal={m.homeCleanSheets} awayVal={m.awayCleanSheets} max={10} />
            <StatRow label="Both scored %" homeVal={m.homeStats.bttsRate} awayVal={m.awayStats.bttsRate} max={100} />
            <StatRow label="Over 2.5 %" homeVal={m.homeStats.over25Rate} awayVal={m.awayStats.over25Rate} max={100} />
          </section>
        )}

        {m.h2h.length > 0 && (
          <section className="panel p-6 sm:p-7">
            <SectionHead title="Recent meetings" />
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel2">
              {m.h2h.map((h, i) => (
                <li key={i} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <div>
                    <span className="text-white">{h.fixture}</span>
                    <span className="ml-2 text-xs text-mute">{h.date}</span>
                  </div>
                  <span className="font-mono font-semibold text-white tabular">{h.score}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(m.homeInjuries.length > 0 || m.awayInjuries.length > 0) && (
          <section className="panel p-6 sm:p-7">
            <SectionHead title="Players out or doubtful" />
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { team: m.homeTeam, list: m.homeInjuries },
                { team: m.awayTeam, list: m.awayInjuries },
              ].map((t) => (
                <div key={t.team}>
                  <div className="mb-1.5 text-xs font-medium text-mute">{t.team}</div>
                  <ul className="space-y-1 text-xs text-body">
                    {t.list.map((inj) => (
                      <li key={inj} className="rounded-lg bg-panel2 px-3 py-2">
                        {inj}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
