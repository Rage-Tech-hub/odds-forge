"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import type { MatchDTO } from "@/lib/types";
import { premonitionOf } from "@/lib/premonition";
import MatchCard from "./match-card";

export type SportTab = "ALL" | "FOOTBALL" | "BASKETBALL" | "TABLE_TENNIS";
type SortMode = "kickoff" | "chance" | "value" | "markets";

const SPORT_TABS: { key: SportTab; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "FOOTBALL", label: "Football" },
  { key: "BASKETBALL", label: "Basketball" },
  { key: "TABLE_TENNIS", label: "Table Tennis" },
];

/** Quick SportyBet market switcher per sport category. */
export type QuickMarketOption = {
  key: string;
  label: string;
  markets: string[];
};

const SPORT_MARKETS: Record<SportTab, QuickMarketOption[]> = {
  ALL: [
    { key: "MAIN", label: "Main (1X2 / Winner)", markets: ["1X2", "WINNER"] },
    { key: "TOTAL", label: "Over/Under", markets: ["OU25", "TOTALS", "TT_TOTALS"] },
    { key: "HCP", label: "Handicap / Spread", markets: ["ASIAN_HCP", "HANDICAP", "SPREAD", "TT_HCP"] },
    { key: "PERIOD1", label: "1st Half / Q1 / 1st Game", markets: ["HT_1X2", "Q1_1X2", "G1_WINNER"] },
    { key: "OE", label: "Odd/Even", markets: ["ODD_EVEN"] },
  ],
  FOOTBALL: [
    { key: "1X2", label: "1X2", markets: ["1X2"] },
    { key: "DC", label: "Double Chance", markets: ["DOUBLE_CHANCE"] },
    { key: "OU25", label: "Over/Under 2.5", markets: ["OU25"] },
    { key: "OU15", label: "Over/Under 1.5", markets: ["OU15"] },
    { key: "OU35", label: "Over/Under 3.5", markets: ["OU35"] },
    { key: "BTTS", label: "GG/NG", markets: ["BTTS"] },
    { key: "DNB", label: "Draw No Bet", markets: ["DNB"] },
    { key: "HCP", label: "Handicap", markets: ["HANDICAP"] },
    { key: "AH", label: "Asian Handicap", markets: ["ASIAN_HCP"] },
    { key: "HOU", label: "Home O/U", markets: ["HOME_OU"] },
    { key: "AOU", label: "Away O/U", markets: ["AWAY_OU"] },
    { key: "HT1X2", label: "1st Half 1X2", markets: ["HT_1X2"] },
    { key: "HTOU", label: "1st Half O/U", markets: ["HT_OU"] },
    { key: "CRN", label: "Corners O/U", markets: ["CORNERS_OU"] },
    { key: "BKG", label: "Bookings O/U", markets: ["BOOKINGS_OU"] },
    { key: "COMBO", label: "O/U 2.5 & GG", markets: ["COMBO_OUGG"] },
    { key: "OE", label: "Odd/Even", markets: ["ODD_EVEN"] },
    { key: "HTFT", label: "HT/FT", markets: ["HTFT"] },
  ],
  BASKETBALL: [
    { key: "WIN", label: "Winner (incl. OT)", markets: ["WINNER"] },
    { key: "SPR", label: "Handicap (incl. OT)", markets: ["SPREAD"] },
    { key: "TOT", label: "Over/Under (incl. OT)", markets: ["TOTALS"] },
    { key: "HTOT", label: "Home Points", markets: ["HOME_TOTALS"] },
    { key: "ATOT", label: "Away Points", markets: ["AWAY_TOTALS"] },
    { key: "HT1X2", label: "1st Half 1X2", markets: ["HT_1X2"] },
    { key: "HTSPR", label: "1st Half Handicap", markets: ["HT_SPREAD"] },
    { key: "HTOU", label: "1st Half O/U", markets: ["HT_TOTALS"] },
    { key: "Q1", label: "1st Quarter 1X2", markets: ["Q1_1X2"] },
    { key: "Q1OU", label: "1st Quarter O/U", markets: ["Q1_TOTALS"] },
    { key: "Q1SPR", label: "1st Quarter Hcp", markets: ["Q1_SPREAD"] },
    { key: "OE", label: "Odd/Even", markets: ["ODD_EVEN"] },
  ],
  TABLE_TENNIS: [
    { key: "WIN", label: "Winner", markets: ["WINNER"] },
    { key: "TTOT", label: "Total Points", markets: ["TT_TOTALS"] },
    { key: "TTHCP", label: "Point Handicap", markets: ["TT_HCP"] },
    { key: "G1W", label: "1st Game Winner", markets: ["G1_WINNER"] },
    { key: "G1OT", label: "1st Game Total", markets: ["G1_TOTALS"] },
    { key: "G1HCP", label: "1st Game Handicap", markets: ["G1_HCP"] },
    { key: "TTCS", label: "Correct Score", markets: ["TT_CS"] },
    { key: "OE", label: "Odd/Even", markets: ["ODD_EVEN"] },
  ],
};

const SPORT_CATEGORIES_NOTE: Record<SportTab, string> = {
  ALL: "Open any match for every SportyBet market (Main, Goals, Halves, Corners, Cards, Combos, Quarters, Games, Players & Stats).",
  FOOTBALL:
    "Open any football match for all SportyBet tabs: Main (1UP/2UP, Correct Score), Goals, Half, Corners, Bookings, Combo, Players, Shots, Teams & Minutes.",
  BASKETBALL:
    "Open any basketball game for all SportyBet tabs: Main, all Handicap & O/U lines, 1st/2nd Half, Quarters 1–4, Team Points, Player Props, Stats & Specials.",
  TABLE_TENNIS:
    "Open any table tennis match for all SportyBet tabs: Winner, Correct Score, Point Handicap, Total Points, Player Totals, 1st Game Winner/Total/Handicap, Odd/Even & Extra Points.",
};

function topProb(m: MatchDTO) {
  return premonitionOf(m.predictions)?.probability ?? 0;
}
function topEdge(m: MatchDTO) {
  return m.predictions.reduce((acc, b) => Math.max(acc, b.edge), 0);
}

export default function Board({ matches }: { matches: MatchDTO[] }) {
  const [sport, setSport] = useState<SportTab>("ALL");
  const [marketKey, setMarketKey] = useState<string>("MAIN");
  const [league, setLeague] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("kickoff");
  const [valueOnly, setValueOnly] = useState(false);

  const sportCounts = useMemo(() => {
    const c: Record<SportTab, number> = {
      ALL: matches.length,
      FOOTBALL: 0,
      BASKETBALL: 0,
      TABLE_TENNIS: 0,
    };
    for (const m of matches) {
      if (m.sport === "FOOTBALL") c.FOOTBALL++;
      else if (m.sport === "BASKETBALL") c.BASKETBALL++;
      else if (m.sport === "TABLE_TENNIS") c.TABLE_TENNIS++;
    }
    return c;
  }, [matches]);

  const inSport = useMemo(
    () => (sport === "ALL" ? matches : matches.filter((m) => m.sport === sport)),
    [matches, sport],
  );

  const marketOptions = useMemo(() => {
    const opts = SPORT_MARKETS[sport];
    // Show options that exist on at least one match in this view (always keep first)
    return opts.filter(
      (opt, idx) =>
        idx === 0 ||
        inSport.some((m) =>
          m.predictions.some((p) => opt.markets.includes(p.market)),
        ),
    );
  }, [sport, inSport]);

  const activeMarket =
    marketOptions.find((o) => o.key === marketKey) ?? marketOptions[0];

  const leagues = useMemo(() => {
    const map = new Map<string, number>();
    inSport.forEach((m) => map.set(m.league, (map.get(m.league) ?? 0) + 1));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [inSport]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = inSport.slice();
    if (league !== "ALL") list = list.filter((m) => m.league === league);
    if (valueOnly) list = list.filter((m) => m.predictions.some((p) => p.isValue));
    if (q) {
      list = list.filter(
        (m) =>
          m.homeTeam.toLowerCase().includes(q) ||
          m.awayTeam.toLowerCase().includes(q) ||
          m.league.toLowerCase().includes(q) ||
          m.country.toLowerCase().includes(q),
      );
    }
    if (sort === "chance") list.sort((a, b) => topProb(b) - topProb(a));
    else if (sort === "value") list.sort((a, b) => topEdge(b) - topEdge(a));
    else if (sort === "markets")
      list.sort((a, b) => b.totalMarketSize - a.totalMarketSize);
    else
      list.sort(
        (a, b) => new Date(a.kickOff).getTime() - new Date(b.kickOff).getTime(),
      );
    return list;
  }, [inSport, league, query, sort, valueOnly]);

  const changeSport = (next: SportTab) => {
    setSport(next);
    setMarketKey(SPORT_MARKETS[next][0].key);
    setLeague("ALL");
  };

  const resetFilters = () => {
    setSport("ALL");
    setMarketKey("MAIN");
    setLeague("ALL");
    setQuery("");
    setValueOnly(false);
    setSort("kickoff");
  };

  return (
    <section id="board" className="scroll-mt-20">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-tight text-white">
          Today&apos;s matches
        </h2>
        <span className="text-xs text-mute">
          Switch markets below or tap &ldquo;All markets&rdquo; on any match
        </span>
      </div>

      {/* Sport tabs + search/filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap gap-1">
          {SPORT_TABS.map((t) => {
            const count = sportCounts[t.key];
            if (t.key !== "ALL" && count === 0) return null;
            const active = sport === t.key;
            return (
              <button
                key={t.key}
                onClick={() => changeSport(t.key)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-volt text-ink"
                    : "text-mute hover:bg-panel hover:text-white"
                }`}
              >
                {t.label}
                <span
                  className={`ml-1.5 text-xs tabular ${
                    active ? "text-ink/60" : "text-mute/70"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:flex-initial">
          <div className="relative min-w-[170px] flex-1 sm:w-48 sm:flex-initial">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-mute" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search team or league"
              aria-label="Search team or league"
              className="w-full rounded-lg border border-line bg-panel py-1.5 pr-7 pl-8 text-xs text-white outline-none transition-colors placeholder:text-mute focus:border-line2"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 text-mute hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={league}
            onChange={(e) => setLeague(e.target.value)}
            aria-label="Filter by league"
            className="max-w-[170px] rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-body outline-none focus:border-line2"
          >
            <option value="ALL">All leagues ({inSport.length})</option>
            {leagues.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
            aria-label="Sort matches"
            className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-body outline-none focus:border-line2"
          >
            <option value="kickoff">Soonest first</option>
            <option value="markets">Most markets</option>
            <option value="chance">Safest pick first</option>
            <option value="value">Best value first</option>
          </select>

          <button
            onClick={() => setValueOnly((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              valueOnly
                ? "border-gold/50 bg-gold/12 text-gold"
                : "border-line bg-panel text-mute hover:text-white"
            }`}
          >
            Value only
          </button>
        </div>
      </div>

      {/* Minimalist quick market switcher for the selected sport */}
      <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
        <span className="mr-1 shrink-0 text-xs text-mute">Market:</span>
        {marketOptions.map((opt) => {
          const active = activeMarket?.key === opt.key;
          return (
            <button
              key={opt.key}
              onClick={() => setMarketKey(opt.key)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs transition-colors ${
                active
                  ? "border-volt/50 bg-volt/12 font-medium text-volt"
                  : "border-line bg-panel text-mute hover:border-line2 hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs text-mute/80">{SPORT_CATEGORIES_NOTE[sport]}</p>

      {filtered.length === 0 ? (
        <div className="panel mt-4 flex flex-col items-center gap-2 py-14 text-center">
          <p className="text-sm text-mute">No matches fit those filters.</p>
          <button
            onClick={resetFilters}
            className="mt-1 rounded-lg border border-line bg-panel2 px-3 py-1.5 text-xs font-medium text-white hover:border-line2"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {filtered.map((m) => (
            <MatchCard
              key={m.id}
              match={m}
              displayMarkets={activeMarket.markets}
              displayLabel={activeMarket.label}
            />
          ))}
        </div>
      )}
    </section>
  );
}
