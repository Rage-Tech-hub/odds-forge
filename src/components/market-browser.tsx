"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type {
  CachedCatalogMarket,
  CachedCatalogOutcome,
  EventCatalogDTO,
  SourceMeta,
} from "@/lib/types";
import { safeFetchJson } from "@/lib/safe-fetch";
import { useSlip } from "./slip-store";
import { ValueTag } from "./widgets";

type MatchMeta = {
  id: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickOff: string;
  sport: string;
};

type MarketFamily = {
  key: string;
  name: string;
  group: string;
  guide: string;
  isPopular: boolean;
  hasValue: boolean;
  lines: CachedCatalogMarket[];
};

const SPORT_ID_BY_KIND: Record<string, string> = {
  FOOTBALL: "sr:sport:1",
  BASKETBALL: "sr:sport:2",
  TABLE_TENNIS: "sr:sport:20",
};

function numericLine(lineLabel: string): number {
  const m = /([+-]?\d+(?:\.\d+)?)/.exec(lineLabel);
  return m ? parseFloat(m[1]) : 0;
}

/** Pick the up-to-N lines whose outcomes sit closest to balanced (~1.85) odds, keeping numeric order. */
function pickFeaturedLines(lines: CachedCatalogMarket[], count = 4): CachedCatalogMarket[] {
  if (lines.length <= count) return lines;
  const scored = lines.map((ln, idx) => {
    const firstOdds = ln.outcomes[0]?.odds ?? 2;
    const isHalf = /\.5\b/.test(ln.lineLabel);
    const dist = Math.abs(firstOdds - 1.85) + (isHalf ? 0 : 0.25);
    return { ln, idx, dist };
  });
  const topIdx = new Set(
    scored
      .slice()
      .sort((a, b) => a.dist - b.dist)
      .slice(0, count)
      .map((x) => x.idx),
  );
  return lines.filter((_, i) => topIdx.has(i));
}

export default function MarketBrowser({
  match,
  initialCatalog,
  inPlay,
}: {
  match: MatchMeta;
  initialCatalog: EventCatalogDTO;
  inPlay: boolean;
}) {
  const [catalog, setCatalog] = useState<EventCatalogDTO>(initialCatalog);
  const [tab, setTab] = useState<string>("POPULAR");
  const [query, setQuery] = useState("");
  const [highChanceOnly, setHighChanceOnly] = useState(false);
  const [valueOnly, setValueOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [lineLimits, setLineLimits] = useState<Record<string, number>>({});
  const [visibleCount, setVisibleCount] = useState(24);

  const { addLeg, hasLeg, region, pushToast } = useSlip();

  const fixture = `${match.homeTeam} vs ${match.awayTeam}`;
  const sportId = SPORT_ID_BY_KIND[match.sport] ?? "sr:sport:1";
  const kickOffMs = useMemo(() => new Date(match.kickOff).getTime(), [match.kickOff]);

  const refreshOdds = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const r = await safeFetchJson<{ catalog: EventCatalogDTO }>(
        `/api/matches/${match.id}/markets?refresh=1&region=${encodeURIComponent(region)}`,
      );
      if (!r.ok || !r.data?.catalog)
        throw new Error(r.error ?? "Could not refresh odds");
      setCatalog(r.data.catalog);
      pushToast(`Researched ${r.data.catalog.totalMarkets} live markets`);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : "Could not refresh odds", "err");
    } finally {
      setRefreshing(false);
    }
  };

  const makeMeta = (
    mkt: CachedCatalogMarket,
    out: CachedCatalogOutcome,
  ): SourceMeta => ({
    eventId: catalog.eventId ?? "",
    marketId: mkt.marketId,
    specifier: mkt.specifier,
    outcomeId: out.id,
    sportId,
    startTime: kickOffMs,
  });

  const onSelectOutcome = (
    mkt: CachedCatalogMarket,
    out: CachedCatalogOutcome,
  ) => {
    if (inPlay) return;
    const meta = makeMeta(mkt, out);
    const label =
      mkt.lineLabel && !mkt.name.includes(mkt.lineLabel)
        ? `${mkt.familyName} (${mkt.lineLabel})`
        : mkt.name;
    addLeg({
      matchId: match.id,
      fixture,
      league: match.league,
      kickOff: match.kickOff,
      market: `SB_${mkt.marketId}`,
      marketLabel: label,
      selection: out.desc,
      code: `${mkt.marketId}:${mkt.specifier}:${out.id}`,
      odds: out.odds,
      probability: out.probability,
      confidence: out.confidence,
      reason: out.reason,
      sourceMeta: meta,
    });
  };

  const isSelected = (mkt: CachedCatalogMarket, out: CachedCatalogOutcome) =>
    hasLeg(
      match.id,
      `SB_${mkt.marketId}`,
      `${mkt.marketId}:${mkt.specifier}:${out.id}`,
      makeMeta(mkt, out),
    );

  // Build filtered market families
  const families = useMemo<MarketFamily[]>(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, MarketFamily>();

    for (const mkt of catalog.markets) {
      // When searching, search across ALL tabs so users always find what they type
      if (!q) {
        if (tab === "POPULAR" && !mkt.isPopular) continue;
        if (tab !== "POPULAR" && tab !== "ALL" && mkt.group !== tab) continue;
      }

      const nameMatches =
        !q ||
        mkt.name.toLowerCase().includes(q) ||
        mkt.familyName.toLowerCase().includes(q) ||
        mkt.group.toLowerCase().includes(q) ||
        mkt.lineLabel.toLowerCase().includes(q) ||
        mkt.guide.toLowerCase().includes(q);

      const matchingOutcomes = mkt.outcomes.filter((o) => {
        if (highChanceOnly && o.probability < 0.65) return false;
        if (valueOnly && !o.isValue) return false;
        if (q && !nameMatches) return o.desc.toLowerCase().includes(q);
        return true;
      });

      if (matchingOutcomes.length === 0) continue;

      const filteredMkt: CachedCatalogMarket =
        matchingOutcomes.length === mkt.outcomes.length
          ? mkt
          : { ...mkt, outcomes: matchingOutcomes };

      const fKey = `${mkt.group}::${mkt.familyKey}`;
      let fam = map.get(fKey);
      if (!fam) {
        fam = {
          key: fKey,
          name: mkt.familyName,
          group: mkt.group,
          guide: mkt.guide,
          isPopular: mkt.isPopular,
          hasValue: false,
          lines: [],
        };
        map.set(fKey, fam);
      }
      if (filteredMkt.outcomes.some((o) => o.isValue)) fam.hasValue = true;
      fam.lines.push(filteredMkt);
    }

    const result = [...map.values()];
    for (const fam of result) {
      if (fam.lines.length > 1) {
        fam.lines.sort((a, b) => numericLine(a.lineLabel) - numericLine(b.lineLabel));
      }
    }
    return result;
  }, [catalog.markets, tab, query, highChanceOnly, valueOnly]);

  const hasPopular = useMemo(
    () => catalog.markets.some((m) => m.isPopular),
    [catalog.markets],
  );
  const hasAnyValue = useMemo(
    () => catalog.markets.some((m) => m.outcomes.some((o) => o.isValue)),
    [catalog.markets],
  );

  const changeTab = (next: string) => {
    setTab(next);
    setQuery("");
    setVisibleCount(24);
  };

  const shownFamilies = families.slice(0, visibleCount);
  const remaining = families.length - shownFamilies.length;
  const isFiltering = !!(query.trim() || highChanceOnly || valueOnly);

  return (
    <section id="markets" className="panel scroll-mt-20 p-5 sm:p-7">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-white">
            {catalog.source === "SPORTYBET_LIVE"
              ? `All SportyBet markets (${catalog.totalMarkets})`
              : `Analysed markets (${catalog.totalMarkets})`}
          </h2>
          <p className="mt-0.5 text-xs text-mute">
            {catalog.totalOutcomes.toLocaleString()} options across{" "}
            {catalog.groups.length}{" "}
            {catalog.groups.length === 1 ? "category" : "categories"} · tap any
            odds to add to your slip
          </p>
        </div>

        {catalog.source === "SPORTYBET_LIVE" && (
          <button
            onClick={refreshOdds}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel2 px-3 py-1.5 text-xs text-mute transition-colors hover:border-line2 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh odds
          </button>
        )}
      </div>

      {/* Category tabs — exact SportyBet groups for this sport */}
      <div className="mt-4 flex gap-1 overflow-x-auto border-b border-line pb-3">
        {hasPopular && (
          <button
            onClick={() => changeTab("POPULAR")}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === "POPULAR" && !query.trim()
                ? "bg-white text-ink"
                : "text-mute hover:bg-panel2 hover:text-white"
            }`}
          >
            Popular
          </button>
        )}
        <button
          onClick={() => changeTab("ALL")}
          className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === "ALL" || !!query.trim()
              ? "bg-white text-ink"
              : "text-mute hover:bg-panel2 hover:text-white"
          }`}
        >
          All
          <span
            className={`ml-1 tabular ${
              tab === "ALL" || !!query.trim() ? "text-ink/60" : "text-mute/70"
            }`}
          >
            {catalog.totalMarkets}
          </span>
        </button>
        {catalog.groups.map((g) => {
          const active = tab === g.name && !query.trim();
          return (
            <button
              key={g.name}
              onClick={() => changeTab(g.name)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "bg-white text-ink"
                  : "text-mute hover:bg-panel2 hover:text-white"
              }`}
            >
              {g.name}
              <span
                className={`ml-1 tabular ${active ? "text-ink/60" : "text-mute/70"}`}
              >
                {g.marketCount}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + simple filters */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-mute" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(24);
            }}
            placeholder={
              match.sport === "BASKETBALL"
                ? "Search markets — handicap, quarter, half, player points, rebounds, overtime…"
                : match.sport === "TABLE_TENNIS"
                  ? "Search markets — winner, total points, handicap, 1st game, correct score, odd/even…"
                  : "Search markets — corners, cards, 2UP, handicap, 1st half, correct score, scorer, shots…"
            }
            aria-label="Search markets"
            className="w-full rounded-lg border border-line bg-ink py-2 pr-8 pl-8 text-xs text-white outline-none transition-colors placeholder:text-mute focus:border-line2"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-mute hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          onClick={() => setHighChanceOnly((v) => !v)}
          className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
            highChanceOnly
              ? "border-volt/50 bg-volt/12 text-volt"
              : "border-line bg-panel2 text-mute hover:text-white"
          }`}
        >
          65%+ chance
        </button>

        {hasAnyValue && (
          <button
            onClick={() => setValueOnly((v) => !v)}
            className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
              valueOnly
                ? "border-gold/50 bg-gold/12 text-gold"
                : "border-line bg-panel2 text-mute hover:text-white"
            }`}
          >
            Good value
          </button>
        )}
      </div>

      {/* Market families */}
      {shownFamilies.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-line px-4 py-10 text-center">
          <p className="text-sm text-mute">No markets match that filter.</p>
          <button
            onClick={() => {
              setQuery("");
              setHighChanceOnly(false);
              setValueOnly(false);
              setTab("ALL");
            }}
            className="mt-2 rounded-lg border border-line bg-panel2 px-3 py-1.5 text-xs font-medium text-white hover:border-line2"
          >
            Show all {catalog.totalMarkets} markets
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          {shownFamilies.map((fam) => {
            const isClosed = !!collapsed[fam.key];
            const customLimit = lineLimits[fam.key];
            const isExpanded = customLimit !== undefined || isFiltering;
            const multiLine = fam.lines.length > 1;
            const displayLines = multiLine
              ? customLimit !== undefined
                ? fam.lines.slice(0, customLimit)
                : isFiltering
                  ? fam.lines.slice(0, 30)
                  : pickFeaturedLines(fam.lines, 4)
              : fam.lines;
            const hiddenLineCount = fam.lines.length - displayLines.length;

            return (
              <div
                key={fam.key}
                className="overflow-hidden rounded-xl border border-line bg-panel2"
              >
                <button
                  type="button"
                  onClick={() =>
                    setCollapsed((c) => ({ ...c, [fam.key]: !c[fam.key] }))
                  }
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-white">
                        {fam.name}
                      </span>
                      {(tab === "ALL" || tab === "POPULAR" || !!query.trim()) && (
                        <span className="rounded bg-white/6 px-1.5 py-0.5 text-[10px] text-mute">
                          {fam.group}
                        </span>
                      )}
                      {multiLine && (
                        <span className="text-[11px] text-mute tabular">
                          {fam.lines.length} lines
                        </span>
                      )}
                      {fam.hasValue && <ValueTag />}
                    </div>
                    {!isClosed && fam.guide && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-mute">
                        {fam.guide}
                      </p>
                    )}
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-mute transition-transform ${
                      isClosed ? "-rotate-90" : ""
                    }`}
                  />
                </button>

                {!isClosed && (
                  <div className="border-t border-line px-3 py-2.5 sm:px-4">
                    {multiLine ? (
                      <div className="space-y-1.5">
                        {displayLines.map((ln) => (
                          <div
                            key={ln.key}
                            className="flex flex-col gap-1.5 sm:flex-row sm:items-center"
                          >
                            {ln.lineLabel && (
                              <span className="w-20 shrink-0 font-mono text-xs text-mute tabular">
                                {ln.lineLabel}
                              </span>
                            )}
                            <div
                              className={`grid flex-1 gap-1.5 ${
                                ln.outcomes.length === 3
                                  ? "grid-cols-1 sm:grid-cols-3"
                                  : "grid-cols-1 sm:grid-cols-2"
                              }`}
                            >
                              {ln.outcomes.map((o) => (
                                <OutcomeBtn
                                  key={o.id}
                                  outcome={o}
                                  active={isSelected(ln, o)}
                                  disabled={inPlay}
                                  onClick={() => onSelectOutcome(ln, o)}
                                />
                              ))}
                            </div>
                          </div>
                        ))}

                        {fam.lines.length > 4 && (
                          <button
                            type="button"
                            onClick={() =>
                              setLineLimits((prev) => {
                                if (hiddenLineCount <= 0) {
                                  const next = { ...prev };
                                  delete next[fam.key];
                                  return next;
                                }
                                const step = fam.lines.length <= 32 ? fam.lines.length : (prev[fam.key] ?? 0) + 30;
                                return { ...prev, [fam.key]: Math.min(fam.lines.length, step) };
                              })
                            }
                            className="mt-1 w-full rounded-lg py-1.5 text-center text-xs text-mute transition-colors hover:bg-white/5 hover:text-white"
                          >
                            {hiddenLineCount <= 0
                              ? "Show fewer lines"
                              : fam.lines.length <= 32
                                ? `Show all ${fam.lines.length} lines (+${hiddenLineCount} more)`
                                : `Show more (+${Math.min(30, hiddenLineCount)} of ${hiddenLineCount} remaining)`}
                          </button>
                        )}
                      </div>
                    ) : (
                      <SingleMarketGrid
                        market={fam.lines[0]}
                        expanded={isExpanded}
                        isFiltering={isFiltering}
                        inPlay={inPlay}
                        isSelected={(o) => isSelected(fam.lines[0], o)}
                        onSelect={(o) => onSelectOutcome(fam.lines[0], o)}
                        onToggleExpand={() =>
                          setLineLimits((prev) => {
                            const next = { ...prev };
                            if (next[fam.key]) delete next[fam.key];
                            else next[fam.key] = 999;
                            return next;
                          })
                        }
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {remaining > 0 && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + 30)}
              className="w-full rounded-xl border border-line bg-panel2 py-3 text-xs font-medium text-white transition-colors hover:border-line2"
            >
              Show more markets ({remaining} remaining)
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function SingleMarketGrid({
  market,
  expanded,
  isFiltering,
  inPlay,
  isSelected,
  onSelect,
  onToggleExpand,
}: {
  market: CachedCatalogMarket;
  expanded: boolean;
  isFiltering: boolean;
  inPlay: boolean;
  isSelected: (o: CachedCatalogOutcome) => boolean;
  onSelect: (o: CachedCatalogOutcome) => void;
  onToggleExpand: () => void;
}) {
  const many = market.outcomes.length > 6;
  const sorted = useMemo(
    () =>
      many
        ? market.outcomes.slice().sort((a, b) => b.probability - a.probability)
        : market.outcomes,
    [market.outcomes, many],
  );
  const list = many && !expanded ? sorted.slice(0, 6) : sorted;
  const cols =
    market.outcomes.length === 3
      ? "grid-cols-1 sm:grid-cols-3"
      : "grid-cols-1 sm:grid-cols-2";

  return (
    <div>
      <div className={`grid gap-1.5 ${cols}`}>
        {list.map((o) => (
          <OutcomeBtn
            key={o.id}
            outcome={o}
            active={isSelected(o)}
            disabled={inPlay}
            onClick={() => onSelect(o)}
          />
        ))}
      </div>
      {many && !isFiltering && (
        <button
          type="button"
          onClick={onToggleExpand}
          className="mt-1.5 w-full rounded-lg py-1.5 text-center text-xs text-mute transition-colors hover:bg-white/5 hover:text-white"
        >
          {expanded
            ? "Show fewer options"
            : `Show all ${market.outcomes.length} options`}
        </button>
      )}
    </div>
  );
}

function OutcomeBtn({
  outcome,
  active,
  disabled,
  onClick,
}: {
  outcome: CachedCatalogOutcome;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const pct = Math.round(outcome.probability * 100);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={outcome.reason}
      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
        active
          ? "border-volt bg-volt font-semibold text-ink"
          : disabled
            ? "cursor-default border-line bg-ink/50 text-mute"
            : "border-line bg-ink text-body hover:border-line2"
      }`}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
        <span className="truncate">{outcome.desc}</span>
        {!active && outcome.isValue && (
          <span className="shrink-0 rounded bg-gold/15 px-1 py-0.5 text-[10px] font-medium text-gold">
            Value
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2 tabular">
        <span className={`text-[11px] ${active ? "text-ink/70" : "text-mute"}`}>
          {pct >= 1 ? `${pct}%` : "<1%"}
        </span>
        <span
          className={`font-mono font-semibold ${active ? "text-ink" : "text-white"}`}
        >
          {outcome.odds.toFixed(2)}
        </span>
      </span>
    </button>
  );
}
