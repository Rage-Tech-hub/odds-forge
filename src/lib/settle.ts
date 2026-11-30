// ─────────────────────────────────────────────────────────────
// Settlement engine: polls SportyBet event states for started
// matches, streams live scores into the DB, grades every
// prediction when a match ends and archives the immutable
// result so resyncs can never wipe the track record — then
// grades slips from their legs.
// ─────────────────────────────────────────────────────────────

import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  matches,
  predictions,
  resultsArchive,
  slipLegs,
  slips,
  slipResults,
} from "@/db/schema";
import { readBooking } from "./sportybet";
import { normalizeRegion } from "./format";

type EventState = {
  matchStatus: string;
  homeScore: number | null;
  awayScore: number | null;
  played: string;
};

const API_REGION = (process.env.SPORTYBET_REGION || "ng").toLowerCase();

async function fetchEventState(eventId: string): Promise<EventState | null> {
  try {
    const r = await fetch(
      `https://www.sportybet.com/api/${API_REGION}/factsCenter/event?eventId=${encodeURIComponent(eventId)}`,
      {
        headers: {
          accept: "application/json, text/plain, */*",
          clientid: "wap",
          platform: "wap",
          "current-country": API_REGION,
          origin: "https://www.sportybet.com",
          referer: `https://www.sportybet.com/${API_REGION}/`,
          "user-agent":
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        },
        signal: AbortSignal.timeout(9_000),
        cache: "no-store",
      },
    );
    if (!r.ok) return null;
    const j = (await r.json()) as {
      data?: {
        matchStatus?: string;
        setScore?: string;
        gameScore?: string[];
        playedSeconds?: string;
      };
    };
    const d = j?.data;
    if (!d) return null;
    const scoreStr = d.setScore ?? d.gameScore?.[0] ?? "";
    const m = /^(\d+)\s*[:/-]\s*(\d+)/.exec(scoreStr);
    return {
      matchStatus: d.matchStatus ?? "",
      homeScore: m ? parseInt(m[1], 10) : null,
      awayScore: m ? parseInt(m[2], 10) : null,
      played: d.playedSeconds ?? "",
    };
  } catch {
    return null;
  }
}

const ENDED = /^(ended|finished|ft|full[\s-]?time)$/i;

/** The single source of truth for grading a selection against a score. */
export function gradePrediction(
  market: string,
  code: string,
  h: number,
  a: number,
): boolean | null {
  switch (market) {
    case "1X2":
      if (code === "1") return h > a;
      if (code === "X") return h === a;
      if (code === "2") return a > h;
      return null;
    case "DOUBLE_CHANCE":
      if (code === "1X") return h >= a;
      if (code === "12") return h !== a;
      if (code === "X2") return a >= h;
      return null;
    case "OU05":
      if (code === "O0.5") return h + a >= 1;
      if (code === "U0.5") return h + a === 0;
      return null;
    case "OU15":
      if (code === "O1.5") return h + a >= 2;
      if (code === "U1.5") return h + a <= 1;
      return null;
    case "OU25":
      if (code === "O2.5") return h + a >= 3;
      if (code === "U2.5") return h + a <= 2;
      return null;
    case "OU35":
      if (code === "O3.5") return h + a >= 4;
      if (code === "U3.5") return h + a <= 3;
      return null;
    case "OU45":
      if (code === "O4.5") return h + a >= 5;
      if (code === "U4.5") return h + a <= 4;
      return null;
    case "ODD_EVEN":
      if (code === "OE_70") return (h + a) % 2 === 1;
      if (code === "OE_72") return (h + a) % 2 === 0;
      return null;
    case "COMBO_OUGG": {
      const gg = h > 0 && a > 0;
      const ov = h + a >= 3;
      if (code === "OUGG_90") return ov && gg;
      if (code === "OUGG_92") return !ov && gg;
      if (code === "OUGG_94") return ov && !gg;
      if (code === "OUGG_96") return !ov && !gg;
      return null;
    }
    case "DNB":
      if (code === "DH") return h > a ? true : h === a ? null : false;
      if (code === "DA") return a > h ? true : h === a ? null : false;
      return null;
    case "BTTS":
      if (code === "GG") return h > 0 && a > 0;
      if (code === "NG") return h === 0 || a === 0;
      return null;
    case "WINNER":
      if (code === "H") return h > a;
      if (code === "A") return a > h;
      return null;
    case "TOTALS": {
      const line = parseFloat(code.slice(1));
      if (!Number.isFinite(line)) return null;
      const total = h + a;
      if (code.startsWith("O")) return total > line;
      if (code.startsWith("U")) return total < line;
      return null;
    }
    default:
      return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function settleBoard(): Promise<{
  updated: number;
  settledNow: number;
}> {
  const cutoffLive = new Date(Date.now() - 4 * 60_000); // started ≥ 4 min ago
  const cutoffGiveUp = new Date(Date.now() - 26 * 3_600_000); // stop polling after 26h
  const open = await db
    .select()
    .from(matches)
    .where(
      and(
        eq(matches.source, "SPORTYBET"),
        eq(matches.settled, false),
        lt(matches.kickOff, cutoffLive),
      ),
    )
    .limit(40);

  let updated = 0;
  let settledNow = 0;

  for (const m of open) {
    if (!m.sourceId) continue;
    if (m.kickOff < cutoffGiveUp) {
      await db
        .update(matches)
        .set({ settled: true, matchState: m.matchState ?? "Stale" })
        .where(eq(matches.id, m.id));
      continue;
    }
    const state = await fetchEventState(m.sourceId);
    await sleep(140);
    if (!state) continue;

    // live score / status streaming
    if (state.homeScore !== null || state.matchStatus !== m.matchState) {
      await db
        .update(matches)
        .set({
          homeScore: state.homeScore,
          awayScore: state.awayScore,
          matchState: state.matchStatus,
        })
        .where(eq(matches.id, m.id));
      updated++;
    }

    if (!ENDED.test(state.matchStatus)) continue;
    if (state.homeScore === null || state.awayScore === null) continue;

    const h = state.homeScore;
    const a = state.awayScore;
    await db
      .update(matches)
      .set({ settled: true, homeScore: h, awayScore: a, matchState: "Ended" })
      .where(eq(matches.id, m.id));
    settledNow++;

    // grade this match's predictions
    const preds = await db
      .select()
      .from(predictions)
      .where(eq(predictions.matchId, m.id));

    for (const p of preds) {
      const hit = gradePrediction(p.market, p.code, h, a);
      if (hit === null) continue;
      await db
        .update(predictions)
        .set({ settled: true, hit })
        .where(eq(predictions.id, p.id));

      // immutable archive (dedupe by sourceId+market+code)
      const dup = await db
        .select({ id: resultsArchive.id })
        .from(resultsArchive)
        .where(
          and(
            eq(resultsArchive.sourceId, m.sourceId!),
            eq(resultsArchive.market, p.market),
            eq(resultsArchive.code, p.code),
            eq(resultsArchive.selection, p.selection),
          ),
        )
        .limit(1);
      if (dup.length === 0) {
        await db.insert(resultsArchive).values({
          sourceId: m.sourceId!,
          fixture: `${m.homeTeam} vs ${m.awayTeam}`,
          league: m.league,
          kickOff: m.kickOff,
          homeScore: h,
          awayScore: a,
          market: p.market,
          marketLabel: p.marketLabel,
          selection: p.selection,
          code: p.code,
          odds: p.odds,
          probability: p.probability,
          confidence: p.confidence,
          isValue: p.isValue,
          hit,
          enriched: m.enriched,
        });
      }

      // grade matching slip legs — keyed by stable eventId so legs
      // stay gradable even after a resync rebuilds the matches table
      const legs = await db
        .select()
        .from(slipLegs)
        .where(sql`(${slipLegs.sourceMeta}->>'eventId') = ${m.sourceId}`);
      for (const leg of legs) {
        if (leg.market === p.market && leg.code === p.code) {
          await db
            .update(slipLegs)
            .set({ settled: true, hit, finalScore: `${h}-${a}` })
            .where(eq(slipLegs.id, leg.id));
        }
      }
    }
  }

  // Grade open slips (also settles specialty markets like corners, cards, 2UP & props directly from SportyBet!)
  const openSlips = await db
    .select()
    .from(slips)
    .where(eq(slips.status, "OPEN"))
    .limit(30);

  const settleCheckCutoff = Date.now() - 105 * 60_000;
  for (const s of openSlips) {
    if (s.sportyCode) {
      const unsettledPast = await db
        .select({
          id: slipLegs.id,
          kickOff: slipLegs.kickOff,
          sourceMeta: slipLegs.sourceMeta,
        })
        .from(slipLegs)
        .where(and(eq(slipLegs.slipId, s.id), eq(slipLegs.settled, false)));

      if (
        unsettledPast.some((l) => l.kickOff.getTime() < settleCheckCutoff)
      ) {
        const live = await readBooking(
          s.sportyCode,
          normalizeRegion(s.sportyRegion),
        ).catch(() => null);
        if (live) {
          const byEv = new Map(live.legs.map((x) => [x.eventId, x]));
          for (const leg of unsettledPast) {
            const evId = leg.sourceMeta?.eventId;
            const lv = evId ? byEv.get(evId) : undefined;
            if (!lv) continue;
            if (lv.isVoid || lv.isWinning !== null) {
              await db
                .update(slipLegs)
                .set({
                  settled: true,
                  hit: lv.isVoid ? null : lv.isWinning,
                  finalScore: lv.score ? lv.score.replace(":", "-") : null,
                })
                .where(eq(slipLegs.id, leg.id));
            }
          }
        }
        await sleep(120);
      }
    }

    const allLegs = await db
      .select({ hit: slipLegs.hit, settled: slipLegs.settled })
      .from(slipLegs)
      .where(eq(slipLegs.slipId, s.id));
    const anyLost = allLegs.some((l) => l.hit === false);
    const allSettled =
      allLegs.length > 0 && allLegs.every((l) => l.settled);
    const anyWon = allLegs.some((l) => l.hit === true);

    if (anyLost || allSettled) {
      const won = !anyLost && allSettled && anyWon;
      await db
        .update(slips)
        .set({ status: won ? "WON" : "LOST", settledAt: new Date() })
        .where(eq(slips.id, s.id));
      const dup = await db
        .select({ id: slipResults.id })
        .from(slipResults)
        .where(eq(slipResults.code, s.code))
        .limit(1);
      if (dup.length === 0) {
        await db.insert(slipResults).values({
          code: s.code,
          sportyCode: s.sportyCode,
          combinedOdds: s.combinedOdds,
          legsCount: s.legsCount,
          riskLabel: s.riskLabel,
          won,
        });
      }
    }
  }

  return { updated, settledNow };
}
