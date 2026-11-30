import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { ensureFreshBoard } from "@/lib/sync";
import { getPerformanceStats } from "@/lib/analytics";
import SiteHeader from "@/components/site-header";
import { SectionHead } from "@/components/widgets";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Results — Oddsforge",
  description:
    "How our past picks actually turned out, checked automatically when matches finish.",
};

export default async function PerformancePage() {
  await ensureFreshBoard();
  const s = await getPerformanceStats();

  return (
    <main className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-4xl space-y-6 px-4 pt-8 pb-24 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs text-mute transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to matches
        </Link>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Past results
          </h1>
          <p className="mt-1.5 max-w-xl text-sm text-mute">
            When a match finishes, we check the real final score on SportyBet and
            mark every pick won or lost automatically — nothing is hidden or edited.
          </p>
        </div>

        {!s ? (
          <div className="panel p-10 text-center">
            <h2 className="text-base font-semibold text-white">
              Waiting for today&apos;s first matches to finish
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-mute">
              Results appear here automatically at full time, with plain win/loss
              counts for every bet type.
            </p>
            <Link
              href="/#board"
              className="mt-5 inline-block rounded-xl bg-volt px-5 py-2.5 text-sm font-semibold text-ink hover:bg-volt-dim"
            >
              See upcoming matches
            </Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                {
                  label: "Picks that won",
                  value: `${s.winRate}%`,
                  sub: `${s.hits} of ${s.settledPredictions}`,
                },
                {
                  label: "Slips that won",
                  value: s.slipWinRate === null ? "—" : `${s.slipWinRate}%`,
                  sub: `${s.slipsWon} won · ${s.slipsLost} lost`,
                },
                {
                  label: "Profit per pick",
                  value: `${s.roi >= 0 ? "+" : ""}${s.roi}%`,
                  sub: "Assuming equal stakes",
                },
                {
                  label: "Matches checked",
                  value: String(s.settledMatches),
                  sub: "Verified final scores",
                },
              ].map((c) => (
                <div key={c.label} className="panel p-4">
                  <div className="text-2xl font-semibold text-white tabular">
                    {c.value}
                  </div>
                  <div className="mt-1 text-xs font-medium text-body">{c.label}</div>
                  <div className="mt-0.5 text-xs text-mute">{c.sub}</div>
                </div>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <section className="panel p-6">
                <SectionHead
                  title="Are the percentages honest?"
                  kicker="What we predicted vs what actually happened"
                />
                <div className="space-y-3.5">
                  {s.calibration.map((b) => (
                    <div key={b.bucket}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="text-body">
                          {b.bucket} <span className="text-mute">({b.n})</span>
                        </span>
                        <span className="text-mute tabular">
                          Expected ~{b.predicted}% · Won{" "}
                          <span className="font-medium text-white">{b.actual}%</span>
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/6">
                        <div
                          className="h-full rounded-full bg-volt"
                          style={{ width: `${b.actual}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="panel p-6">
                <SectionHead
                  title="Win rate by bet type"
                  kicker="Which markets have landed most often"
                />
                <div className="space-y-3">
                  {s.byMarket.map((m) => (
                    <div key={m.label} className="flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-body">{m.label}</span>
                      <span className="shrink-0 text-mute tabular">
                        <span className="font-semibold text-white">{m.winRate}%</span> won ({m.n})
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {s.recent.length > 0 && (
              <section className="panel p-6">
                <SectionHead title="Recently finished matches" />
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel2">
                  {s.recent.map((r) => (
                    <li key={r.fixture} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-white">{r.fixture}</div>
                        <div className="text-xs text-mute">{r.league}</div>
                      </div>
                      <div className="shrink-0 text-right tabular">
                        <div className="font-mono font-semibold text-white">{r.score}</div>
                        <div className="text-xs text-mute">
                          {r.hits} of {r.total} right
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        <p className="text-xs text-mute">
          Past results never guarantee future wins. Bookmakers build a margin into
          every price, so always stake small and only what you can comfortably lose.
        </p>
      </div>
    </main>
  );
}
