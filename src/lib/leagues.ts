// League ranking shared by the feed sync and the prompt engine.

export const TOP_LEAGUES: [RegExp, number][] = [
  [/champions league/i, 100],
  [/europa league/i, 96],
  [/conference league/i, 92],
  [/premier league/i, 98],
  [/la liga|primera/i, 94],
  [/serie a/i, 93],
  [/bundesliga/i, 92],
  [/ligue 1/i, 90],
  [/eredivisie/i, 86],
  [/primeira|liga portugal/i, 85],
  [/fa cup|carabao|efl|championship/i, 84],
  [/copa del rey|coppa italia|dfb/i, 82],
  [/süper lig|super lig/i, 80],
  [/world cup|euro |nations league/i, 88],
  [/copa libertadores|sudamericana/i, 78],
  [/brasileir|serie a brazil/i, 78],
  [/mls|major league/i, 74],
  [/ligue 2|serie b|2\. bundesliga|segunda/i, 72],
  // basketball
  [/\bnba\b/i, 96],
  [/euroleague/i, 90],
  [/eurocup|acb|bbl|lega basket/i, 80],
  [/wnba/i, 76],
  [/eurobasket|fibа|fiba/i, 72],
  // table tennis
  [/wtt|ittf|world table tennis/i, 62],
  [/challenger series/i, 58],
];

export const LOW_TIER =
  /(u1[0-9]|u2[0-9]|youth|reserve|\bres\b|women|amateur|\bwnfc\b)/i;

export function leaguePriority(
  league: string,
  home: string,
  away: string,
): number {
  if (LOW_TIER.test(league) || LOW_TIER.test(home) || LOW_TIER.test(away))
    return 15;
  for (const [re, score] of TOP_LEAGUES) if (re.test(league)) return score;
  return 55;
}

export const LEAGUE_CODES: [RegExp, string][] = [
  [/champions league/i, "UCL"],
  [/europa league(?!.*conference)/i, "UEL"],
  [/conference league/i, "UECL"],
  [/premier league/i, "EPL"],
  [/championship/i, "EFL"],
  [/la liga|primera división/i, "LAL"],
  [/serie a/i, "SEA"],
  [/bundesliga/i, "BUN"],
  [/ligue 1/i, "LG1"],
  [/eredivisie/i, "ERE"],
  [/primeira|liga portugal/i, "POR"],
  [/nations league/i, "UNL"],
  [/süper lig|super lig/i, "TSL"],
];
