"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, LoaderCircle } from "lucide-react";
import type { DailySpecialDTO } from "@/lib/types";
import {
  normalizeRegion,
  SPORTY_REGIONS,
  type SportyRegionCode,
} from "@/lib/format";
import { safeFetchJson } from "@/lib/safe-fetch";
import { useSlip } from "./slip-store";
import { MiniCopyButton } from "./slip-actions";

const SUBTITLE: Record<string, string> = {
  SAFE: "Highest-chance picks across all markets",
  BALANCED: "Middle ground · chance meets reward",
  ACCA: "Bigger payout · higher risk",
};

export default function DailySpecials({
  specials,
}: {
  specials: DailySpecialDTO[];
}) {
  const { region, pushToast } = useSlip();
  const [localized, setLocalized] = useState<
    Record<string, { code: string; url: string; region: SportyRegionCode }>
  >({});
  const [loadingKind, setLoadingKind] = useState<string | null>(null);

  if (specials.length === 0) return null;

  const convertForUserRegion = async (s: DailySpecialDTO) => {
    setLoadingKind(s.kind);
    try {
      const r = await safeFetchJson<{
        shareCode: string;
        shareURL: string;
      }>(`/api/slips/${encodeURIComponent(s.headlineCode)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region }),
      });
      if (!r.ok || !r.data)
        throw new Error(r.error ?? "Could not create code");
      setLocalized((prev) => ({
        ...prev,
        [s.kind]: { code: r.data!.shareCode, url: r.data!.shareURL, region },
      }));
      pushToast(
        `SportyBet ${SPORTY_REGIONS[region].label} code ready: ${r.data.shareCode}`,
      );
    } catch (e) {
      pushToast(
        e instanceof Error ? e.message : "Could not convert code",
        "err",
      );
    } finally {
      setLoadingKind(null);
    }
  };

  return (
    <section id="specials" className="scroll-mt-20">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-tight text-white">
          Ready-made slips for today
        </h2>
        <span className="text-xs text-mute">
          Picked from all researched markets · verified on SportyBet
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {specials.map((s, i) => {
          const loc =
            localized[s.kind]?.region === region ? localized[s.kind] : null;
          const code = loc ? loc.code : s.headlineCode;
          const codeRegion = loc
            ? loc.region
            : normalizeRegion(s.sportyRegion);
          const url = loc ? loc.url : s.sportyUrl;
          const needsCountryConvert = codeRegion !== region;

          return (
            <article
              key={s.kind}
              className="panel group relative flex flex-col overflow-hidden p-5 transition-colors hover:border-volt/30"
            >
              {i === 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-volt to-transparent"
                />
              )}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-white">
                    {s.label}
                  </h3>
                  <p className="mt-0.5 text-xs text-mute">
                    {SUBTITLE[s.kind] ?? s.blurb}
                  </p>
                </div>
                <div className="text-right tabular">
                  <div className="font-mono text-2xl font-semibold text-volt">
                    {s.combinedOdds.toFixed(2)}
                  </div>
                  <div className="text-[11px] text-mute">
                    {s.legsCount} picks · ~{s.winChancePct}%
                  </div>
                </div>
              </div>

              <ul className="mt-4 space-y-2 border-t border-line pt-3.5 text-xs">
                {s.legs.slice(0, 4).map((l) => (
                  <li
                    key={l.matchId + l.code}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-body">
                        {l.fixture}
                      </div>
                      <div className="truncate text-mute">
                        {l.selection} · {l.marketLabel}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-mute tabular">
                      {l.odds.toFixed(2)}
                    </span>
                  </li>
                ))}
                {s.legs.length > 4 && (
                  <li className="text-mute">
                    +{s.legs.length - 4} more pick
                    {s.legs.length - 4 === 1 ? "" : "s"}
                  </li>
                )}
              </ul>

              <div className="mt-auto pt-4">
                <div className="flex items-center justify-between rounded-xl border border-line bg-ink px-3.5 py-2.5">
                  <div>
                    <div className="text-[10px] text-mute">
                      SportyBet {SPORTY_REGIONS[codeRegion].label} code
                    </div>
                    <div className="font-mono text-base font-semibold tracking-widest text-white">
                      {code}
                    </div>
                  </div>
                  <MiniCopyButton code={code} />
                </div>

                {needsCountryConvert && (
                  <button
                    onClick={() => convertForUserRegion(s)}
                    disabled={loadingKind === s.kind}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-panel2 py-1.5 text-xs text-body transition-colors hover:border-line2"
                  >
                    {loadingKind === s.kind ? (
                      <>
                        <LoaderCircle className="h-3 w-3 animate-spin" />
                        Getting {SPORTY_REGIONS[region].label} code…
                      </>
                    ) : (
                      `Get ${SPORTY_REGIONS[region].label} code instead`
                    )}
                  </button>
                )}

                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <Link
                    href={`/slip/${code}`}
                    className="text-mute transition-colors hover:text-white"
                  >
                    See all picks
                  </Link>
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-volt transition-opacity hover:opacity-80"
                    >
                      Load on SportyBet
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
