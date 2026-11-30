// ─────────────────────────────────────────────────────────────
// Curated team intelligence database + today's fixture list.
// Ratings are goals-per-game style metrics used by the Poisson
// engine; positions/points reflect a plausible mid-season table.
// ─────────────────────────────────────────────────────────────

import type { MatchStats } from "@/db/schema";

export type TeamDef = {
  name: string;
  short: string;
  color: string;
  attack: number;
  defense: number; // conceded per game
  xg: number;
  form: string; // last 5, oldest → newest
  pos: number;
  pts: number;
  played: number;
  cleanSheets: number;
  btts: number; // % of matches
  over25: number; // % of matches
  corners: number;
  cards: number;
  injuries: string[];
};

export const TEAMS: Record<string, TeamDef> = {
  // ── Premier League ──
  ARS: { name: "Arsenal", short: "ARS", color: "#FF4D4C", attack: 2.2, defense: 0.8, xg: 2.1, form: "WWDWW", pos: 1, pts: 36, played: 15, cleanSheets: 8, btts: 40, over25: 60, corners: 6.9, cards: 1.5, injuries: ["Gabriel Jesus — knee knock (doubt)", "Jurriën Timber — calf (out)"] },
  CHE: { name: "Chelsea", short: "CHE", color: "#4A78FF", attack: 1.9, defense: 1.2, xg: 1.9, form: "WDLWW", pos: 4, pts: 28, played: 15, cleanSheets: 5, btts: 60, over25: 67, corners: 6.1, cards: 2.2, injuries: ["Reece James — hamstring (out)", "Roméo Lavia — thigh (doubt)"] },
  LIV: { name: "Liverpool", short: "LIV", color: "#F95D78", attack: 2.3, defense: 1.0, xg: 2.3, form: "WWWDL", pos: 2, pts: 33, played: 15, cleanSheets: 6, btts: 53, over25: 73, corners: 7.2, cards: 1.9, injuries: ["Ibrahima Konaté — knee (out)", "Diogo Jota — hip (doubt)"] },
  TOT: { name: "Tottenham", short: "TOT", color: "#DFE7F5", attack: 1.8, defense: 1.5, xg: 1.8, form: "LWWDW", pos: 7, pts: 24, played: 15, cleanSheets: 3, btts: 67, over25: 73, corners: 6.4, cards: 2.6, injuries: ["Micky van de Ven — hamstring (out)", "Guglielmo Vicario — ankle (out)"] },
  MCI: { name: "Man City", short: "MCI", color: "#6CABDD", attack: 2.1, defense: 1.1, xg: 2.2, form: "WWDWL", pos: 3, pts: 30, played: 15, cleanSheets: 6, btts: 60, over25: 67, corners: 7.6, cards: 1.4, injuries: ["Rodri — groin (doubt)", "Mateo Kovačić — muscle (out)"] },
  AVL: { name: "Aston Villa", short: "AVL", color: "#C77BA5", attack: 1.6, defense: 1.3, xg: 1.6, form: "WDWLW", pos: 6, pts: 25, played: 15, cleanSheets: 5, btts: 60, over25: 60, corners: 5.6, cards: 2.0, injuries: ["Tyrone Mings — knee (out)", "Boubacar Kamara — ankle (doubt)"] },

  // ── La Liga ──
  BAR: { name: "Barcelona", short: "BAR", color: "#C7346E", attack: 2.5, defense: 1.0, xg: 2.5, form: "WLWWW", pos: 1, pts: 40, played: 15, cleanSheets: 6, btts: 60, over25: 80, corners: 6.8, cards: 1.7, injuries: ["Ter Stegen — shoulder (out)", "Pau Cubarsí — ankle (doubt)"] },
  SEV: { name: "Sevilla", short: "SEV", color: "#EDE7D6", attack: 1.2, defense: 1.5, xg: 1.2, form: "DLLWL", pos: 13, pts: 16, played: 15, cleanSheets: 4, btts: 53, over25: 47, corners: 4.6, cards: 2.9, injuries: ["Suso — knee (out)", "Djibril Sow — muscle (doubt)"] },
  RMA: { name: "Real Madrid", short: "RMA", color: "#E8C468", attack: 2.2, defense: 1.0, xg: 2.2, form: "WWWWD", pos: 2, pts: 36, played: 15, cleanSheets: 7, btts: 47, over25: 67, corners: 6.3, cards: 1.8, injuries: ["Éder Militão — ACL (out)", "Dani Carvajal — knee (out)", "Thibaut Courtois — thigh (doubt)"] },
  VIL: { name: "Villarreal", short: "VIL", color: "#F6E04D", attack: 1.7, defense: 1.4, xg: 1.7, form: "WWLWD", pos: 5, pts: 27, played: 15, cleanSheets: 4, btts: 60, over25: 67, corners: 5.4, cards: 2.4, injuries: ["Juan Foyth — hamstring (out)", "Alfonso Pedraza — calf (doubt)"] },
  ATM: { name: "Atlético Madrid", short: "ATM", color: "#F2594B", attack: 1.8, defense: 0.9, xg: 1.7, form: "WWDWW", pos: 3, pts: 32, played: 15, cleanSheets: 8, btts: 40, over25: 40, corners: 5.9, cards: 2.5, injuries: ["Thomas Lemar — ankle (out)", "César Azpilicueta — muscle (doubt)"] },
  ATH: { name: "Athletic Club", short: "ATH", color: "#C9485A", attack: 1.4, defense: 1.1, xg: 1.4, form: "DWDWW", pos: 6, pts: 25, played: 15, cleanSheets: 6, btts: 47, over25: 40, corners: 5.2, cards: 2.7, injuries: ["Oihan Sancet — knock (doubt)", "Yuri Berchiche — hamstring (out)"] },

  // ── Serie A ──
  INT: { name: "Inter", short: "INT", color: "#4D9BFF", attack: 2.1, defense: 0.8, xg: 2.1, form: "WWWWD", pos: 1, pts: 34, played: 15, cleanSheets: 9, btts: 40, over25: 53, corners: 6.2, cards: 1.8, injuries: ["Benjamin Pavard — ankle (doubt)", "Piotr Zieliński — muscle (out)"] },
  FIO: { name: "Fiorentina", short: "FIO", color: "#9B6BDD", attack: 1.5, defense: 1.1, xg: 1.5, form: "DWDWL", pos: 7, pts: 23, played: 15, cleanSheets: 5, btts: 47, over25: 47, corners: 5.6, cards: 2.2, injuries: ["Rolando Mandragora — knee (out)", "Edin Džeko — calf (doubt)"] },
  NAP: { name: "Napoli", short: "NAP", color: "#5DB9E9", attack: 1.9, defense: 1.0, xg: 1.9, form: "WWWDW", pos: 2, pts: 32, played: 15, cleanSheets: 6, btts: 47, over25: 60, corners: 5.9, cards: 2.1, injuries: ["Frank Anguissa — thigh (out)", "Alessandro Buongiorno — knock (doubt)"] },
  ROM: { name: "Roma", short: "ROM", color: "#E8813C", attack: 1.4, defense: 1.2, xg: 1.4, form: "WDLWD", pos: 6, pts: 24, played: 15, cleanSheets: 5, btts: 47, over25: 40, corners: 5.1, cards: 2.4, injuries: ["Lorenzo Pellegrini — muscle (out)", "Artem Dovbyk — flu (doubt)"] },

  // ── Bundesliga ──
  BAY: { name: "Bayern München", short: "BAY", color: "#FF3D5E", attack: 2.6, defense: 1.0, xg: 2.6, form: "WWWWW", pos: 1, pts: 39, played: 15, cleanSheets: 7, btts: 60, over25: 80, corners: 7.4, cards: 1.6, injuries: ["Jamal Musiala — hamstring (doubt)", "Raphaël Guerreiro — calf (out)"] },
  SGE: { name: "E. Frankfurt", short: "SGE", color: "#E8E4DF", attack: 1.7, defense: 1.4, xg: 1.7, form: "WLWDW", pos: 5, pts: 26, played: 15, cleanSheets: 4, btts: 67, over25: 67, corners: 5.3, cards: 2.3, injuries: ["Mario Götze — knock (doubt)", "Robin Koch — thigh (out)"] },
  BVB: { name: "Dortmund", short: "BVB", color: "#FFD93B", attack: 2.0, defense: 1.3, xg: 2.0, form: "DWLWW", pos: 4, pts: 28, played: 15, cleanSheets: 5, btts: 60, over25: 67, corners: 6.2, cards: 2.0, injuries: ["Niklas Süle — ankle (out)", "Karim Adeyemi — muscle (doubt)"] },
  RBL: { name: "RB Leipzig", short: "RBL", color: "#E84A6F", attack: 1.8, defense: 1.4, xg: 1.8, form: "WDLLW", pos: 7, pts: 24, played: 15, cleanSheets: 4, btts: 67, over25: 67, corners: 5.8, cards: 2.5, injuries: ["Xaver Schlager — knee (out)", "David Raum — ankle (doubt)"] },

  // ── Ligue 1 ──
  PSG: { name: "PSG", short: "PSG", color: "#4A5BE8", attack: 2.4, defense: 0.9, xg: 2.3, form: "WWWWW", pos: 1, pts: 36, played: 14, cleanSheets: 8, btts: 47, over25: 67, corners: 6.9, cards: 1.9, injuries: ["Marquinhos — adductor (doubt)", "Gonçalo Ramos — ankle (out)"] },
  OM: { name: "Marseille", short: "OM", color: "#5FC9F0", attack: 1.8, defense: 1.3, xg: 1.7, form: "LWWDL", pos: 3, pts: 28, played: 14, cleanSheets: 5, btts: 53, over25: 60, corners: 5.7, cards: 2.6, injuries: ["Pau López — shoulder (out)", "Valentin Rongier — knee (doubt)"] },

  // ── Primeira Liga ──
  POR: { name: "Porto", short: "POR", color: "#4D7CFF", attack: 1.9, defense: 0.9, xg: 1.9, form: "WWWDL", pos: 2, pts: 31, played: 14, cleanSheets: 7, btts: 40, over25: 53, corners: 6.5, cards: 2.6, injuries: ["Iván Marcano — ACL (out)", "Marko Grujić — muscle (doubt)"] },
  BEN: { name: "Benfica", short: "BEN", color: "#FF5B5B", attack: 2.0, defense: 1.0, xg: 2.0, form: "DWWWW", pos: 1, pts: 32, played: 14, cleanSheets: 6, btts: 47, over25: 60, corners: 6.8, cards: 2.4, injuries: ["Alexander Bah — knee (out)", "Renato Sanches — thigh (doubt)"] },

  // ── Eredivisie ──
  AJA: { name: "Ajax", short: "AJA", color: "#FF6262", attack: 2.1, defense: 1.2, xg: 2.0, form: "WWWDW", pos: 1, pts: 32, played: 14, cleanSheets: 5, btts: 60, over25: 67, corners: 6.6, cards: 1.8, injuries: ["Brian Brobbey — hamstring (doubt)", "Josip Šutalo — ankle (out)"] },
  FEY: { name: "Feyenoord", short: "FEY", color: "#E6ECF4", attack: 2.0, defense: 1.1, xg: 1.9, form: "WDWWW", pos: 2, pts: 31, played: 14, cleanSheets: 5, btts: 60, over25: 67, corners: 6.1, cards: 2.2, injuries: ["Justin Bijlow — knee (out)", "Calvin Stengs — muscle (doubt)"] },

  // ── Scottish Premiership ──
  CEL: { name: "Celtic", short: "CEL", color: "#43C56B", attack: 2.5, defense: 0.8, xg: 2.4, form: "WWWWW", pos: 1, pts: 34, played: 14, cleanSheets: 8, btts: 53, over25: 73, corners: 7.8, cards: 1.4, injuries: ["Cameron Carter-Vickers — knee (doubt)", "Jota — thigh (out)"] },
  RAN: { name: "Rangers", short: "RAN", color: "#5A8FFF", attack: 1.9, defense: 1.0, xg: 1.9, form: "WWWDD", pos: 2, pts: 31, played: 14, cleanSheets: 6, btts: 47, over25: 60, corners: 6.4, cards: 2.1, injuries: ["John Souttar — hamstring (out)", "Tom Lawrence — knock (doubt)"] },

  // ── Süper Lig ──
  GAL: { name: "Galatasaray", short: "GAL", color: "#FF9B3D", attack: 2.4, defense: 1.0, xg: 2.3, form: "WWWWW", pos: 1, pts: 35, played: 14, cleanSheets: 6, btts: 60, over25: 73, corners: 6.7, cards: 2.3, injuries: ["Mauro Icardi — knee (doubt)", "Ismail Jakobs — muscle (out)"] },
  FEN: { name: "Fenerbahçe", short: "FEN", color: "#F5D541", attack: 2.1, defense: 0.9, xg: 2.2, form: "WWDWW", pos: 2, pts: 34, played: 14, cleanSheets: 7, btts: 47, over25: 67, corners: 6.3, cards: 2.5, injuries: ["Çağlar Söyüncü — thigh (out)", "Fred — knock (doubt)"] },

  // ── Brasileirão ──
  FLA: { name: "Flamengo", short: "FLA", color: "#FF4C4C", attack: 2.0, defense: 1.0, xg: 2.0, form: "WDWWW", pos: 1, pts: 32, played: 15, cleanSheets: 6, btts: 53, over25: 60, corners: 6.3, cards: 2.6, injuries: ["Léo Ortiz — ankle (out)", "Pedro — knock (doubt)"] },
  PAL: { name: "Palmeiras", short: "PAL", color: "#4FCE6E", attack: 1.8, defense: 0.9, xg: 1.8, form: "WDWWD", pos: 2, pts: 31, played: 15, cleanSheets: 8, btts: 40, over25: 47, corners: 5.9, cards: 2.8, injuries: ["Joaquín Piquerez — hamstring (out)", "Raphael Veiga — calf (doubt)"] },
};

export function buildStats(t: TeamDef): MatchStats {
  // Derive a consistent W/D/L split from points
  let won = 0;
  let drawn = 0;
  for (let w = t.played; w >= 0; w--) {
    const d = t.pts - 3 * w;
    if (d >= 0 && w + d <= t.played) {
      won = w;
      drawn = d;
      break;
    }
  }
  return {
    played: t.played,
    won,
    drawn,
    lost: t.played - won - drawn,
    goalsFor: Math.round(t.attack * t.played),
    goalsAgainst: Math.round(t.defense * t.played),
    bttsRate: t.btts,
    over25Rate: t.over25,
    cornersFor: t.corners,
    cardsPerGame: t.cards,
  };
}

// ── Today's fixtures ─────────────────────────────────────────

export type FixtureDef = {
  home: string; // TEAMS key
  away: string;
  league: string;
  leagueCode: string;
  country: string;
  round: string;
  venue: string;
  referee: string;
  offsetMinutes: number; // from seed time
  storyline: string;
};

export const FIXTURES: FixtureDef[] = [
  { home: "ARS", away: "CHE", league: "Premier League", leagueCode: "ENG", country: "England", round: "Matchday 16", venue: "Emirates Stadium", referee: "Michael Oliver", offsetMinutes: -35, storyline: "London derby — first vs fourth with title-race pressure at the top." },
  { home: "LIV", away: "TOT", league: "Premier League", leagueCode: "ENG", country: "England", round: "Matchday 16", venue: "Anfield", referee: "Anthony Taylor", offsetMinutes: 20, storyline: "Anfield hosts the league's most chaotic attack-vs-defence clash." },
  { home: "MCI", away: "AVL", league: "Premier League", leagueCode: "ENG", country: "England", round: "Matchday 16", venue: "Etihad Stadium", referee: "Michael Salisbury", offsetMinutes: 75, storyline: "Villa arrive unbeaten in four; City chase a third straight home win." },
  { home: "BAR", away: "SEV", league: "La Liga", leagueCode: "ESP", country: "Spain", round: "Round 16", venue: "Camp Nou", referee: "Jesús Gil Manzano", offsetMinutes: 140, storyline: "League leaders host a Sevilla side winless in six trips to Catalonia." },
  { home: "RMA", away: "VIL", league: "La Liga", leagueCode: "ESP", country: "Spain", round: "Round 16", venue: "Santiago Bernabéu", referee: "José María Sánchez Martínez", offsetMinutes: 185, storyline: "The Yellow Submarine have scored in nine straight league games." },
  { home: "ATM", away: "ATH", league: "La Liga", leagueCode: "ESP", country: "Spain", round: "Round 16", venue: "Riyadh Air Metropolitano", referee: "Ricardo de Burgos", offsetMinutes: 230, storyline: "Two of Spain's meanest defences; the last four meetings produced 5 goals." },
  { home: "INT", away: "FIO", league: "Serie A", leagueCode: "ITA", country: "Italy", round: "Matchday 16", venue: "San Siro", referee: "Maurizio Mariani", offsetMinutes: 300, storyline: "Leaders Inter pursue a fifth consecutive home clean sheet." },
  { home: "NAP", away: "ROM", league: "Serie A", leagueCode: "ITA", country: "Italy", round: "Matchday 16", venue: "Stadio Diego Armando Maradona", referee: "Marco Guida", offsetMinutes: 380, storyline: "Derby del Sole — Roma have lost their last five visits to Naples." },
  { home: "BAY", away: "SGE", league: "Bundesliga", leagueCode: "GER", country: "Germany", round: "Matchday 15", venue: "Allianz Arena", referee: "Felix Zwayer", offsetMinutes: 450, storyline: "Bayern's perfect run meets Frankfurt's league-best away form." },
  { home: "BVB", away: "RBL", league: "Bundesliga", leagueCode: "GER", country: "Germany", round: "Matchday 15", venue: "Signal Iduna Park", referee: "Daniel Siebert", offsetMinutes: 540, storyline: "Yellow Wall factor: Dortmund unbeaten in 12 at home this season." },
  { home: "PSG", away: "OM", league: "Ligue 1", leagueCode: "FRA", country: "France", round: "Matchday 15", venue: "Parc des Princes", referee: "Clément Turpin", offsetMinutes: 620, storyline: "Le Classique — the fiercest rivalry in French football, round 92." },
  { home: "POR", away: "BEN", league: "Primeira Liga", leagueCode: "POR", country: "Portugal", round: "Round 14", venue: "Estádio do Dragão", referee: "João Pinheiro", offsetMinutes: 720, storyline: "O Clássico — one point separates the rivals at the summit." },
  { home: "AJA", away: "FEY", league: "Eredivisie", leagueCode: "NED", country: "Netherlands", round: "Round 15", venue: "Johan Cruijff ArenA", referee: "Danny Makkelie", offsetMinutes: 810, storyline: "De Klassieker — the last five editions averaged 4.2 goals." },
  { home: "CEL", away: "RAN", league: "Premiership", leagueCode: "SCO", country: "Scotland", round: "Round 18", venue: "Celtic Park", referee: "John Beaton", offsetMinutes: 900, storyline: "Old Firm No. 449 with the title race on a knife edge." },
  { home: "GAL", away: "FEN", league: "Süper Lig", leagueCode: "TUR", country: "Türkiye", round: "Round 16", venue: "RAMS Park", referee: "Halil Umut Meler", offsetMinutes: 1020, storyline: "The Intercontinental Derby — first vs second, separated by a point." },
  { home: "FLA", away: "PAL", league: "Brasileirão", leagueCode: "BRA", country: "Brazil", round: "Round 34", venue: "Maracanã", referee: "Wilton Sampaio", offsetMinutes: 1140, storyline: "A title six-pointer between Brazil's two heavyweights in Rio." },
];
