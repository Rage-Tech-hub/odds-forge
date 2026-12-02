import { getBoard } from "@/lib/queries";
import { ensureFreshBoard, getFeedStatus } from "@/lib/sync";
import { ensureDailySpecials, getDailySpecials } from "@/lib/specials";
import { boardPremonition } from "@/lib/premonition";
import SiteHeader from "@/components/site-header";
import Board from "@/components/board";
import PromptConsole from "@/components/prompt-console";
import DailySpecials from "@/components/daily-specials";
import PremonitionBanner from "@/components/premonition-banner";
import { Activity, Layers, Target, Ticket } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await ensureFreshBoard();
  const [matches, feedStatus] = await Promise.all([
    getBoard(),
    getFeedStatus(),
  ]);
  let specials = await getDailySpecials().catch(() => []);
  if (
    specials.length === 0 &&
    matches.some((m) => m.source === "SPORTYBET")
  ) {
    // Only block on very first cold mint; refresh in background when partial
    await ensureDailySpecials().catch(() => {});
    specials = await getDailySpecials().catch(() => []);
  } else if (
    specials.length < 3 &&
    matches.some((m) => m.source === "SPORTYBET")
  ) {
    void ensureDailySpecials().catch(() => {});
  }
  const premonition = boardPremonition(matches);
  const liveFeed = matches.some((m) => m.source === "SPORTYBET");
  const totalMarkets = feedStatus.totalResearchedMarkets;
  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const stats = [
    {
      label: "Markets researched",
      value: totalMarkets > 0 ? totalMarkets.toLocaleString() : "—",
      note: "SportyBet feed",
      icon: Layers,
    },
    {
      label: "Upcoming matches",
      value: String(feedStatus.liveCount || matches.length),
      note: "Football · Basketball · Table tennis",
      icon: Activity,
    },
    {
      label: "Ready-made slips",
      value: String(specials.length),
      note: "With booking codes",
      icon: Ticket,
    },
    {
      label: "Top chance today",
      value: premonition
        ? `${Math.round(premonition.pick.probability * 100)}%`
        : "—",
      note: "Premonition of the day",
      icon: Target,
    },
  ];

  return (
    <main className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-6xl space-y-8 px-4 pt-8 pb-24 sm:space-y-10 sm:px-6 sm:pt-12">
        {/* intro + live stats */}
        <section className="space-y-6">
          <div className="max-w-2xl">
            <p className="mb-2 flex items-center gap-2 text-xs font-medium text-volt">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-volt" />
              {liveFeed ? "Live" : "Updated daily"} · {today}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-balance text-white sm:text-4xl">
              Today&apos;s games, researched and ready for your SportyBet slip.
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-mute sm:text-base">
              Describe the bet you want or copy a ready-made code below.
              Updated automatically every day.
            </p>
          </div>

          <div
            aria-label="Today at a glance"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            {stats.map((k) => (
              <div key={k.label} className="panel p-4">
                <div className="flex items-center justify-between text-xs text-mute">
                  {k.label}
                  <k.icon className="h-3.5 w-3.5" />
                </div>
                <p className="mt-3 font-mono text-2xl font-semibold tracking-tight text-white tabular">
                  {k.value}
                </p>
                <p className="mt-1 truncate text-xs text-volt">{k.note}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 1. Ask in plain English */}
        <PromptConsole />

        {/* 2. Single strongest pick */}
        {premonition && (
          <PremonitionBanner match={premonition.match} pick={premonition.pick} />
        )}

        {/* 3. Three ready-made codes */}
        <DailySpecials specials={specials} />

        {/* 4. Full match list */}
        <Board matches={matches} />
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-xs text-mute sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            Predictions are probability estimates, never guarantees. 18+ only —
            bet only what you can afford to lose.
          </p>
          <p className="shrink-0">
            Oddsforge · Kimi (Moonshot AI) · Odds via SportyBet
          </p>
        </div>
      </footer>
    </main>
  );
}
