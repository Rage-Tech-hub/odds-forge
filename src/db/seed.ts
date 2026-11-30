import { eq } from "drizzle-orm";
import { db } from "./index";
import { matches, predictions, slips, slipLegs } from "./schema";
import { FIXTURES, TEAMS, buildStats } from "@/lib/teams";
import { predictMarkets, runModel } from "@/lib/engine";
import { buildAnalysis, buildFactors } from "@/lib/narrative";
import { ignoreListAnonymousStackFramesIfSandwiched } from "next/dist/next-devtools/server/shared";

async function main() {
  console.log("→ Clearing previous curated board…");
  const [demo] = await db
    .select({ id: slips.id })
    .from(slips)
    .where(eq(slips.code, "FORGE24K"));
  if (demo) {
    await db.delete(slipLegs).where(eq(slipLegs.slipId, demo.id));
    await db.delete(slips).where(eq(slips.id, demo.id));
  }
  await db.delete(matches).where(eq(matches.source, "CURATED"));

  const now = Date.now();

  for (const fx of FIXTURES) {
    const home = TEAMS[fx.home];
    const away = TEAMS[fx.away];

    const model = runModel({
      homeAttack: home.attack,
      awayAttack: away.attack,
      homeDefense: home.defense,
      awayDefense: away.defense,
      homeForm: home.form,
      awayForm: away.form,
    });

    const analysis = buildAnalysis(home, away, model, fx.storyline);
    const factors = buildFactors(home, away, model);

    const kickOff = new Date(now + fx.offsetMinutes * 60_000);

    const [match] = await db
      .insert(matches)
      .values({
        league: fx.league,
        leagueCode: fx.leagueCode,
        country: fx.country,
        round: fx.round,
        venue: fx.venue,
        referee: fx.referee,
        kickOff,
        homeTeam: home.name,
        awayTeam: away.name,
        homeShort: home.short,
        awayShort: away.short,
        homeColor: home.color,
        awayColor: away.color,
        homeForm: home.form,
        awayForm: away.form,
        homePos: home.pos,
        awayPos: away.pos,
        homePoints: home.pts,
        awayPoints: away.pts,
        homeAttack: home.attack,
        awayAttack: away.attack,
        homeDefense: home.defense,
        awayDefense: away.defense,
        homeXg: home.xg,
        awayXg: away.xg,
        homeCleanSheets: home.cleanSheets,
        awayCleanSheets: away.cleanSheets,
        homeStats: buildStats(home),
        awayStats: buildStats(away),
        h2h: buildH2H(home.short, away.short, fx.leagueCode),
        homeInjuries: home.injuries,
        awayInjuries: away.injuries,
        keyFactors: factors,
        analysis: analysis.join("\n\n"),
        modelHomeGoals: model.expectedHomeGoals,
        modelAwayGoals: model.expectedAwayGoals,
        predictedScore: model.predictedScore,
      })
      .returning({ id: matches.id });

    const marketPreds = predictMarkets(model, home.name, away.name);
    await db.insert(predictions).values(
      marketPreds.map((p) => ({
        matchId: match.id,
        market: p.market,
        marketLabel: p.marketLabel,
        selection: p.selection,
        code: p.code,
        odds: p.odds,
        probability: p.probability,
        impliedProb: p.impliedProb,
        edge: p.edge,
        confidence: p.confidence,
        isValue: p.isValue,
      })),
    );

    console.log(
      `  ✓ ${home.short} vs ${away.short} — model ${model.predictedScore} (${Math.round(model.homeWin * 100)}/${Math.round(model.draw * 100)}/${Math.round(model.awayWin * 100)})`,
    );
  }

  // Demo slip: top four banker selections
  const preds = await db.select().from(predictions);
  const allMatches = await db.select().from(matches);
  const byId = new Map(allMatches.map((m) => [m.id, m]));

  const bankers = preds
    .filter((p) => p.probability >= 0.55 && p.odds <= 1.75 && p.odds >= 1.22)
    .sort((a, b) => b.probability - a.probability)
    .filter((p, i, arr) => arr.findIndex((q) => q.matchId === p.matchId) === i)
    .slice(0, 4);

  const combined = bankers.reduce((acc, p) => acc * p.odds, 1);
  const stake = 5000;
  const [slip] = await db
    .insert(slips)
    .values({
      code: "FORGE24K",
      stake,
      currency: "NGN",
      combinedOdds: Math.round(combined * 100) / 100,
      potentialPayout: Math.round(combined * stake * 100) / 100,
      legsCount: bankers.length,
      riskLabel: "Banker",
      builderProfile: "SAFE",
    })
    .returning({ id: slips.id });

  await db.insert(slipLegs).values(
    bankers.map((p, i) => {
      const m = byId.get(p.matchId)!;
      return {
        slipId: slip.id,
        matchId: p.matchId,
        fixture: `${m.homeTeam} vs ${m.awayTeam}`,
        league: m.league,
        kickOff: m.kickOff,
        market: p.market,
        marketLabel: p.marketLabel,
        selection: p.selection,
        code: p.code,
        odds: p.odds,
        confidence: p.confidence,
        position: i,
      };
    }),
  );

  console.log(`  ✓ Demo slip FORGE24K with ${bankers.length} legs @ ${combined.toFixed(2)}`);
  console.log("Done — board seeded.");
  process.exit(0);
}

/** Deterministic pseudo-random H2H history, last five meetings. */
function buildH2H(hShort: string, aShort: string, league: string) {
  const seedNum =
    hShort.split("").reduce((a, c) => a + c.charCodeAt(0), 0) +
    aShort.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  const rnd = (i: number, mod: number) =>
    Math.abs(Math.sin(seedNum * (i + 3) * 12.9898) * 43758.5453) % mod;
  const out: { date: string; fixture: string; score: string; competition: string }[] = [];
  const base = new Date();
  for (let i = 0; i < 5; i++) {
    const d = new Date(base.getTime() - (140 + i * 160) * 24 * 3600 * 1000);
    const hg = Math.floor(rnd(i, 4));
    const ag = Math.floor(rnd(i + 9, 3));
    const flip = i % 2 === 1;
    out.push({
      date: d.toISOString().slice(0, 10),
      fixture: flip ? `${aShort} vs ${hShort}` : `${hShort} vs ${aShort}`,
      score: flip ? `${ag}–${hg}` : `${hg}–${ag}`,
      competition: league,
    });
  }
  return out;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
 
