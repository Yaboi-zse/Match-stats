export type StatValue = number | null;
export type CompetitionType = "league" | "domestic_cup" | "international_cup";
export interface MatchStat {
  id: string;
  date: string;
  opponent: string;
  isHome?: boolean;
  competition?: string;
  competitionType?: CompetitionType;
  result: "W" | "D" | "L";
  score: string;
  goals: number;

  // Top & Strzały
  xg: StatValue;
  xgot: StatValue;
  possession: StatValue;
  shots: StatValue;
  shotsOnTarget: StatValue;
  shotsOffTarget: StatValue;
  blockedShots: StatValue;
  shotsInsideBox: StatValue;
  shotsOutsideBox: StatValue;
  hitWoodwork: StatValue;
  headedGoals: StatValue;

  // Atak
  bigChances: StatValue;
  corners: StatValue;
  touchesInOppBox: StatValue;
  accurateThroughBalls: StatValue;
  offsides: StatValue;
  freeKicks: StatValue;

  // Podania
  passes: StatValue;
  passAccuracy: StatValue;
  longBalls: StatValue;
  passesInFinalThird: StatValue;
  crosses: StatValue;
  xa: StatValue;
  throwIns: StatValue;

  // Obrona
  fouls: StatValue;
  yellowCards: StatValue;
  tackles: StatValue;
  duelsWon: StatValue;
  clearances: StatValue;
  interceptions: StatValue;
  errorsLeadingToShot: StatValue;
  errorsLeadingToGoal: StatValue;

  // Statystyki bramkarza
  gkSaves: StatValue;
  xgotFaced: StatValue;
  goalsPrevented: StatValue;
  goalKicks: StatValue;
}

export interface UpcomingMatch {
  id: string;
  date: string;
  time: string;
  opponent: string;
  opponentId?: string;
  opponentSlug?: string;
  isHome: boolean;
  competition: string;
  competitionType?: CompetitionType;
}

export interface TeamData {
  id: string;
  name: string;
  league: string;
  color: string;
  matches: MatchStat[];
  fixtures?: UpcomingMatch[];
}

export type StatKey = Exclude<
  keyof MatchStat,
  | "id"
  | "date"
  | "opponent"
  | "isHome"
  | "competition"
  | "competitionType"
  | "result"
  | "score"
  | "goals"
>;

export type StatCategoryKey =
  | "top"
  | "shots"
  | "attack"
  | "passes"
  | "defense"
  | "goalkeeper";

export const STAT_CATEGORIES: Record<
  StatCategoryKey,
  { label: string; keys: StatKey[] }
> = {
  top: {
    label: "Top statystyki",
    keys: [
      "xg",
      "possession",
      "shots",
      "shotsOnTarget",
      "bigChances",
      "corners",
      "passes",
      "yellowCards",
    ],
  },
  shots: {
    label: "Strzały",
    keys: [
      "xg",
      "xgot",
      "shots",
      "shotsOnTarget",
      "shotsOffTarget",
      "blockedShots",
      "shotsInsideBox",
      "shotsOutsideBox",
      "hitWoodwork",
      "headedGoals",
    ],
  },
  attack: {
    label: "Atak",
    keys: [
      "bigChances",
      "corners",
      "touchesInOppBox",
      "accurateThroughBalls",
      "offsides",
      "freeKicks",
    ],
  },
  passes: {
    label: "Podania",
    keys: [
      "passes",
      "longBalls",
      "passesInFinalThird",
      "crosses",
      "xa",
      "throwIns",
    ],
  },
  defense: {
    label: "Obrona",
    keys: [
      "fouls",
      "tackles",
      "duelsWon",
      "clearances",
      "interceptions",
      "errorsLeadingToShot",
      "errorsLeadingToGoal",
    ],
  },
  goalkeeper: {
    label: "Statystyki bramkarza",
    keys: ["gkSaves", "xgotFaced", "goalsPrevented", "goalKicks"],
  },
};

export const STAT_LABELS: Record<
  StatKey,
  { label: string; unit?: string; decimals?: number }
> = {
  xg: { label: "Oczekiwane gole (xG)", decimals: 2 },
  xgot: { label: "xG na bramkę (xGOT)", decimals: 2 },
  possession: { label: "Posiadanie piłki", unit: "%", decimals: 1 },
  shots: { label: "Strzały łącznie", decimals: 1 },
  shotsOnTarget: { label: "Strzały na bramkę", decimals: 1 },
  shotsOffTarget: { label: "Strzały niecelne", decimals: 1 },
  blockedShots: { label: "Strzały zablokowane", decimals: 1 },
  shotsInsideBox: { label: "Strzały z pola karnego", decimals: 1 },
  shotsOutsideBox: { label: "Strzały spoza pola karnego", decimals: 1 },
  hitWoodwork: { label: "Strzał w poprzeczkę", decimals: 2 },
  headedGoals: { label: "Bramki strzelone głową", decimals: 2 },

  bigChances: { label: "Wielkie szanse", decimals: 1 },
  corners: { label: "Rzuty rożne", decimals: 1 },
  touchesInOppBox: { label: "Kontakty w polu karnym przeciwnika", decimals: 1 },
  accurateThroughBalls: { label: "Celne podania prostopadłe", decimals: 1 },
  offsides: { label: "Spalone", decimals: 1 },
  freeKicks: { label: "Rzuty wolne", decimals: 1 },

  passes: { label: "Podania", decimals: 0 },
  passAccuracy: { label: "Celność podań", unit: "%", decimals: 1 },
  longBalls: { label: "Długie podania", decimals: 1 },
  passesInFinalThird: {
    label: "Podania w strefę obrony przeciwnika",
    decimals: 1,
  },
  crosses: { label: "Dośrodkowania", decimals: 1 },
  xa: { label: "Oczekiwane asysty (xA)", decimals: 2 },
  throwIns: { label: "Wrzuty z autu", decimals: 1 },

  fouls: { label: "Faule", decimals: 1 },
  yellowCards: { label: "Żółte kartki", decimals: 1 },
  tackles: { label: "Próby odbioru piłki", decimals: 1 },
  duelsWon: { label: "Wygrane pojedynki", decimals: 1 },
  clearances: { label: "Wybicia", decimals: 1 },
  interceptions: { label: "Przechwyty", decimals: 1 },
  errorsLeadingToShot: { label: "Błędy skutkujące strzałem", decimals: 2 },
  errorsLeadingToGoal: { label: "Błędy skutkujące golem", decimals: 2 },

  gkSaves: { label: "Obrony bramkarza", decimals: 1 },
  xgotFaced: { label: "xGOT przeciw", decimals: 2 },
  goalsPrevented: { label: "Zapobiegnięcia utracie gola", decimals: 2 },
  goalKicks: { label: "Wykopy od bramki", decimals: 1 },
};

export function calculateAverages(
  matches: MatchStat[]
): Record<StatKey, StatValue> {
  const keys = Object.keys(STAT_LABELS) as StatKey[];
  const result = {} as Record<StatKey, StatValue>;

  for (const key of keys) {
    const validValues = matches
      .map((m) => m[key])
      .filter((v): v is number => typeof v === "number");

    if (validValues.length === 0) {
      result[key] = null;
      continue;
    }

    const avg = validValues.reduce((sum, v) => sum + v, 0) / validValues.length;
    const decimals = STAT_LABELS[key].decimals ?? 1;
    result[key] = +avg.toFixed(decimals);
  }

  return result;
}