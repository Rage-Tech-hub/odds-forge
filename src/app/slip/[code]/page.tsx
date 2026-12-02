// src/app/slip/[code]/page.tsx
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ExternalLink, Lock, ShieldCheck } from "lucide-react";
import { getSlipByCode } from "@/lib/queries";
import { readBooking } from "@/lib/sportybet";
import { plainLegResult, plainPick, plainSlipVerdict } from "@/lib/plain";
import {
  formatMoney,
  normalizeRegion,
  SPORTY_REGIONS,
  sportyShareUrl,
} from "@/lib/format";
import { getViewer } from "@/lib/access";
import SiteHeader from "@/components/site-header";
import {
  CopyCodeButton,
  ShareButton,
  SlipCountryControls,
} from "@/components/slip-actions";
import { KickoffStamp } from "@/components/widgets";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Booking Slip — Oddsforge",
};

// Shows the first two characters, then dots. The full code reveals the picks.
function maskCode(code: string) {
  return `${code.slice(0, 2)}${"•".repeat(Math.max(4, code.length - 2))}`;
}

export default async function SlipPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const cleanCode = code.trim().toUpperCase();
  const viewer = await getViewer();
  const subscribed = viewer.subscribed;

  // Database lookup is safe for everyone. It only reads our own slips.
  let slip = await getSlipByCode(cleanCode);
  let liveOpenCount: number | null = null;

  // Only subscribers trigger SportyBet lookups. Guests and unpaid users never reach readBooking().
  if (subscribed) {
    // Verify live status on SportyBet when this slip has a sportyCode
    if (slip?.sportyCode) {
      const reg = normalizeRegion(slip.sportyRegion);
      const live = await readBooking(slip.sportyCode, reg).catch(() => null);
      if (live) {
        liveOpenCount = live.legs.filter((l) => l.liveStatus === "OPEN").length;
        const byEv = new Map(live.legs.map((l) => [l.eventId, l]));
        slip = {
          ...slip,
          sportyUrl: sportyShareUrl(reg, slip.sportyCode),
          legs: slip.legs.map((l) => {
            const lv = l.sourceMeta?.eventId
              ? byEv.get(l.sourceMeta.eventId)
              : undefined;
            return lv ? { ...l, liveStatus: lv.liveStatus } : l;
          }),
        };
      }
    } else if (!slip && /^[A-Z0-9]{4,12}$/i.test(cleanCode)) {
      try {
        const ext = await readBooking(cleanCode, "ng");
        if (ext) {
          liveOpenCount = ext.legs.filter((l) => l.liveStatus === "OPEN").length;
          slip = {
            id: `ext-${ext.shareCode}`,
            code: ext.shareCode,
            stake: 0,
            currency: "NGN",
            combinedOdds: ext.totalOdds,
            potentialPayout: 0,
            legsCount: ext.legs.length,
            riskLabel: "SportyBet Slip",
            builderProfile: null,
            sportyCode: ext.shareCode,
            sportyRegion: "ng",
            sportyUrl: ext.shareURL,
            sportyDeadline: ext.deadlineMs
              ? new Date(ext.deadlineMs).toISOString()
              : null,
            status: "EXTERNAL",
            createdAt: new Date().toISOString(),
            legs: ext.legs.map((l, i) => ({
              matchId: `ext-${i}`,
              fixture: l.fixture,
              league: l.league,
              kickOff: new Date(l.kickOffMs).toISOString(),
              market: "1X2" as const,
              marketLabel: l.marketDesc,
              selection: l.selection,
              code: "—",
              odds: l.odds,
              confidence: 0,
              liveStatus: l.liveStatus,
            })),
          };
        }
      } catch {
        /* fall through */
      }
    }
  }

  const headline = slip ? slip.sportyCode ?? slip.code : "";
  const isSporty = !!slip?.sportyCode;
  const regCfg = SPORTY_REGIONS[normalizeRegion(slip?.sportyRegion)];
  const maskedCode = maskCode(slip ? slip.sportyCode ?? slip.code : cleanCode);

  return (
    <main className="min-h-screen">
      <SiteHeader />

      <div className="mx-auto max-w-xl px-4 pt-8 pb-24 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs text-mute transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to matches
        </Link>

        {!subscribed ? (
          /* Locked view: masked code only, no picks, odds, results or SportyBet link */
          <div className="panel mt-5 overflow-hidden">
            <div className="border-b border-line p-6 text-center">
              <div className="inline-flex items-center gap-1.5 text-xs text-mute">
                <Lock className="h-3.5 w-3.5 text-gold" />
                <span>Booking code locked</span>
              </div>
              <div className="mt-2 font-mono text-4xl font-semibold tracking-[0.22em] text-white sm:text-5xl">
                {maskedCode}
              </div>
              {slip && (
                <div className="mt-2 text-xs text-mute">
                  {slip.legsCount} picks · {slip.riskLabel}
                </div>
              )}
            </div>

            <div className="px-6 py-8 text-center">
              <h1 className="text-lg font-semibold text-white">
                Subscribe to see this slip
              </h1>
              <p className="mt-2 text-sm text-mute">
                The picks, odds and full booking code are for Oddsforge
                subscribers. Start your 3-day free trial to unlock them.
              </p>
              <Link
                href={viewer.signedIn ? "/pricing" : "/login"}
                className="mt-5 inline-block rounded-xl bg-volt px-5 py-2.5 text-sm font-semibold text-ink hover:bg-volt-dim"
              >
                {viewer.signedIn ? "View plans" : "Log in to subscribe"}
              </Link>
            </div>
          </div>
        ) : !slip ? (
          <div className="panel mt-5 p-8 text-center">
            <h1 className="text-lg font-semibold text-white">Code not found</h1>
            <p className="mt-2 text-sm text-mute">
              Code <span className="font-mono text-white">{cleanCode}</span> was
              not found or has already expired on SportyBet. Build a fresh
              verified code from today&apos;s open matches.
            </p>
            <Link
              href="/"
              className="mt-5 inline-block rounded-xl bg-volt px-5 py-2.5 text-sm font-semibold text-ink hover:bg-volt-dim"
            >
              Build a fresh slip
            </Link>
          </div>
        ) : (
          <div className="panel mt-5 overflow-hidden">
            {/* code header */}
            <div className="border-b border-line p-6 text-center">
              <div className="inline-flex items-center gap-1.5 text-xs text-mute">
                {isSporty ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-volt" />
                    <span>
                      SportyBet {regCfg.label} code · {slip.riskLabel}
                    </span>
                  </>
                ) : (
                  <span>Local reference (not a SportyBet code)</span>
                )}
              </div>

              <div className="mt-2 font-mono text-4xl font-semibold tracking-[0.22em] text-white sm:text-5xl">
                {headline}
              </div>

              {isSporty && liveOpenCount !== null && (
                <div
                  className={`mt-2 text-xs ${
                    liveOpenCount === slip.legsCount ? "text-volt" : "text-gold"
                  }`}
                >
                  {liveOpenCount === slip.legsCount
                    ? `All ${slip.legsCount} picks open & ready to load on SportyBet`
                    : `${liveOpenCount} of ${slip.legsCount} picks still open (${slip.legsCount - liveOpenCount} already started)`}
                </div>
              )}

              {isSporty && slip.sportyUrl && (
                <a
                  href={slip.sportyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-volt hover:opacity-80"
                >
                  Load directly on SportyBet {regCfg.label}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {/* live country switcher + verifier */}
            {isSporty && (
              <SlipCountryControls
                initialCode={headline}
                initialRegion={slip.sportyRegion}
              />
            )}

            {/* plain-English settlement status */}
            {slip.status !== "EXTERNAL" && slip.status !== "OPEN" && (
              <div
                className={`border-t border-line px-6 py-3.5 text-center text-xs ${
                  slip.status === "WON"
                    ? "bg-volt/10 text-volt"
                    : "bg-alert/10 text-alert"
                }`}
              >
                {plainSlipVerdict(slip.status, slip.legs)}
              </div>
            )}

            {/* picks */}
            <ul className="divide-y divide-line border-t border-line">
              {slip.legs.map((l, i) => {
                const result = plainLegResult(l);
                const whatNeeded =
                  l.code !== "—"
                    ? plainPick(l)
                        .replace(/^You needed /i, "Wins if ")
                        .replace(/^You were safe /i, "Wins ")
                    : null;
                return (
                  <li
                    key={`${l.matchId}-${i}`}
                    className="flex items-start justify-between gap-4 px-6 py-4"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white">
                        {l.fixture}
                      </div>
                      <div className="mt-0.5 text-xs text-body">
                        {l.selection}{" "}
                        <span className="text-mute">· {l.marketLabel}</span>
                      </div>
                      {result ? (
                        <p
                          className={`mt-1.5 text-xs ${
                            l.hit === true
                              ? "text-volt"
                              : l.hit === false
                                ? "text-alert"
                                : "text-mute"
                          }`}
                        >
                          {result}
                        </p>
                      ) : (
                        <div className="mt-1 text-xs text-mute">
                          {whatNeeded && <span>{whatNeeded} · </span>}
                          <KickoffStamp iso={l.kickOff} long />
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-sm font-semibold text-white tabular">
                        {l.odds.toFixed(2)}
                      </div>
                      {l.settled ? (
                        <div
                          className={`mt-0.5 text-[11px] font-medium ${
                            l.hit === true
                              ? "text-volt"
                              : l.hit === false
                                ? "text-alert"
                                : "text-mute"
                          }`}
                        >
                          {l.hit === true
                            ? "Won"
                            : l.hit === false
                              ? "Lost"
                              : "Refunded"}
                        </div>
                      ) : l.liveStatus === "OPEN" ? (
                        <div className="mt-0.5 text-[11px] text-volt">Open</div>
                      ) : l.liveStatus === "STARTED" ? (
                        <div className="mt-0.5 text-[11px] text-gold">
                          Started
                        </div>
                      ) : l.liveStatus === "SUSPENDED" ? (
                        <div className="mt-0.5 text-[11px] text-alert">
                          Closed
                        </div>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* summary */}
            <div
              className={`grid divide-x divide-line border-t border-line bg-panel2 py-4 text-center ${
                slip.stake > 0 ? "grid-cols-3" : "grid-cols-2"
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-white tabular">
                  {slip.legsCount}
                </div>
                <div className="text-[11px] text-mute">Picks</div>
              </div>
              <div>
                <div className="font-mono text-sm font-semibold text-white tabular">
                  {slip.combinedOdds.toFixed(2)}
                </div>
                <div className="text-[11px] text-mute">Total odds</div>
              </div>
              {slip.stake > 0 && (
                <div className="px-2">
                  <div className="truncate font-mono text-sm font-semibold text-volt tabular">
                    {formatMoney(slip.currency, slip.potentialPayout)}
                  </div>
                  <div className="text-[11px] text-mute">
                    From {formatMoney(slip.currency, slip.stake)}
                  </div>
                </div>
              )}
            </div>

            {/* actions */}
            {isSporty && (
              <div className="grid grid-cols-2 gap-2 border-t border-line p-5">
                <CopyCodeButton code={headline} />
                <ShareButton code={headline} />
              </div>
            )}

            <p className="border-t border-line px-6 py-3.5 text-center text-xs leading-relaxed text-mute">
              In SportyBet Betslip: set Country to{" "}
              <span className="text-body">{regCfg.label}</span> (or switch
              country above), paste{" "}
              <span className="font-mono text-white">{headline}</span>, tap
              Load, verify all picks, and enter your stake. 18+ only.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}