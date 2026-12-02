export type PlayerCategoryKey =
  | "goalkeeper"
  | "defense"
  | "progression"
  | "playmaking"
  | "attack";

export interface PlayerStatDef {
  key: string; // dokładne typeId z Flashscore GraphQL (epmsdp)
  label: string;
  decimals?: number;
  unit?: string;
}

export const PLAYER_STAT_CATEGORIES: Record<
  PlayerCategoryKey,
  { label: string; isGk?: boolean; stats: PlayerStatDef[] }
> = {
  goalkeeper: {
    label: "Gra bramkarza",
    isGk: true,
    stats: [
      { key: "SAVES_TOTAL", label: "Obrony bramkarza", decimals: 2 },
      { key: "GOALS_CONCEDED", label: "Bramki stracone", decimals: 2 },
      { key: "GOALS_PREVENTED", label: "Zapobiegnięcia utracie gola", decimals: 2 },
      { key: "EXPECTED_GOALS_ON_TARGET_FACED", label: "xGOT przeciwko", decimals: 2 },
      { key: "HIGH_CLAIM_SAVED", label: "Udane przechwyty dośrodkowań", decimals: 2 },
      { key: "PUNCHES_TOTAL", label: "Piąstkowania", decimals: 2 },
      { key: "KEEPER_SWEEPER_TOTAL", label: "Gra jako ostatni obrońca", decimals: 2 },
      { key: "PASSES_ACCURATE", label: "Udane podania", decimals: 1 },
      { key: "LONG_BALLS_ACCURATE", label: "Udane długie podania", decimals: 1 },
      { key: "PASSES_FINAL_THIRD_ACCURATE", label: "Dokładne podania w tercję ataku", decimals: 1 },
      { key: "TOUCHES_TOTAL", label: "Kontakty z piłką", decimals: 1 },
    ],
  },
  defense: {
    label: "Obrona",
    stats: [
      { key: "DUELS_WON", label: "Wygrane pojedynki", decimals: 2 },
      { key: "DUELS_AERIAL_WON", label: "Wygrane pojedynki w powietrzu", decimals: 2 },
      { key: "DUELS_GROUND_WON", label: "Wygrane pojedynki na ziemi", decimals: 2 },
      { key: "TACKLES_WON", label: "Wygrane próby odbioru piłki", decimals: 2 },
      { key: "CHALLENGE_LOST", label: "Minięty dryblingiem", decimals: 2 },
      { key: "FOULS_COMMITTED", label: "Popełnione faule", decimals: 2 },
      { key: "INTERCEPTIONS", label: "Przechwyty", decimals: 2 },
      { key: "CLEARANCES", label: "Wybicia", decimals: 2 },
      { key: "BALL_RECOVERIES", label: "Odzyskane piłki", decimals: 2 },
      { key: "OUTFIELDER_BLOCKS", label: "Bloki graczy z pola", decimals: 2 },
    ],
  },
  progression: {
    label: "Progresja",
    stats: [
      { key: "PASSES_ACCURATE", label: "Udane podania", decimals: 1 },
      { key: "FINAL_THIRD_ENTRIES_SUCCESSFUL", label: "Dokładne podania w tercję ataku", decimals: 1 },
      { key: "LONG_BALLS_ACCURATE", label: "Udane długie podania", decimals: 1 },
      { key: "TOUCHES_TOTAL", label: "Kontakty z piłką", decimals: 1 },
      { key: "PROGRESSIVE_CARRIES", label: "Progresywne rajdy z piłką", decimals: 2 },
      { key: "PROGRESSIVE_PASSES_ACCURATE", label: "Podania progresywne", decimals: 2 },
    ],
  },
  playmaking: {
    label: "Rozgrywanie",
    stats: [
      { key: "KEY_PASSES", label: "Kluczowe podania", decimals: 2 },
      { key: "EXPECTED_ASSISTS", label: "Oczekiwane asysty (xA)", decimals: 2 },
      { key: "BOX_ENTRIES_ACCURATE", label: "Dokładne podania w pole karne", decimals: 2 },
      { key: "PASSES_FINAL_THIRD_ACCURATE", label: "Dokładne podania w tercję ataku", decimals: 1 },
      { key: "CROSSES_ACCURATE", label: "Udane dośrodkowania", decimals: 2 },
      { key: "LAYOFFS_ACCURATE", label: "Udane odegrania", decimals: 2 },
    ],
  },
  attack: {
    label: "Atak",
    stats: [
      { key: "SHOTS_TOTAL", label: "Strzały łącznie", decimals: 2 },
      { key: "EXPECTED_GOALS", label: "Oczekiwane gole (xG)", decimals: 2 },
      { key: "EXPECTED_GOALS_ON_TARGET", label: "xG strzałów celnych (xGOT)", decimals: 2 },
      { key: "SHOTS_ON_TARGET", label: "Strzały celne", decimals: 2 },
      { key: "SHOTS_OFF_TARGET", label: "Strzały niecelne", decimals: 2 },
      { key: "SHOTS_BLOCKED", label: "Strzały zablokowane", decimals: 2 },
      { key: "SHOTS_BOX_IN", label: "Strzały z pola karnego", decimals: 2 },
      { key: "SHOTS_HEAD", label: "Strzały głową", decimals: 2 },
      { key: "TOUCHES_BOX_OPPOSITE", label: "Kontakty w polu karnym przeciwnika", decimals: 2 },
      { key: "DRIBBLES_WON", label: "Udane dryblingi", decimals: 2 },
      { key: "FOULS_SUFFERED", label: "Faule przeciwnika", decimals: 2 },
      { key: "OFFSIDES", label: "Spalone", decimals: 2 },
      { key: "SHOTS_BOX_OUT", label: "Strzały spoza pola karnego", decimals: 2 },
      // W kategorii defense.stats dopisz na końcu:
  { key: "CARDS_TOTAL", label: "Otrzymane kartki", decimals: 2 },
  { key: "CARDS_RED", label: "Czerwone kartki", decimals: 2 },

  // W kategorii playmaking.stats dopisz na początku:
  { key: "ASSISTS_GOAL", label: "Asysty", decimals: 2 },

  // W kategorii attack.stats dopisz na początku:
  { key: "GOALS", label: "Bramki", decimals: 2 },
  { key: "GOALS_OR_ASSISTS", label: "Gol lub asysta", decimals: 2 },
  { key: "GOALS_AND_ASSISTS", label: "Gol i asysta", decimals: 2 },
    ],
  },
};

export type PlayerPositionGroup = "GK" | "DEF" | "MID" | "FWD";

export interface PlayerMatchMeta {
  isStarter: boolean;
  minutes: number | null;
  wasSubbedOff: boolean;
}

export interface PlayerAverageProfile {
  id: string;
  name: string;
  number?: string;
  isGoalkeeper: boolean;
  position?: PlayerPositionGroup;
  isStarter: boolean;
  matchesPlayed: number;
  averages: Record<string, number | null>;
  matchStats: Record<string, Record<string, number>>; // matchId -> { statKey: wartość }
  matchMeta?: Record<string, PlayerMatchMeta>; // matchId -> meta występu (start, minuty, zmiana)
}