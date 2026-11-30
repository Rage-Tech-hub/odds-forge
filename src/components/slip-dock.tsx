"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, LoaderCircle, Ticket, Trash2, X } from "lucide-react";
import type { BuilderProfile } from "@/lib/engine";
import {
  formatMoney,
  SPORTY_REGIONS,
  type SportyRegionCode,
} from "@/lib/format";
import { safeFetchJson } from "@/lib/safe-fetch";
import type { LegDTO, SlipDTO } from "@/lib/types";
import { useSlip } from "./slip-store";
import CodeModal from "./code-modal";
import { MiniCopyButton } from "./slip-actions";
import { KickoffStamp } from "./widgets";

const BUILDER: { key: BuilderProfile; label: string; hint: string }[] = [
  { key: "SAFE", label: "Safe", hint: "Highest chance" },
  { key: "BALANCED", label: "Balanced", hint: "Steady mix" },
  { key: "RISKY", label: "Jackpot", hint: "Big odds" },
];

type RejectedItem = {
  matchId?: string;
  eventId?: string;
  fixture: string;
  selectionLabel: string;
  reason: string;
};

export default function SlipDock() {
  const router = useRouter();
  const {
    legs,
    stake,
    currency,
    region,
    combinedOdds,
    potentialPayout,
    winChancePct,
    removeLeg,
    removeLegsByIds,
    clearSlip,
    setStake,
    setRegion,
    replaceLegs,
    builderProfile,
    bumpKey,
    openSignal,
    savedCodes,
    rememberSlip,
    pushToast,
  } = useSlip();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"slip" | "history">("slip");
  const [generating, setGenerating] = useState(false);
  const [building, setBuilding] = useState<BuilderProfile | null>(null);
  const [targetOdds, setTargetOdds] = useState<string>("");
  const [generated, setGenerated] = useState<SlipDTO | null>(null);
  const [rejectedLegs, setRejectedLegs] = useState<RejectedItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadCode, setLoadCode] = useState("");
  const prevBump = useRef(bumpKey);
  const prevOpen = useRef(openSignal);

  const regionCfg = SPORTY_REGIONS[region];

  useEffect(() => {
    if (bumpKey !== prevBump.current) {
      prevBump.current = bumpKey;
      setTab("slip");
      setRejectedLegs([]);
      setErrorMsg(null);
      setOpen(true);
    }
  }, [bumpKey]);

  useEffect(() => {
    if (openSignal !== prevOpen.current) {
      prevOpen.current = openSignal;
      setOpen(true);
    }
  }, [openSignal]);

  const runBuilder = async (profile: BuilderProfile) => {
    setBuilding(profile);
    setRejectedLegs([]);
    setErrorMsg(null);
    try {
      const target = parseFloat(targetOdds);
      const res = await safeFetchJson<{
        legs: LegDTO[];
        combinedOdds: number;
        error?: string;
      }>("/api/builder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile,
          targetOdds:
            Number.isFinite(target) && target >= 1.2 ? target : undefined,
        }),
      });
      if (!res.ok || !res.data)
        throw new Error(res.error ?? "Could not build slip");
      replaceLegs(res.data.legs, profile);
      pushToast(
        `Picked ${res.data.legs.length} across all markets · ${res.data.combinedOdds.toFixed(2)} odds`,
      );
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not build slip", "err");
    } finally {
      setBuilding(null);
    }
  };

  const forgeCode = async (overrideLegs?: LegDTO[]) => {
    const activeLegs = overrideLegs ?? legs;
    if (activeLegs.length === 0 || generating) return;
    setGenerating(true);
    setRejectedLegs([]);
    setErrorMsg(null);
    try {
      const res = await safeFetchJson<{
        slip?: SlipDTO;
        rejected?: RejectedItem[];
        error?: string;
      }>("/api/slips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legs: activeLegs.map((l) => ({
            matchId: l.matchId,
            market: l.market,
            marketLabel: l.marketLabel,
            code: l.code,
            fixture: l.fixture,
            selection: l.selection,
            sourceMeta: l.sourceMeta ?? null,
          })),
          stake,
          currency,
          region,
          builderProfile,
        }),
      });
      if (!res.ok || !res.data?.slip) {
        const rej = res.data?.rejected;
        if (Array.isArray(rej) && rej.length > 0) {
          setRejectedLegs(rej);
        }
        const msg = res.error ?? "Could not create SportyBet code";
        setErrorMsg(msg);
        pushToast(
          rej?.length ? `${rej.length} pick(s) closed on SportyBet` : msg,
          "err",
        );
        return;
      }
      const slip = res.data.slip;
      rememberSlip(slip);
      setGenerated(slip);
      pushToast(`Verified SportyBet code: ${slip.sportyCode}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not create code";
      setErrorMsg(msg);
      pushToast(msg, "err");
    } finally {
      setGenerating(false);
    }
  };

  const dropRejectedAndRetry = () => {
    const badIds = rejectedLegs
      .flatMap((r) => [r.matchId, r.eventId])
      .filter((x): x is string => !!x);
    const badSet = new Set(badIds);
    const remaining = legs.filter(
      (l) =>
        !badSet.has(l.matchId) &&
        !(l.sourceMeta?.eventId && badSet.has(l.sourceMeta.eventId)),
    );
    removeLegsByIds(badIds);
    setRejectedLegs([]);
    setErrorMsg(null);
    if (remaining.length > 0) {
      void forgeCode(remaining);
    }
  };

  const loadExisting = () => {
    const code = loadCode.trim().toUpperCase();
    if (code.length < 4) {
      pushToast("Enter a booking code first", "warn");
      return;
    }
    setOpen(false);
    router.push(`/slip/${code}`);
  };

  return (
    <>
      {!open && legs.length > 0 && (
        <button
          onClick={() => setOpen(true)}
          className="fixed right-4 bottom-4 z-50 inline-flex items-center gap-2 rounded-full bg-volt px-4 py-3 text-xs font-semibold text-ink shadow-lg transition-colors hover:bg-volt-dim sm:right-6 sm:bottom-6"
        >
          <Ticket className="h-4 w-4" />
          <span>
            {legs.length} {legs.length === 1 ? "pick" : "picks"} ·{" "}
            {combinedOdds.toFixed(2)}
          </span>
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setOpen(false)}
          />
          <aside className="relative flex h-full w-full max-w-md flex-col border-l border-line bg-panel">
            {/* top bar */}
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div className="flex items-center gap-1 rounded-lg bg-ink p-1 text-xs">
                <button
                  onClick={() => setTab("slip")}
                  className={`rounded-md px-3 py-1 font-medium transition-colors ${
                    tab === "slip"
                      ? "bg-panel2 text-white"
                      : "text-mute hover:text-white"
                  }`}
                >
                  Bet slip ({legs.length})
                </button>
                <button
                  onClick={() => setTab("history")}
                  className={`rounded-md px-3 py-1 font-medium transition-colors ${
                    tab === "history"
                      ? "bg-panel2 text-white"
                      : "text-mute hover:text-white"
                  }`}
                >
                  My codes ({savedCodes.length})
                </button>
              </div>

              <div className="flex items-center gap-1">
                {tab === "slip" && legs.length > 0 && (
                  <button
                    onClick={() => {
                      clearSlip();
                      setRejectedLegs([]);
                      setErrorMsg(null);
                    }}
                    title="Clear all picks"
                    aria-label="Clear slip"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-mute transition-colors hover:bg-panel2 hover:text-alert"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-mute transition-colors hover:bg-panel2 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {tab === "slip" ? (
              <>
                <div className="flex-1 overflow-y-auto px-5 py-4">
                  {/* auto-builder across all markets */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium text-mute">
                        Auto-pick across all markets
                      </span>
                      <input
                        type="number"
                        min={1.2}
                        max={500}
                        step="0.5"
                        value={targetOdds}
                        onChange={(e) => setTargetOdds(e.target.value)}
                        placeholder="Target odds (optional)"
                        className="w-36 rounded-lg border border-line bg-ink px-2.5 py-1 text-right text-xs text-white tabular outline-none placeholder:text-mute focus:border-line2"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {BUILDER.map((b) => (
                        <button
                          key={b.key}
                          onClick={() => runBuilder(b.key)}
                          disabled={building !== null}
                          className="rounded-xl border border-line bg-panel2 px-3 py-2.5 text-left transition-colors hover:border-line2 disabled:opacity-50"
                        >
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            {building === b.key && (
                              <LoaderCircle className="h-3 w-3 animate-spin" />
                            )}
                            {b.label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-mute">
                            {b.hint}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* clear error / unavailable-leg recovery box */}
                  {errorMsg && (
                    <div className="mt-4 rounded-xl border border-alert/40 bg-alert/10 p-3.5 text-xs">
                      <p className="font-medium text-alert">{errorMsg}</p>
                      {rejectedLegs.length > 0 &&
                        rejectedLegs.length < legs.length && (
                          <button
                            onClick={dropRejectedAndRetry}
                            className="mt-2.5 w-full rounded-lg bg-white px-3 py-2 text-xs font-semibold text-ink hover:opacity-90"
                          >
                            Remove unavailable{" "}
                            {rejectedLegs.length === 1 ? "pick" : "picks"} &amp; get
                            code ({legs.length - rejectedLegs.length} remaining)
                          </button>
                        )}
                    </div>
                  )}

                  {/* picks */}
                  <div className="mt-5">
                    {legs.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-xs text-mute">
                        Your slip is empty. Tap any odds on a match, or pick
                        Safe / Balanced / Jackpot above.
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {legs.map((l) => {
                          const isRejected = rejectedLegs.some(
                            (r) =>
                              r.matchId === l.matchId ||
                              (l.sourceMeta?.eventId &&
                                r.eventId === l.sourceMeta.eventId),
                          );
                          return (
                            <li
                              key={l.matchId}
                              className={`panel-inner flex items-center gap-3 px-3.5 py-3 ${
                                isRejected ? "border-alert/50" : ""
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-semibold text-white">
                                  {l.fixture}
                                </div>
                                <div className="mt-0.5 truncate text-xs text-mute">
                                  <span className="text-body">{l.selection}</span>{" "}
                                  · {l.marketLabel}
                                </div>
                                <div className="mt-0.5 flex items-center gap-2">
                                  <KickoffStamp iso={l.kickOff} />
                                  {isRejected && (
                                    <span className="text-[11px] font-medium text-alert">
                                      · Closed
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="font-mono text-sm font-semibold text-volt tabular">
                                {l.odds.toFixed(2)}
                              </span>
                              <button
                                onClick={() => removeLeg(l.matchId)}
                                aria-label="Remove pick"
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-mute transition-colors hover:text-alert"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* country + stake + payout */}
                  {legs.length > 0 && (
                    <div className="mt-5 border-t border-line pt-4">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <label className="text-xs text-mute">
                          Your SportyBet country
                        </label>
                        <select
                          value={region}
                          onChange={(e) =>
                            setRegion(e.target.value as SportyRegionCode)
                          }
                          aria-label="SportyBet country"
                          className="rounded-lg border border-line bg-ink px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-line2"
                        >
                          {Object.values(SPORTY_REGIONS).map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.label} ({r.currency})
                            </option>
                          ))}
                        </select>
                      </div>

                      <label className="mb-1.5 block text-xs text-mute">
                        Stake estimate ({currency}) — nothing is charged here
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10000000}
                        value={stake}
                        onChange={(e) =>
                          setStake(Math.max(0, Number(e.target.value)))
                        }
                        className="w-full rounded-lg border border-line bg-ink px-3 py-2 font-mono text-sm font-semibold text-white tabular outline-none focus:border-line2"
                        placeholder="Stake amount"
                      />
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {regionCfg.quickStakes.map((q) => (
                          <button
                            key={q}
                            onClick={() => setStake(q)}
                            className={`rounded-md border px-2.5 py-1 text-xs tabular transition-colors ${
                              stake === q
                                ? "border-volt/50 bg-volt/12 text-volt"
                                : "border-line text-mute hover:text-white"
                            }`}
                          >
                            {q.toLocaleString()}
                          </button>
                        ))}
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3.5">
                        <div>
                          <div className="text-[11px] text-mute">Total odds</div>
                          <div className="font-mono text-base font-semibold text-white tabular">
                            {combinedOdds.toFixed(2)}
                          </div>
                        </div>
                        <div className="text-center">
                          <div className="text-[11px] text-mute">Win chance</div>
                          <div className="text-base font-semibold text-body tabular">
                            ~{winChancePct}%
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-mute">Potential win</div>
                          <div className="truncate font-mono text-base font-semibold text-volt tabular">
                            {formatMoney(currency, potentialPayout)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* footer */}
                <div className="border-t border-line px-5 py-4">
                  <button
                    onClick={() => forgeCode()}
                    disabled={legs.length === 0 || generating}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-volt py-3 text-sm font-semibold text-ink transition-colors hover:bg-volt-dim disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {generating ? (
                      <>
                        <LoaderCircle className="h-4 w-4 animate-spin" />
                        Verifying on SportyBet {regionCfg.short}…
                      </>
                    ) : (
                      `Get SportyBet ${regionCfg.label} code`
                    )}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 overflow-y-auto px-5 py-4">
                <div className="mb-4">
                  <label className="mb-1.5 block text-xs text-mute">
                    Check or verify any SportyBet booking code
                  </label>
                  <div className="flex gap-2">
                    <input
                      value={loadCode}
                      onChange={(e) => setLoadCode(e.target.value.toUpperCase())}
                      onKeyDown={(e) => e.key === "Enter" && loadExisting()}
                      maxLength={12}
                      placeholder="Paste code, e.g. UJBYJM"
                      className="min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 py-2 font-mono text-xs uppercase text-white outline-none placeholder:font-sans placeholder:normal-case placeholder:text-mute focus:border-line2"
                    />
                    <button
                      onClick={loadExisting}
                      className="rounded-lg border border-line bg-panel2 px-3.5 text-xs font-medium text-white transition-colors hover:border-line2"
                    >
                      Check
                    </button>
                  </div>
                </div>

                {savedCodes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-xs text-mute">
                    Verified SportyBet codes you create are saved here so you
                    can copy them, switch country, or check results anytime.
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {savedCodes.map((c) => (
                      <li key={c.headlineCode} className="panel-inner p-3.5">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-base font-semibold tracking-widest text-white">
                                {c.headlineCode}
                              </span>
                              <span className="rounded bg-white/6 px-1.5 py-0.5 text-[10px] text-mute uppercase">
                                {c.sportyRegion ?? "ng"}
                              </span>
                            </div>
                            <div className="mt-0.5 text-xs text-mute tabular">
                              {c.legsCount} {c.legsCount === 1 ? "pick" : "picks"}{" "}
                              · {c.combinedOdds.toFixed(2)} odds
                            </div>
                          </div>
                          <MiniCopyButton code={c.headlineCode} />
                        </div>
                        <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-xs">
                          <Link
                            href={`/slip/${c.headlineCode}`}
                            onClick={() => setOpen(false)}
                            className="text-mute hover:text-white"
                          >
                            Verify &amp; check result
                          </Link>
                          {c.sportyUrl && (
                            <a
                              href={c.sportyUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-volt"
                            >
                              SportyBet <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      <CodeModal slip={generated} onClose={() => setGenerated(null)} />
    </>
  );
}
