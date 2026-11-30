"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { LegDTO, SlipDTO } from "@/lib/types";
import {
  CURRENCIES,
  normalizeRegion,
  SPORTY_REGIONS,
  type SportyRegionCode,
} from "@/lib/format";
import { plainPick } from "@/lib/plain";
import { safeFetchJson } from "@/lib/safe-fetch";
import { useSlip } from "./slip-store";
import { KickoffStamp } from "./widgets";

const EXAMPLES = [
  { label: "Safe 3 odds", prompt: "Safe 3 odds across all markets today" },
  { label: "5 games for 4 odds", prompt: "5 safe games to make 4 odds" },
  { label: "Corners over", prompt: "Safe football corners over, 3 games" },
  { label: "1st half goals", prompt: "Safe 1st half over 0.5 goals, 4 games" },
  { label: "2UP early payout", prompt: "Safe 2UP picks, 3 games" },
  { label: "Mix all 3 sports", prompt: "Safe 5 odds mixing football, basketball and table tennis" },
  { label: "Value edges", prompt: "Best value picks today, 4 games" },
];

type MatchInsight = {
  matchId: string;
  fixture: string;
  league: string;
  totalMarkets: number;
  totalOutcomes: number;
  metrics: { label: string; value: string }[];
  alternatives: {
    label: string;
    marketLabel: string;
    selection: string;
    odds: number;
    chancePct: number;
  }[];
};

type ApiResponse = {
  plan: {
    intent: string;
    profile: string;
    targetOdds: number | null;
    stake: number | null;
    currency: string | null;
    region: SportyRegionCode | null;
    notes: string[];
  };
  answer: string;
  legs: LegDTO[];
  combinedOdds: number;
  winChancePct: number;
  researchedMatches: number;
  researchedMarkets: number;
  researchedOutcomes: number;
  matchInsights?: MatchInsight[];
  warnings: string[];
  error?: string;
};

export default function PromptConsole() {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [forging, setForging] = useState(false);
  const [result, setResult] = useState<ApiResponse | null>(null);
  const [forged, setForged] = useState<SlipDTO | null>(null);
  const [forgeErr, setForgeErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const {
    region,
    stake,
    currency,
    setRegion,
    replaceLegs,
    setStake,
    setCurrency,
    requestOpen,
    rememberSlip,
    pushToast,
  } = useSlip();

  const runPrompt = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setResult(null);
    setForged(null);
    setForgeErr(null);
    try {
      const res = await safeFetchJson<ApiResponse>("/api/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: q }),
      });
      if (!res.ok || !res.data)
        throw new Error(res.error ?? "Something went wrong");
      const data = res.data;
      setResult(data);
      if (data.plan.region) setRegion(data.plan.region);
      if (data.plan.currency && CURRENCIES[data.plan.currency])
        setCurrency(data.plan.currency);
      if (data.plan.stake) setStake(data.plan.stake);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not run query", "err");
    } finally {
      setBusy(false);
    }
  };

  const loadToSlip = () => {
    if (!result || result.legs.length === 0) return;
    replaceLegs(result.legs, result.plan.profile);
    if (result.plan.region) setRegion(result.plan.region);
    if (result.plan.currency && CURRENCIES[result.plan.currency])
      setCurrency(result.plan.currency);
    if (result.plan.stake) setStake(result.plan.stake);
    requestOpen();
  };

  const forgeNow = async () => {
    if (!result || result.legs.length === 0 || forging) return;
    setForging(true);
    setForgeErr(null);
    const useRegion = normalizeRegion(result.plan.region ?? region);
    const useStake = result.plan.stake ?? stake;
    const useCurrency = result.plan.currency ?? currency;
    try {
      const res = await safeFetchJson<{
        slip?: SlipDTO;
        rejected?: { matchId?: string; eventId?: string }[];
        error?: string;
      }>("/api/slips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legs: result.legs.map((l) => ({
            matchId: l.matchId,
            market: l.market,
            marketLabel: l.marketLabel,
            code: l.code,
            fixture: l.fixture,
            selection: l.selection,
            sourceMeta: l.sourceMeta ?? null,
          })),
          stake: useStake,
          currency: useCurrency,
          region: useRegion,
          builderProfile: result.plan.profile,
        }),
      });
      if (!res.ok || !res.data?.slip) {
        const rej = res.data?.rejected;
        if (Array.isArray(rej) && rej.length > 0) {
          const bad = new Set(rej.flatMap((r) => [r.matchId, r.eventId]));
          const kept = result.legs.filter(
            (l) =>
              !bad.has(l.matchId) &&
              !(l.sourceMeta?.eventId && bad.has(l.sourceMeta.eventId)),
          );
          if (kept.length > 0 && kept.length < result.legs.length) {
            const newOdds =
              Math.round(kept.reduce((a, x) => a * x.odds, 1) * 100) / 100;
            setResult({ ...result, legs: kept, combinedOdds: newOdds });
            setForgeErr(
              `${res.error ?? "A pick closed"} — removed it for you. Tap "Get SportyBet code" again.`,
            );
            return;
          }
        }
        throw new Error(res.error ?? "Could not create SportyBet code");
      }
      const slip = res.data.slip;
      setForged(slip);
      rememberSlip(slip);
      pushToast(`Verified SportyBet code: ${slip.sportyCode}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not create code";
      setForgeErr(msg);
      pushToast(msg, "err");
    } finally {
      setForging(false);
    }
  };

  const forgedCode = forged?.sportyCode ?? "";
  const activeRegionLabel =
    SPORTY_REGIONS[
      normalizeRegion(forged?.sportyRegion ?? result?.plan.region ?? region)
    ].label;

  const copyCode = async () => {
    if (!forgedCode) return;
    try {
      await navigator.clipboard.writeText(forgedCode);
      setCopied(true);
      pushToast(`Copied ${forgedCode}`);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      pushToast("Copy failed", "err");
    }
  };

  return (
    <section id="console" className="scroll-mt-20">
      <div className="panel relative overflow-hidden p-4 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-volt/10 blur-3xl"
        />
        <div className="relative mb-3 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-volt/15">
            <Sparkles className="h-3.5 w-3.5 text-volt" />
          </span>
          <h2 className="text-sm font-semibold text-white">Build a slip</h2>
          <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-mute">
            AI research
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runPrompt(prompt);
          }}
          className="flex flex-col gap-2.5 sm:flex-row"
        >
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='Ask anything — e.g. "safe 5 odds across all markets", "corners over", or "research Lakers"'
            maxLength={500}
            aria-label="Describe the bet or match research you want"
            className="relative min-w-0 flex-1 rounded-xl border border-line bg-ink px-4 py-3.5 text-sm text-white outline-none transition-colors placeholder:text-mute focus:border-volt/50 focus:ring-2 focus:ring-volt/20"
          />
          <button
            type="submit"
            disabled={busy || prompt.trim().length < 2}
            className="relative inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-volt px-5 py-3.5 text-sm font-semibold text-ink transition-colors hover:bg-volt-dim disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" />
                Researching…
              </>
            ) : (
              <>
                Build slip
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        {/* quick example chips */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-mute">Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => {
                setPrompt(ex.prompt);
                runPrompt(ex.prompt);
              }}
              className="rounded-full border border-line bg-ink/60 px-3 py-1 text-xs text-mute transition-colors hover:border-volt/40 hover:text-white"
            >
              {ex.label}
            </button>
          ))}
        </div>

        {/* result */}
        {result && !busy && (
          <div className="mt-5 border-t border-line pt-5">
            {/* plain-English analyst answer */}
            <p className="text-sm leading-relaxed text-body">{result.answer}</p>

            {/* filter chips */}
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {result.plan.notes.map((n) => (
                <span
                  key={n}
                  className="rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-mute"
                >
                  {n}
                </span>
              ))}
              {result.warnings.map((w) => (
                <span
                  key={w}
                  className="rounded-md bg-gold/12 px-2 py-0.5 text-[11px] text-gold"
                >
                  {w}
                </span>
              ))}
            </div>

            {/* optional deep match research card when user asked about a specific match */}
            {result.matchInsights && result.matchInsights.length > 0 && (
              <div className="mt-4 space-y-2.5">
                {result.matchInsights.map((mi) => (
                  <div
                    key={mi.matchId}
                    className="rounded-xl border border-line bg-ink p-4"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-white">
                          {mi.fixture}
                        </span>
                        <span className="ml-2 text-xs text-mute">
                          {mi.league} · {mi.totalMarkets} markets researched
                        </span>
                      </div>
                      <Link
                        href={`/match/${mi.matchId}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-volt hover:opacity-80"
                      >
                        Full report <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                    {mi.metrics.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-mute">
                        {mi.metrics.map((mt) => (
                          <span key={mt.label}>
                            {mt.label}:{" "}
                            <span className="font-medium text-body tabular">
                              {mt.value}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                    {mi.alternatives.length > 1 && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        {mi.alternatives.map((a) => (
                          <div
                            key={a.label}
                            className="rounded-lg border border-line bg-panel px-3 py-2 text-xs"
                          >
                            <div className="text-[11px] text-mute">{a.label}</div>
                            <div className="mt-0.5 truncate font-medium text-white">
                              {a.selection}
                            </div>
                            <div className="text-[11px] text-mute tabular">
                              {a.marketLabel} · {a.chancePct}% ·{" "}
                              <span className="font-mono text-volt">
                                {a.odds.toFixed(2)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {result.legs.length > 0 ? (
              <>
                <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel2">
                  {result.legs.map((l) => (
                    <li
                      key={l.matchId}
                      className="flex items-center justify-between gap-4 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/match/${l.matchId}`}
                            className="truncate text-sm font-medium text-white hover:text-volt"
                          >
                            {l.fixture}
                          </Link>
                          <KickoffStamp iso={l.kickOff} />
                        </div>
                        <div className="mt-0.5 text-xs text-mute">
                          <span className="font-medium text-body">
                            {l.selection}
                          </span>
                          <span className="mx-1.5">·</span>
                          <span>{l.marketLabel}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-mute/85">
                          {l.reason ??
                            plainPick(l)
                              .replace(/^You needed /i, "Wins if ")
                              .replace(/^You were safe /i, "Wins ")}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular">
                        <div className="font-mono text-sm font-semibold text-volt">
                          {l.odds.toFixed(2)}
                        </div>
                        {typeof l.probability === "number" && (
                          <div className="text-[11px] text-mute">
                            {Math.round(l.probability * 100)}% chance
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                {forgeErr && (
                  <p className="mt-3 rounded-lg border border-alert/40 bg-alert/10 px-3.5 py-2 text-xs text-alert">
                    {forgeErr}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-xs text-mute">
                      {result.legs.length}{" "}
                      {result.legs.length === 1 ? "pick" : "picks"} · Total odds
                    </span>
                    <span className="font-mono text-xl font-semibold text-white tabular">
                      {result.combinedOdds.toFixed(2)}
                    </span>
                    <span className="text-xs text-mute tabular">
                      · ~{result.winChancePct}% slip win chance
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={loadToSlip}
                      className="rounded-xl border border-line bg-panel2 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:border-line2"
                    >
                      Edit in slip
                    </button>
                    <button
                      onClick={forgeNow}
                      disabled={forging}
                      className="inline-flex items-center gap-2 rounded-xl bg-volt px-4 py-2.5 text-xs font-semibold text-ink transition-colors hover:bg-volt-dim disabled:opacity-50"
                    >
                      {forging ? (
                        <>
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                          Verifying on SportyBet…
                        </>
                      ) : (
                        `Get SportyBet ${activeRegionLabel} code`
                      )}
                    </button>
                  </div>
                </div>

                {forged && forgedCode && (
                  <div className="mt-4 rounded-xl border border-volt/35 bg-volt/8 px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-xs text-volt">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>
                            Verified SportyBet {activeRegionLabel} code ·{" "}
                            {forged.legsCount}/{forged.legsCount} active
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-2xl font-semibold tracking-[0.2em] text-white">
                          {forgedCode}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={copyCode}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-volt px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-volt-dim"
                        >
                          {copied ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copied ? "Copied" : "Copy code"}
                        </button>
                        {forged.sportyUrl && (
                          <a
                            href={forged.sportyUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-line2 bg-panel px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-panel2"
                          >
                            Load on SportyBet
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <Link
                          href={`/slip/${forgedCode}`}
                          className="rounded-lg px-2.5 py-2 text-xs text-mute transition-colors hover:text-white"
                        >
                          View slip
                        </Link>
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] text-mute">
                      In SportyBet Betslip, make sure Country is set to{" "}
                      <span className="text-body">{activeRegionLabel}</span>,
                      paste <span className="font-mono text-white">{forgedCode}</span>
                      , and tap Load.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-mute">
                Try adjusting your odds, picking fewer games, or removing a league
                filter.
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
