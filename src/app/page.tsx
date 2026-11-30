import { getBoard } from "@/lib/queries";
import { ensureFreshBoard, getFeedStatus } from "@/lib/sync";
import { ensureDailySpecials, getDailySpecials } from "@/lib/specials";
import { boardPremonition } from "@/lib/premonition";
import SiteHeader from "@/components/site-header";
import Board from "@/components/board";
import PromptConsole from "@/components/prompt-console";
import DailySpecials from "@/components/daily-specials";
import PremonitionBanner from "@/components/premonition-banner";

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

  return (
    <main className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-5xl space-y-10 px-4 pt-10 pb-24 sm:space-y-12 sm:px-6 sm:pt-14">
        {/* simple, clear intro */}
        <section className="max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Today&apos;s games, researched and ready for your SportyBet slip.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-mute sm:text-base">
            {totalMarkets > 0
              ? `${totalMarkets.toLocaleString()} live SportyBet markets researched across ${feedStatus.liveCount} upcoming football, basketball and table tennis matches — updated automatically every day.`
              : `${matches.length} ${liveFeed ? "live SportyBet matches" : "matches"} analysed across football, basketball and table tennis — updated automatically every day.`}{" "}
            Describe the bet you want, copy a ready-made code, or browse below.
          </p>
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
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-8 text-xs text-mute sm:flex-row sm:items-center sm:justify-between sm:px-6">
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
