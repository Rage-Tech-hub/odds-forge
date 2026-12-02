"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, Ticket } from "lucide-react";
import { SPORTY_REGIONS, type SportyRegionCode } from "@/lib/format";
import { safeFetchJson } from "@/lib/safe-fetch";
import { authClient } from "@/lib/auth-client";
import { useSlip } from "./slip-store";
import ProfileMenu from "./profile-menu";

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
  const { data: session, isPending } = authClient.useSession();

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
    <header className="sticky top-0 z-40 border-b border-line bg-ink/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          aria-label="Oddsforge home"
          className="flex items-center gap-2.5 text-white"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-volt text-ink">
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" aria-hidden="true">
              <path
                d="M4 18 10 6l4 8 2-4 4 8"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="text-[15px] font-semibold tracking-[0.16em]">
            ODDS<span className="text-volt">FORGE</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 text-sm text-mute md:flex">
          <Link href="/#specials" className="rounded-lg px-3 py-2 transition-colors hover:bg-panel hover:text-white">
            Today&apos;s Picks
          </Link>
          <Link href="/#board" className="rounded-lg px-3 py-2 transition-colors hover:bg-panel hover:text-white">
            Matches
          </Link>
          <Link href="/performance" className="rounded-lg px-3 py-2 transition-colors hover:bg-panel hover:text-white">
            Results
          </Link>
          <Link href="/pricing" className="rounded-lg px-3 py-2 transition-colors hover:bg-panel hover:text-white">
            Pricing
          </Link>
          <Link href="/risk" className="rounded-lg px-3 py-2 transition-colors hover:bg-panel hover:text-white">
            Risk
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
            className="h-10 rounded-lg border border-line bg-panel px-3 text-xs text-body outline-none transition-colors hover:border-line2 focus:border-volt/50"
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
            className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs text-mute transition-colors hover:bg-panel hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            <span className="hidden lg:inline tabular">
              {syncing ? "Updating…" : agoLabel || "Daily sync"}
            </span>
          </button>

          <button
            onClick={requestOpen}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors tabular ${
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

          {!isPending &&
            (session?.user ? (
              <ProfileMenu
                name={session.user.name ?? ""}
                email={session.user.email}
                image={session.user.image}
              />
            ) : (
              <div className="flex items-center gap-1.5">
                <Link
                  href="/login"
                  className="inline-flex h-10 items-center rounded-lg border border-line bg-panel px-3.5 text-xs font-semibold text-body transition-colors hover:border-line2"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex h-10 items-center rounded-lg bg-volt px-3.5 text-xs font-semibold text-ink transition-colors hover:bg-volt-dim"
                >
                  Sign up
                </Link>
              </div>
            ))}
        </div>
      </div>
    </header>
  );
}