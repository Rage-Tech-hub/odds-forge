"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, Ticket } from "lucide-react";
import { SPORTY_REGIONS, type SportyRegionCode } from "@/lib/format";
import { safeFetchJson } from "@/lib/safe-fetch";
import { useSlip } from "./slip-store";

type Feed = {
  mode: "LIVE" | "FALLBACK";
  lastSyncAt: string | null;
  nextSyncAt?: string;
  dateKey?: string;
  autoUpdate?: boolean;
  refreshIntervalMin?: number;
  liveCount: number;
  totalResearchedMarkets?: number;
};

function formatAgo(iso: string | null): string {
  if (!iso) return "Auto-sync";
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "Updated now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

export default function SiteHeader() {
  const { legs, combinedOdds, region, setRegion, requestOpen, pushToast } =
    useSlip();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [agoLabel, setAgoLabel] = useState<string>("");
  const [syncing, setSyncing] = useState(false);
  const lastSeenSync = useRef<string | null>(null);
  const router = useRouter();

  const loadStatus = useCallback(
    async (refreshPageIfNewer = false) => {
      const r = await safeFetchJson<Feed>("/api/feed-status", {
        timeoutMs: 12_000,
      });
      if (r.ok && r.data) {
        setFeed(r.data);
        setAgoLabel(formatAgo(r.data.lastSyncAt));
        if (
          refreshPageIfNewer &&
          lastSeenSync.current &&
          r.data.lastSyncAt &&
          r.data.lastSyncAt !== lastSeenSync.current
        ) {
          router.refresh();
        }
        lastSeenSync.current = r.data.lastSyncAt;
      }
    },
    [router],
  );

  // Check feed status on mount + silently refresh open tabs when background daily sync updates!
  useEffect(() => {
    void loadStatus(false);
    const poll = setInterval(() => {
      void loadStatus(true);
    }, 3 * 60_000);
    const tickAgo = setInterval(() => {
      if (lastSeenSync.current) setAgoLabel(formatAgo(lastSeenSync.current));
    }, 60_000);
    return () => {
      clearInterval(poll);
      clearInterval(tickAgo);
    };
  }, [loadStatus]);

  const resync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const r = await safeFetchJson<{
        ok: boolean;
        count: number;
        researchedMarkets?: number;
        message?: string;
      }>("/api/sync", { method: "POST", timeoutMs: 50_000 });
      if (r.ok && r.data?.ok) {
        pushToast(`Updated ${r.data.count} live SportyBet matches`);
        await loadStatus(false);
        router.refresh();
      } else {
        pushToast(r.error ?? r.data?.message ?? "Could not refresh right now", "err");
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-white"
        >
          <span className="h-2 w-2 rounded-full bg-volt" />
          Oddsforge
        </Link>

        <nav className="hidden items-center gap-6 text-sm text-mute md:flex">
          <Link href="/#specials" className="transition-colors hover:text-white">
            Today&apos;s Picks
          </Link>
          <Link href="/#board" className="transition-colors hover:text-white">
            Matches
          </Link>
          <Link href="/performance" className="transition-colors hover:text-white">
            Results
          </Link>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <select
            value={region}
            onChange={(e) => {
              const next = e.target.value as SportyRegionCode;
              setRegion(next);
              pushToast(`SportyBet country set to ${SPORTY_REGIONS[next].label}`);
            }}
            aria-label="Your SportyBet country"
            title="Select your SportyBet country so booking codes load in your app"
            className="rounded-lg border border-line bg-panel px-2 py-1.5 text-xs text-body outline-none transition-colors hover:border-line2 focus:border-line2"
          >
            {Object.values(SPORTY_REGIONS).map((r) => (
              <option key={r.code} value={r.code}>
                {r.short} · {r.label}
              </option>
            ))}
          </select>

          <button
            onClick={resync}
            disabled={syncing}
            title={
              feed
                ? `Auto-updates daily & every ${feed.refreshIntervalMin ?? 15} min · ${feed.liveCount} matches · ${(feed.totalResearchedMarkets ?? 0).toLocaleString()} markets — tap to update now`
                : "Auto-updates every day — tap to refresh now"
            }
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-mute transition-colors hover:bg-panel hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            <span className="hidden lg:inline tabular">
              {syncing ? "Updating…" : agoLabel || "Daily sync"}
            </span>
          </button>

          <button
            onClick={requestOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors tabular ${
              legs.length > 0
                ? "bg-volt text-ink hover:bg-volt-dim"
                : "border border-line bg-panel text-body hover:border-line2"
            }`}
          >
            <Ticket className="h-3.5 w-3.5" />
            <span>Slip</span>
            {legs.length > 0 && (
              <span>
                · {legs.length} ({combinedOdds.toFixed(2)})
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
