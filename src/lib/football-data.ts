// src/lib/football-data.ts
// Server-only. Reads API_FOOTBALL_KEY, so never import it into a client component.

const BASE = "https://v3.football.api-sports.io";
const CACHE_MS = 24 * 60 * 60 * 1000;
const DAILY_REQUEST_GUARD = 90; // Free plan allows 100/day; keep a margin.

export type ApiFixture = {
  fixture: {
    id: number;
    date: string;
    timestamp: number;
    status: { short: string };
  };
  league: { id: number; name: string; season: number; round: string };
  teams: {
    home: { id: number; name: string; winner: boolean | null };
    away: { id: number; name: string; winner: boolean | null };
  };
  goals: { home: number | null; away: number | null };
};

// Premier League club IDs (API-Football, league 39). Aliases are normalised before matching.
const TEAM_ALIASES: Record<number, string[]> = {
  33: ["manchester united", "man united", "man utd"],
  34: ["newcastle", "newcastle united"],
  35: ["bournemouth", "afc bournemouth"],
  36: ["fulham"],
  39: ["wolves", "wolverhampton", "wolverhampton wanderers"],
  40: ["liverpool"],
  41: ["southampton"],
  42: ["arsenal"],
  45: ["everton"],
  46: ["leicester", "leicester city"],
  47: ["tottenham", "tottenham hotspur", "spurs"],
  48: ["west ham", "west ham united"],
  49: ["chelsea"],
  50: ["manchester city", "man city"],
  51: ["brighton", "brighton and hove albion", "brighton hove albion"],
  52: ["crystal palace"],
  55: ["brentford"],
  57: ["ipswich", "ipswich town"],
  65: ["nottingham forest", "nott m forest", "nottm forest"],
  66: ["aston villa"],
};

function normalise(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(fc|afc)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ALIAS_INDEX = new Map<string, number>();
for (const [id, names] of Object.entries(TEAM_ALIASES)) {
  for (const n of names) ALIAS_INDEX.set(normalise(n), Number(id));
}

/** Returns the API-Football team ID, or null if the name isn't confidently known. */
export function resolveTeamId(sportyName: string): number | null {
  return ALIAS_INDEX.get(normalise(sportyName)) ?? null;
}

// ---- Cache and request guard (in memory; move to a database table before scaling) ----

const cache = new Map<string, { at: number; value: ApiFixture[] }>();
let guardDay = "";
let guardCount = 0;

function spendRequest(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== guardDay) {
    guardDay = today;
    guardCount = 0;
  }
  if (guardCount >= DAILY_REQUEST_GUARD) return false;
  guardCount++;
  return true;
}

export type H2HFetch =
  | { ok: true; meetings: ApiFixture[]; cached: boolean }
  | { ok: false; reason: "no-key" | "unavailable" | "quota" };

/** Head-to-head meetings for two teams. Cached 24h per pair. */
export async function getHeadToHead(teamA: number, teamB: number): Promise<H2HFetch> {
  const key = process.env.API_FOOTBALL_KEY;
  if (!key) return { ok: false, reason: "no-key" };

  const [lo, hi] = teamA < teamB ? [teamA, teamB] : [teamB, teamA];
  const cacheKey = `h2h:${lo}-${hi}`;

  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return { ok: true, meetings: hit.value, cached: true };
  }

  if (!spendRequest()) return { ok: false, reason: "quota" };

  try {
    const res = await fetch(`${BASE}/fixtures/headtohead?h2h=${lo}-${hi}`, {
      headers: { "x-apisports-key": key },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, reason: "unavailable" };

    const json = (await res.json()) as {
      errors?: unknown;
      response?: ApiFixture[];
    };
    const errs = json.errors;
    const hasErrors = Array.isArray(errs)
      ? errs.length > 0
      : !!errs && Object.keys(errs as object).length > 0;
    if (hasErrors) return { ok: false, reason: "unavailable" };

    const meetings = json.response ?? [];
    cache.set(cacheKey, { at: Date.now(), value: meetings });
    return { ok: true, meetings, cached: false };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

// ---- Summary ----

export type H2HSummary = {
  sample: number;          // finished meetings in normal time (FT only)
  homeWins: number;        // wins for the SportyBet home team
  draws: number;
  awayWins: number;        // wins for the SportyBet away team
  avgGoals: number;
  over25Rate: number;      // 0 to 1
  bttsRate: number;        // 0 to 1
  recent: {
    date: string;
    home: string;
    away: string;
    score: string;
    competition: string;
  }[];
};

/**
 * Summarises past meetings from the perspective of the SportyBet home team.
 * Only FT results count, so cup games decided on extra time or penalties
 * don't distort the win and draw counts.
 */
export function summariseH2H(meetings: ApiFixture[], sportyHomeId: number): H2HSummary {
  const done = meetings
    .filter(
      (m) =>
        m.fixture.status.short === "FT" &&
        m.goals.home !== null &&
        m.goals.away !== null,
    )
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp);

  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let goals = 0;
  let over25 = 0;
  let btts = 0;

  for (const m of done) {
    const h = m.goals.home as number;
    const a = m.goals.away as number;
    const sportyIsApiHome = m.teams.home.id === sportyHomeId;
    const ours = sportyIsApiHome ? h : a;
    const theirs = sportyIsApiHome ? a : h;

    if (ours > theirs) homeWins++;
    else if (ours < theirs) awayWins++;
    else draws++;

    goals += h + a;
    if (h + a > 2) over25++;
    if (h > 0 && a > 0) btts++;
  }

  const n = done.length;
  return {
    sample: n,
    homeWins,
    draws,
    awayWins,
    avgGoals: n ? Math.round((goals / n) * 100) / 100 : 0,
    over25Rate: n ? over25 / n : 0,
    bttsRate: n ? btts / n : 0,
    recent: done.slice(0, 5).map((m) => ({
      date: m.fixture.date.slice(0, 10),
      home: m.teams.home.name,
      away: m.teams.away.name,
      score: `${m.goals.home}-${m.goals.away}`,
      competition: m.league.name,
    })),
  };
}