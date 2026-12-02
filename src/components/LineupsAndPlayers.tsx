"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Clock,
  Flame,
  Loader2,
  MapPin,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import type { MatchStat } from "@/data/mockStats";
import {
  PLAYER_STAT_CATEGORIES,
  type PlayerAverageProfile,
  type PlayerCategoryKey,
  type PlayerPositionGroup,
} from "@/data/playerStats";
import type {
  SuperbetMatchOdd,
  SuperbetPlayerOdd,
} from "@/app/api/superbet-odds/route";
import { matchFlashscoreTipToSuperbet } from "@/lib/matchFlashscoreSuperbet";

interface Props {
  teamName: string;
  opponentName?: string;
  matchDate?: string;
  matches: MatchStat[];
  opponentMatches?: MatchStat[];
  fixtureId?: string;
  venueFilter?: "all" | "home" | "away";
  onVenueFilterChange?: (venue: "all" | "home" | "away") => void;
}

type ActiveTabKey = PlayerCategoryKey | "suggestions";

type SuperbetOddItem = SuperbetPlayerOdd;
interface FlashscoreTipData {
  hasPreview: boolean;
  lang: "pl" | "en";
  bettingTip: string | null;
  highlightedTip: string | null;
  statCorner: string[];
  playersToWatch: string[];
}
const OUTFIELD_TABS: PlayerCategoryKey[] = [
  "defense",
  "progression",
  "playmaking",
  "attack",
];

const SAMPLE_OPTIONS = [5, 10, 15] as const;
const MIN_MINUTES_OPTIONS: { value: 0 | 45 | 60; label: string }[] = [
  { value: 60, label: "Min. 60'" },
  { value: 45, label: "Min. 45'" },
  { value: 0, label: "Wszystkie" },
];

// Rynki zawodników objęte funkcją Super Zmiana w Superbet (zakład przechodzi na zmiennika)
const SUPER_SUB_STAT_KEYS = new Set([
  "SHOTS_TOTAL",
  "SHOTS_ON_TARGET",
  "SHOTS_HEAD",
  "SHOTS_BOX_OUT",
  "FOULS_COMMITTED",
  "FOULS_SUFFERED",
  "OFFSIDES",
  "GOALS",
  "ASSISTS_GOAL",
  "GOALS_OR_ASSISTS",
  "GOALS_AND_ASSISTS",
  "CARDS_TOTAL",
  "CARDS_RED",
]);

interface PlayerContextSummary {
  totalAppearances: number;
  full60Count: number;
  eligibleCount: number;
  startsCount: number;
  subbedOffCount: number;
  avgStartMinutes: number | null;
  subOffPct: number;
  isSuperSubSafe: boolean;
}

function getPlayerMinutes(
  player: PlayerAverageProfile,
  matchId: string
): number | null {
  const fromMeta = player.matchMeta?.[matchId]?.minutes;
  if (typeof fromMeta === "number") return fromMeta;
  const fromStats = player.matchStats?.[matchId]?.MATCH_MINUTES_PLAYED;
  return typeof fromStats === "number" ? fromStats : null;
}

function meetsMinMinutes(
  player: PlayerAverageProfile,
  matchId: string,
  threshold: 0 | 45 | 60
): boolean {
  if (!player.matchStats?.[matchId]) return false;
  if (threshold === 0) return true;
  const mins = getPlayerMinutes(player, matchId);
  return typeof mins === "number" && mins >= threshold;
}

const SKIP_SUGGESTION_KEYS = new Set([
  "EXPECTED_GOALS",
  "EXPECTED_GOALS_ON_TARGET",
  "EXPECTED_GOALS_ON_TARGET_FACED",
  "EXPECTED_ASSISTS",
  "GOALS_PREVENTED",
]);

const POSITION_META: Record<
  PlayerPositionGroup,
  { short: string; full: string; badgeClass: string }
> = {
  GK: {
    short: "BR",
    full: "Bramkarz",
    badgeClass: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  },
  DEF: {
    short: "OBR",
    full: "Obrońca",
    badgeClass: "bg-sky-500/20 text-sky-400 border-sky-500/30",
  },
  MID: {
    short: "POM",
    full: "Pomocnik",
    badgeClass: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  },
  FWD: {
    short: "NAP",
    full: "Napastnik",
    badgeClass: "bg-rose-500/20 text-rose-400 border-rose-500/30",
  },
};

interface BetSuggestion {
  statKey: string;
  label: string;
  categoryLabel: string;
  line: number;
  hits: number;
  total: number;
  pct: number;
  avg: number;
  sbPrice: number;
  isSuperSubProtected: boolean;
  matches: {
    id: string;
    opponent: string;
    isHome: boolean;
    value: number;
    minutes: number | null;
    wasSubbedOff: boolean;
    isHit: boolean;
  }[];
}

function getStatsForPlayerRole(isGoalkeeper: boolean) {
  const keys: PlayerCategoryKey[] = isGoalkeeper
    ? ["goalkeeper"]
    : OUTFIELD_TABS;

  const seen = new Set<string>();
  const list: { key: string; label: string; categoryLabel: string }[] = [];
  for (const catKey of keys) {
    const cat = PLAYER_STAT_CATEGORIES[catKey];
    for (const stat of cat.stats) {
      if (seen.has(stat.key)) continue;
      seen.add(stat.key);
      list.push({
        key: stat.key,
        label: stat.label,
        categoryLabel: cat.label,
      });
    }
  }
  return list;
}

export default function LineupsAndPlayers({
  teamName,
  opponentName,
  matchDate,
  fixtureId,
  venueFilter = "all",
  onVenueFilterChange,
  matches,
  opponentMatches,
}: Props) {
  const [sampleSize, setSampleSize] = useState<5 | 10 | 15>(5);
  const [minMinutes, setMinMinutes] = useState<0 | 45 | 60>(60);
  const [selectedTeam, setSelectedTeam] = useState<"main" | "opponent">("main");
  const [rateMode, setRateMode] = useState<"perMatch" | "per90">("perMatch");
  const [players, setPlayers] = useState<PlayerAverageProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTabKey>("suggestions");
  const [isLoading, setIsLoading] = useState(false);

  // Stan sprawdzarki linii Over/Under
  const [lineStatKey, setLineStatKey] = useState<string>("SHOTS_TOTAL");
  const [lineValue, setLineValue] = useState<number>(1.5);
  const [lineDir, setLineDir] = useState<"over" | "under">("over");
  const [fsTip, setFsTip] = useState<FlashscoreTipData | null>(null);
  const [showFsDetails, setShowFsDetails] = useState(false);

  useEffect(() => {
    if (!fixtureId) {
      setFsTip(null);
      return;
    }

    let cancelled = false;
    setFsTip(null);
    setShowFsDetails(false);

    fetch(`/api/flashscore-tips?matchId=${encodeURIComponent(fixtureId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.hasPreview) {
          setFsTip(data);
        } else if (!cancelled) {
          setFsTip(null);
        }
      })
      .catch(() => {
        if (!cancelled) setFsTip(null);
      });

    return () => {
      cancelled = true;
    };
  }, [fixtureId]);
  // Kursy z Superbet
  const [superbetOdds, setSuperbetOdds] = useState<SuperbetOddItem[]>([]);
  const [superbetMatchOdds, setSuperbetMatchOdds] = useState<
    SuperbetMatchOdd[]
  >([]);
  const [superbetTeams, setSuperbetTeams] = useState<{
    home: string;
    away: string;
  }>({ home: "", away: "" });
const hasOpponent = Boolean(
    opponentName && opponentMatches && opponentMatches.length > 0
  );

  // Jeśli zmienisz mecz lub zniknie rywal, wróć na główną drużynę
  useEffect(() => {
    if (!hasOpponent) setSelectedTeam("main");
  }, [hasOpponent, teamName, opponentName]);

  const displayedTeamName =
    selectedTeam === "opponent" && opponentName ? opponentName : teamName;

  const displayedMatches =
    selectedTeam === "opponent" && opponentMatches ? opponentMatches : matches;

  // Synchronizacja filtra Dom / Wyjazd (dla rywala w parze meczowej miejsce gry jest lustrzane)
  const effectiveVenue: "all" | "home" | "away" =
    venueFilter === "all"
      ? "all"
      : selectedTeam === "opponent"
      ? venueFilter === "home"
        ? "away"
        : "home"
      : venueFilter;

  const handleVenueChange = (nextEffective: "all" | "home" | "away") => {
    if (!onVenueFilterChange) return;
    if (nextEffective === "all") {
      onVenueFilterChange("all");
    } else if (selectedTeam === "opponent") {
      onVenueFilterChange(nextEffective === "home" ? "away" : "home");
    } else {
      onVenueFilterChange(nextEffective);
    }
  };

  const sortedDisplayedMatches = useMemo(
    () => [...displayedMatches].sort((a, b) => a.date.localeCompare(b.date)),
    [displayedMatches]
  );

  const latestOverallMatch =
    sortedDisplayedMatches.length > 0
      ? sortedDisplayedMatches[sortedDisplayedMatches.length - 1]
      : null;

  const recentMatches = useMemo(() => {
    const filtered = sortedDisplayedMatches.filter((m) => {
      if (effectiveVenue === "home") return m.isHome === true;
      if (effectiveVenue === "away") return m.isHome === false;
      return true;
    });
    return filtered.slice(-sampleSize);
  }, [sortedDisplayedMatches, effectiveVenue, sampleSize]);

  const matchIdsKey = recentMatches.map((m) => m.id).join(",");
  const sidesKey = recentMatches
    .map((m) => (m.isHome ? "home" : "away"))
    .join(",");
  const rosterMatchId = latestOverallMatch?.id ?? "";
  const rosterSide = latestOverallMatch?.isHome ? "home" : "away";

  // Pobieranie składów i statystyk zawodników z Flashscore
  useEffect(() => {
    if (!matchIdsKey) {
      setPlayers([]);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    const params = new URLSearchParams({
      matchIds: matchIdsKey,
      sides: sidesKey,
    });
    if (rosterMatchId) {
      params.set("rosterMatchId", rosterMatchId);
      params.set("rosterSide", rosterSide);
    }

    fetch(`/api/player-stats?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const list: PlayerAverageProfile[] = Array.isArray(data.players)
          ? data.players
          : [];
        setPlayers(list);
        if (list.length > 0) {
          setSelectedId((prev) =>
            prev && list.some((p) => p.id === prev) ? prev : list[0].id
          );
        }
      })
      .catch(() => {
        if (!cancelled) setPlayers([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [matchIdsKey, sidesKey, rosterMatchId, rosterSide]);

  // Pobieranie kursów Superbet dla aktualnego meczu
  useEffect(() => {
    if (!teamName || !opponentName) {
      setSuperbetOdds([]);
      setSuperbetMatchOdds([]);
      setSuperbetTeams({ home: "", away: "" });
      return;
    }

    let cancelled = false;
    setSuperbetOdds([]);
    setSuperbetMatchOdds([]);
    setSuperbetTeams({ home: "", away: "" });

    const params = new URLSearchParams({
      homeName: teamName,
      awayName: opponentName,
    });
    if (matchDate) params.set("date", matchDate);

    fetch(`/api/superbet-odds?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setSuperbetOdds(Array.isArray(data.odds) ? data.odds : []);
        setSuperbetMatchOdds(
          Array.isArray(data.matchOdds) ? data.matchOdds : []
        );
        setSuperbetTeams({
          home: typeof data.homeTeam === "string" ? data.homeTeam : "",
          away: typeof data.awayTeam === "string" ? data.awayTeam : "",
        });
      })
      .catch(() => {
        if (cancelled) return;
        setSuperbetOdds([]);
        setSuperbetMatchOdds([]);
        setSuperbetTeams({ home: "", away: "" });
      });

    return () => {
      cancelled = true;
    };
  }, [teamName, opponentName, matchDate]);

  const getSuperbetOddsForPlayer = useCallback(
    (playerName: string, statKey: string): SuperbetOddItem[] => {
      if (superbetOdds.length === 0) return [];
      const norm = playerName
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/ł/g, "l")
        .replace(/ß/g, "ss")
        .replace(/[^a-z\s]/g, " ")
        .trim();

      const parts = norm.split(/\s+/).filter(Boolean);
      const surname = [...parts].sort((a, b) => b.length - a.length)[0];
      if (!surname || surname.length < 3) return [];

      const initial = parts.find((p) => p !== surname && p.length >= 1)?.[0];

      const matches = superbetOdds.filter(
        (o) => o.statKey === statKey && o.normalizedName.includes(surname)
      );
      if (matches.length === 0) return [];

      // Jeśli kilku zawodników ma to samo nazwisko (np. bracia / imiennicy), zawęź po inicjale imienia
      const distinctNames = new Set(matches.map((m) => m.normalizedName));
      let narrowed = matches;
      if (distinctNames.size > 1 && initial) {
        const byInitial = matches.filter((m) =>
          m.normalizedName
            .split(/\s+/)
            .some((w) => w !== surname && w.startsWith(initial))
        );
        if (byInitial.length > 0) narrowed = byInitial;
      }

      return [...narrowed].sort((a, b) => b.line - a.line);
    },
    [superbetOdds]
  );

  const findSuperbetPrice = useCallback(
    (playerName: string, statKey: string, line: number): number | null => {
      const candidates = getSuperbetOddsForPlayer(playerName, statKey);
      const match = candidates.find((o) => Math.abs(o.line - line) < 0.01);
      return match ? match.price : null;
    },
    [getSuperbetOddsForPlayer]
  );

  // Kontekst minut (60'+) oraz profil „Super Zmiana” dla każdego zawodnika
  const playerContextMap = useMemo(() => {
    const map = new Map<string, PlayerContextSummary>();

    for (const player of players) {
      let totalAppearances = 0;
      let full60Count = 0;
      let eligibleCount = 0;
      let startsCount = 0;
      let subbedOffCount = 0;
      const startMinutes: number[] = [];

      for (const m of recentMatches) {
        if (!player.matchStats?.[m.id]) continue;
        totalAppearances++;
        const mins = getPlayerMinutes(player, m.id);
        if (typeof mins === "number" && mins >= 60) full60Count++;
        if (meetsMinMinutes(player, m.id, minMinutes)) eligibleCount++;

        const meta = player.matchMeta?.[m.id];
        if (meta?.isStarter) {
          startsCount++;
          if (typeof mins === "number" && mins > 0) startMinutes.push(mins);
          if (meta.wasSubbedOff) subbedOffCount++;
        }
      }

      const avgStartMinutes =
        startMinutes.length > 0
          ? Math.round(
              startMinutes.reduce((acc, v) => acc + v, 0) / startMinutes.length
            )
          : null;
      const subOffPct =
        startsCount > 0 ? Math.round((subbedOffCount / startsCount) * 100) : 0;

      // Zawodnik z pola często zmieniany w okolicach 60.–78. min daje w praktyce ~90 min dwójki graczy (Super Zmiana)
      const isSuperSubSafe =
        !player.isGoalkeeper &&
        startsCount >= 2 &&
        subbedOffCount / startsCount >= 0.5 &&
        avgStartMinutes !== null &&
        avgStartMinutes <= 79;

      map.set(player.id, {
        totalAppearances,
        full60Count,
        eligibleCount,
        startsCount,
        subbedOffCount,
        avgStartMinutes,
        subOffPct,
        isSuperSubSafe,
      });
    }

    return map;
  }, [players, recentMatches, minMinutes]);

  // Wylicz Bet Suggestions (TYLKO z aktywną linią w Superbet i z uwzględnieniem progu minut)
  const suggestionsByPlayer = useMemo(() => {
    const map = new Map<string, BetSuggestion[]>();
    if (players.length === 0 || superbetOdds.length === 0) return map;

    const gkStats = getStatsForPlayerRole(true);
    const outfieldStats = getStatsForPlayerRole(false);

    for (const player of players) {
      const statsList = player.isGoalkeeper ? gkStats : outfieldStats;
      const ctx = playerContextMap.get(player.id);
      const results: BetSuggestion[] = [];

      for (const stat of statsList) {
        if (SKIP_SUGGESTION_KEYS.has(stat.key)) continue;

        const entries = [...recentMatches]
          .reverse()
          .filter((m) => meetsMinMinutes(player, m.id, minMinutes))
          .map((m) => ({
            id: m.id,
            opponent: m.opponent,
            isHome: m.isHome,
            value: player.matchStats?.[m.id]?.[stat.key],
            minutes: getPlayerMinutes(player, m.id),
            wasSubbedOff: Boolean(player.matchMeta?.[m.id]?.wasSubbedOff),
          }))
          .filter(
            (
              item
            ): item is {
              id: string;
              opponent: string;
              isHome: boolean;
              value: number;
              minutes: number | null;
              wasSubbedOff: boolean;
            } => typeof item.value === "number"
          );

        if (entries.length < 3) continue;

        // Sprawdź wszystkie aktywne linie Superbet dla tego zawodnika i statystyki (od najwyższej do najniższej)
        // i wybierz najwyższą dostępną linię z trafialnością >= 80%
        const sbCandidates = getSuperbetOddsForPlayer(player.name, stat.key);
        if (sbCandidates.length === 0) continue;

        let chosen: { line: number; price: number; hits: number; pct: number } | null =
          null;
        for (const cand of sbCandidates) {
          if (cand.line < 0.5) continue;
          const hits = entries.filter((e) => e.value > cand.line).length;
          const pct = Math.round((hits / entries.length) * 100);
          if (pct >= 80) {
            chosen = { line: cand.line, price: cand.price, hits, pct };
            break;
          }
        }
        if (!chosen) continue;

        const { line, price: sbPrice, hits, pct } = chosen;

        const avg = Number(
          (
            entries.reduce((acc, e) => acc + e.value, 0) / entries.length
          ).toFixed(2)
        );

        const isSuperSubProtected = Boolean(
          ctx?.isSuperSubSafe && SUPER_SUB_STAT_KEYS.has(stat.key)
        );

        results.push({
          statKey: stat.key,
          label: stat.label,
          categoryLabel: stat.categoryLabel,
          line,
          hits,
          total: entries.length,
          pct,
          avg,
          sbPrice,
          isSuperSubProtected,
          matches: entries.map((e) => ({
            ...e,
            isHit: e.value > line,
          })),
        });
      }

      results.sort(
        (a, b) =>
          b.pct - a.pct ||
          Number(b.isSuperSubProtected) - Number(a.isSuperSubProtected) ||
          b.hits - a.hits ||
          b.sbPrice - a.sbPrice
      );
      map.set(player.id, results);
    }

    return map;
  }, [
    players,
    recentMatches,
    minMinutes,
    superbetOdds,
    getSuperbetOddsForPlayer,
    playerContextMap,
  ]);

  const selectedPlayer =
    players.find((p) => p.id === selectedId) ?? players[0] ?? null;

  const starters = players.filter((p) => p.isStarter);
  const subs = players.filter((p) => !p.isStarter);

  const isSuggestionsTab = activeTab === "suggestions";

  const currentCategory = selectedPlayer?.isGoalkeeper
    ? PLAYER_STAT_CATEGORIES.goalkeeper
    : PLAYER_STAT_CATEGORIES[
        activeTab === "goalkeeper" || activeTab === "suggestions"
          ? "attack"
          : activeTab
      ];

  const allPlayerStats = useMemo(
    () =>
      selectedPlayer ? getStatsForPlayerRole(selectedPlayer.isGoalkeeper) : [],
    [selectedPlayer]
  );

  const betSuggestions = selectedPlayer
    ? suggestionsByPlayer.get(selectedPlayer.id) ?? []
    : [];

  const activeLineStat =
    allPlayerStats.find((s) => s.key === lineStatKey) ??
    currentCategory.stats[0];

  const handleSelectPlayer = (p: PlayerAverageProfile) => {
    setSelectedId(p.id);
    if (activeTab === "suggestions") return;
    if (p.isGoalkeeper) {
      setActiveTab("goalkeeper");
    } else if (activeTab === "goalkeeper") {
      setActiveTab("attack");
    }
  };

  const selectedPlayerCtx = selectedPlayer
    ? playerContextMap.get(selectedPlayer.id) ?? null
    : null;

  // Mecze wybranego zawodnika spełniające aktywny próg minut (np. 60'+)
  const eligibleMatchesForSelected = useMemo(() => {
    if (!selectedPlayer) return [];
    return recentMatches.filter((m) =>
      meetsMinMinutes(selectedPlayer, m.id, minMinutes)
    );
  }, [selectedPlayer, recentMatches, minMinutes]);

  // Wylicz sumę i średnią minut dla wybranego zawodnika (w kwalifikujących się meczach)
  const playerMinutes = selectedPlayer
    ? eligibleMatchesForSelected
        .map((m) => getPlayerMinutes(selectedPlayer, m.id))
        .filter((v): v is number => typeof v === "number" && v > 0)
    : [];

  const totalMinutes = playerMinutes.reduce((acc, v) => acc + v, 0);
  const avgMinutes =
    playerMinutes.length > 0
      ? Math.round(totalMinutes / playerMinutes.length)
      : null;

  const getDisplayValue = (statKey: string, decimals = 2): number | null => {
    if (!selectedPlayer) return null;

    let sum = 0;
    let count = 0;
    for (const m of eligibleMatchesForSelected) {
      const v = selectedPlayer.matchStats?.[m.id]?.[statKey];
      if (typeof v === "number") {
        sum += v;
        count++;
      }
    }
    if (count === 0) return null;

    if (rateMode === "perMatch") {
      return Number((sum / count).toFixed(decimals));
    }
    if (totalMinutes <= 0) return null;
    return Number(((sum / totalMinutes) * 90).toFixed(decimals));
  };

  // Dane do sprawdzarki Over/Under (z uwzględnieniem progu minut)
  const allStatMatchesCount =
    selectedPlayer && activeLineStat
      ? recentMatches.filter(
          (m) =>
            typeof selectedPlayer.matchStats?.[m.id]?.[activeLineStat.key] ===
            "number"
        ).length
      : 0;

  const lineBreakdown =
    selectedPlayer && activeLineStat
      ? [...eligibleMatchesForSelected]
          .reverse()
          .map((m) => ({
            id: m.id,
            opponent: m.opponent,
            isHome: m.isHome,
            value: selectedPlayer.matchStats?.[m.id]?.[activeLineStat.key],
            minutes: getPlayerMinutes(selectedPlayer, m.id),
            wasSubbedOff: Boolean(selectedPlayer.matchMeta?.[m.id]?.wasSubbedOff),
          }))
          .filter(
            (
              item
            ): item is {
              id: string;
              opponent: string;
              isHome: boolean;
              value: number;
              minutes: number | null;
              wasSubbedOff: boolean;
            } => typeof item.value === "number"
          )
      : [];

  const excludedShortForLine = Math.max(
    0,
    allStatMatchesCount - lineBreakdown.length
  );

  const isCheckerSuperSubSafe = Boolean(
    selectedPlayerCtx?.isSuperSubSafe &&
      activeLineStat &&
      lineDir === "over" &&
      SUPER_SUB_STAT_KEYS.has(activeLineStat.key)
  );

  const hits = lineBreakdown.filter((item) =>
    lineDir === "over" ? item.value > lineValue : item.value < lineValue
  ).length;

  const hitRatePct =
    lineBreakdown.length > 0
      ? Math.round((hits / lineBreakdown.length) * 100)
      : 0;

  const hitRateColor =
    hitRatePct >= 70
      ? "text-emerald-400 bg-emerald-500/15 border-emerald-500/30"
      : hitRatePct >= 40
      ? "text-amber-400 bg-amber-500/15 border-amber-500/30"
      : "text-rose-400 bg-rose-500/15 border-rose-500/30";

  const checkerSuperbetPrice =
    selectedPlayer && activeLineStat && lineDir === "over"
      ? findSuperbetPrice(selectedPlayer.name, activeLineStat.key, lineValue)
      : null;

  const selectedPosMeta = selectedPlayer?.position
    ? POSITION_META[selectedPlayer.position]
    : null;

  const matchedFsSuperbet = useMemo(() => {
    if (!fsTip?.hasPreview) return null;
    return matchFlashscoreTipToSuperbet({
      highlightedTip: fsTip.highlightedTip,
      bettingTip: fsTip.bettingTip,
      homeTeam: superbetTeams.home || teamName,
      awayTeam: superbetTeams.away || opponentName || "",
      matchOdds: superbetMatchOdds,
      playerOdds: superbetOdds,
    });
  }, [
    fsTip,
    superbetTeams,
    teamName,
    opponentName,
    superbetMatchOdds,
    superbetOdds,
  ]);

  const flashscoreTipCard = fsTip?.hasPreview ? (
    <div className="p-4 rounded-xl border bg-indigo-500/10 border-indigo-500/35 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-300">
          <Sparkles className="w-3.5 h-3.5" />
          Flashscore Bet Suggestion
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
            {fsTip.lang.toUpperCase()}
          </span>
        </span>

        {(fsTip.statCorner.length > 0 || fsTip.playersToWatch.length > 0) && (
          <button
            type="button"
            onClick={() => setShowFsDetails((prev) => !prev)}
            className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 underline underline-offset-2"
          >
            {showFsDetails
              ? "Ukryj szczegóły"
              : "Kącik statystyczny i absencje"}
          </button>
        )}
      </div>

      {(fsTip.highlightedTip || matchedFsSuperbet) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {fsTip.highlightedTip && (
            <p className="text-sm font-bold text-amber-300">
              Typ: {fsTip.highlightedTip}
            </p>
          )}
          {matchedFsSuperbet && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg border bg-amber-500/15 text-amber-300 border-amber-400/40">
              Superbet: {matchedFsSuperbet.oddName} • @
              {matchedFsSuperbet.price.toFixed(2)}
            </span>
          )}
        </div>
      )}

      {matchedFsSuperbet && matchedFsSuperbet.lines.length > 0 && (
        <div className="bg-slate-950/60 border border-indigo-500/20 rounded-lg p-2.5 space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Linie Superbet — {matchedFsSuperbet.marketName}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {matchedFsSuperbet.lines.map((opt) => (
              <span
                key={`${opt.label}-${opt.price}`}
                className={`px-2 py-1 rounded-md border text-[11px] inline-flex items-center gap-1.5 ${
                  opt.isPrimary
                    ? "bg-amber-500/20 border-amber-400/50 text-amber-200 font-bold"
                    : "bg-slate-900/80 border-slate-800 text-slate-300"
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`font-mono font-bold ${
                    opt.isPrimary ? "text-amber-300" : "text-slate-400"
                  }`}
                >
                  @{opt.price.toFixed(2)}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {fsTip.bettingTip && (
        <p className="text-xs text-slate-200 leading-relaxed">
          {fsTip.bettingTip}
        </p>
      )}

      {showFsDetails && (
        <div className="pt-2.5 border-t border-indigo-500/20 space-y-3 text-xs text-slate-300">
          {fsTip.statCorner.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                Kącik statystyczny
              </p>
              <ul className="list-disc pl-4 space-y-1">
                {fsTip.statCorner.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {fsTip.playersToWatch.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                Zawodnicy pod lupą i nieobecni
              </p>
              <div className="space-y-1.5">
                {fsTip.playersToWatch.map((item, idx) => (
                  <p key={idx} className="leading-relaxed">
                    {item}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  ) : null;

  const effectiveVenueLabel =
    effectiveVenue === "home"
      ? "Tylko Dom"
      : effectiveVenue === "away"
      ? "Tylko Wyjazd"
      : "Dom + Wyjazd";

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold flex items-center gap-2 flex-wrap">
            <Users className="w-5 h-5 text-blue-400" />
            <span>Skład i średnie statystyki zawodników — {displayedTeamName}</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-blue-500/15 text-blue-300 border-blue-500/30">
              <MapPin className="w-3 h-3" />
              {effectiveVenueLabel}
            </span>
          </h2>

          {hasOpponent && opponentName && (
            <div className="inline-flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedTeam("main");
                  setSelectedId(null);
                }}
                disabled={isLoading}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  selectedTeam === "main"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {teamName}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedTeam("opponent");
                  setSelectedId(null);
                }}
                disabled={isLoading}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  selectedTeam === "opponent"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opponentName}
              </button>
            </div>
          )}

          <p className="text-xs text-slate-400">
            Skład z ostatniego meczu • Próba: {recentMatches.length} spotkań (
            {effectiveVenueLabel.toLowerCase()}) • Próg:{" "}
            <span className="text-slate-200 font-medium">
              {minMinutes > 0 ? `min. ${minMinutes} min` : "wszystkie występy"}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Zsynchronizowany filtr Dom / Wyjazd */}
          {onVenueFilterChange && (
            <div className="inline-flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1">
              {(
                [
                  { key: "all", label: "Wszystko" },
                  { key: "home", label: "Dom" },
                  { key: "away", label: "Wyjazd" },
                ] as const
              ).map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => handleVenueChange(v.key)}
                  disabled={isLoading}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    effectiveVenue === v.key
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          )}

          {/* Próg minimalnych minut w próbie */}
          <div
            title="Filtruj występy zawodnika po liczbie rozegranych minut (domyślnie 60'+ dla realnego Hit Rate)"
            className="inline-flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1"
          >
            <Clock className="w-3.5 h-3.5 text-slate-500 ml-2 mr-1" />
            {MIN_MINUTES_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMinMinutes(opt.value)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  minMinutes === opt.value
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Przełącznik Na mecz / Na 90 min */}
          <div className="inline-flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setRateMode("perMatch")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                rateMode === "perMatch"
                  ? "bg-slate-800 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Na mecz
            </button>
            <button
              type="button"
              onClick={() => setRateMode("per90")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                rateMode === "per90"
                  ? "bg-emerald-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Na 90 min
            </button>
          </div>

          {/* Przełącznik 5 / 10 / 15 meczów */}
          <div className="inline-flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1">
            {SAMPLE_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setSampleSize(n)}
                disabled={isLoading}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  sampleSize === n
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Ost. {n}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
          Pobieranie składu i średnich z {recentMatches.length} meczów...
        </div>
      ) : players.length === 0 ? (
        <div className="space-y-4">
          {flashscoreTipCard}
          <div className="py-8 text-center text-sm text-slate-400">
            Brak danych o składzie dla tej drużyny w ostatnich meczach.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Lewa kolumna: lista składu */}
          <div className="lg:col-span-4 space-y-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Wyjściowa XI ({starters.length})
              </p>
              <div className="space-y-1">
                {starters.map((p) => {
                  const isSelected = selectedPlayer?.id === p.id;
                  const posMeta = p.position ? POSITION_META[p.position] : null;
                  const sbLineCount = suggestionsByPlayer.get(p.id)?.length ?? 0;
                  const hasLines = sbLineCount > 0;
                  const pCtx = playerContextMap.get(p.id);

                  return (
                    <button
                      key={p.id}
                      onClick={() => handleSelectPlayer(p)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center justify-between gap-2 transition border ${
                        isSelected
                          ? "bg-blue-600/20 border-blue-500 text-white"
                          : hasLines
                          ? "bg-amber-500/10 border-amber-500/40 text-slate-100 hover:border-amber-400"
                          : "bg-slate-950/60 border-slate-800/80 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="text-xs font-mono text-slate-500 w-5">
                          {p.number ?? "—"}
                        </span>
                        <span className="truncate font-medium">{p.name}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {pCtx?.isSuperSubSafe && (
                          <span
                            title={`Premia Super Zmiana: zmieniany w ${pCtx.subbedOffCount}/${pCtx.startsCount} startach (śr. ${pCtx.avgStartMinutes}') — w Superbet zakład przechodzi na zmiennika`}
                            className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-400/40"
                          >
                            <ArrowLeftRight className="w-2.5 h-2.5" />
                            SZ
                          </span>
                        )}
                        {hasLines && (
                          <span
                            title={`Dostępne linie w Superbet (80%+${
                              minMinutes > 0 ? `, min. ${minMinutes}'` : ""
                            }): ${sbLineCount}`}
                            className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40"
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            {sbLineCount}
                          </span>
                        )}
                        {posMeta && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${posMeta.badgeClass}`}
                          >
                            {posMeta.short}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {subs.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Rezerwowi ({subs.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {subs.map((p) => {
                    const isSelected = selectedPlayer?.id === p.id;
                    const posMeta = p.position ? POSITION_META[p.position] : null;
                    const sbLineCount =
                      suggestionsByPlayer.get(p.id)?.length ?? 0;
                    const hasLines = sbLineCount > 0;

                    return (
                      <button
                        key={p.id}
                        onClick={() => handleSelectPlayer(p)}
                        className={`px-2.5 py-1 rounded-lg text-xs border transition inline-flex items-center gap-1.5 ${
                          isSelected
                            ? "bg-blue-600/20 border-blue-500 text-white"
                            : hasLines
                            ? "bg-amber-500/10 border-amber-500/40 text-amber-100 hover:border-amber-400"
                            : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        <span>
                          {p.number ? `#${p.number} ` : ""}
                          {p.name}
                        </span>
                        {hasLines && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40">
                            <Sparkles className="w-2.5 h-2.5" />
                            {sbLineCount}
                          </span>
                        )}
                        {posMeta && (
                          <span
                            className={`text-[9px] font-bold px-1 py-0.5 rounded border ${posMeta.badgeClass}`}
                          >
                            {posMeta.short}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Prawa kolumna: statystyki wybranego zawodnika */}
          {selectedPlayer && (
            <div className="lg:col-span-8 space-y-4">
              {/* Nagłówek zawodnika i zakładki */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-100">
                      {selectedPlayer.number ? `#${selectedPlayer.number} ` : ""}
                      {selectedPlayer.name}
                    </h3>
                    {selectedPosMeta && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${selectedPosMeta.badgeClass}`}
                      >
                        {selectedPosMeta.full}
                      </span>
                    )}
                    {selectedPlayerCtx?.isSuperSubSafe && (
                      <span
                        title={`Superbet Super Zmiana: zawodnik schodził w ${selectedPlayerCtx.subbedOffCount}/${selectedPlayerCtx.startsCount} startach (śr. ${selectedPlayerCtx.avgStartMinutes}'). Zakład na strzały/faule/kartki przechodzi na zmiennika — w praktyce ~90 min aktywnej gry dwójki graczy.`}
                        className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border bg-cyan-500/15 text-cyan-300 border-cyan-400/40"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        Super Zmiana • śr. {selectedPlayerCtx.avgStartMinutes}&apos;
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 mt-1">
                    <span>
                      Pełne występy (60&apos;+):{" "}
                      <strong className="text-slate-200">
                        {selectedPlayerCtx?.full60Count ?? 0}
                      </strong>{" "}
                      z {selectedPlayerCtx?.totalAppearances ?? 0} występów (próba{" "}
                      {recentMatches.length})
                    </span>
                    {minMinutes > 0 &&
                      selectedPlayerCtx &&
                      selectedPlayerCtx.totalAppearances >
                        selectedPlayerCtx.eligibleCount && (
                        <span className="text-slate-500">
                          • pominięto{" "}
                          {selectedPlayerCtx.totalAppearances -
                            selectedPlayerCtx.eligibleCount}{" "}
                          kr. (&lt;{minMinutes}&apos;)
                        </span>
                      )}
                    {avgMinutes !== null && (
                      <span>• Śr. {avgMinutes} min/mecz</span>
                    )}
                    {selectedPlayerCtx && selectedPlayerCtx.startsCount > 0 && (
                      <span className="text-slate-400">
                        • Zmiany: {selectedPlayerCtx.subbedOffCount}/
                        {selectedPlayerCtx.startsCount} startów
                      </span>
                    )}
                  </div>
                </div>

                <div className="inline-flex flex-wrap gap-0.5 bg-slate-900 border border-slate-800 rounded-xl p-1">
                  {/* Zakładka Bet Suggestions */}
                  <button
                    onClick={() => setActiveTab("suggestions")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition inline-flex items-center gap-1.5 ${
                      isSuggestionsTab
                        ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm"
                        : "text-emerald-400 hover:bg-emerald-500/10"
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Bet Suggestions
                    {betSuggestions.length > 0 && (
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                          isSuggestionsTab
                            ? "bg-white/20 text-white"
                            : "bg-emerald-500/20 text-emerald-300"
                        }`}
                      >
                        {betSuggestions.length}
                      </span>
                    )}
                  </button>

                  {selectedPlayer.isGoalkeeper ? (
                    <button
                      onClick={() => setActiveTab("goalkeeper")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        activeTab === "goalkeeper"
                          ? "bg-blue-600 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      Gra bramkarza
                    </button>
                  ) : (
                    OUTFIELD_TABS.map((tabKey) => (
                      <button
                        key={tabKey}
                        onClick={() => setActiveTab(tabKey)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          activeTab === tabKey
                            ? "bg-blue-600 text-white"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {PLAYER_STAT_CATEGORIES[tabKey].label}
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* Sprawdzarka linii Over / Under (Hit Rate) */}
              {activeLineStat &&
                (lineBreakdown.length > 0 || excludedShortForLine > 0) && (
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-200">
                        <Target className="w-4 h-4 text-blue-400" />
                        <span>Sprawdzarka linii:</span>
                        <span className="text-blue-400">
                          {activeLineStat.label}
                        </span>
                        {minMinutes > 0 && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            {minMinutes}&apos;+
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setLineDir("over")}
                            className={`px-2.5 py-1 rounded-md font-medium transition ${
                              lineDir === "over"
                                ? "bg-emerald-600 text-white"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            Powyżej
                          </button>
                          <button
                            type="button"
                            onClick={() => setLineDir("under")}
                            className={`px-2.5 py-1 rounded-md font-medium transition ${
                              lineDir === "under"
                                ? "bg-rose-600 text-white"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            Poniżej
                          </button>
                        </div>

                        <div className="inline-flex items-center bg-slate-900 border border-slate-800 rounded-lg">
                          <button
                            type="button"
                            onClick={() =>
                              setLineValue((v) =>
                                Math.max(0.5, Number((v - 0.5).toFixed(1)))
                              )
                            }
                            className="px-2.5 py-1 text-slate-300 hover:text-white text-xs font-bold"
                          >
                            −
                          </button>
                          <span className="px-2 text-xs font-mono font-bold text-white min-w-[2.5rem] text-center">
                            {lineValue}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setLineValue((v) => Number((v + 0.5).toFixed(1)))
                            }
                            className="px-2.5 py-1 text-slate-300 hover:text-white text-xs font-bold"
                          >
                            +
                          </button>
                        </div>

                        {lineBreakdown.length > 0 && (
                          <span
                            className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${hitRateColor}`}
                          >
                            {hits}/{lineBreakdown.length} ({hitRatePct}%)
                          </span>
                        )}

                        {checkerSuperbetPrice && (
                          <span className="text-xs font-bold px-2.5 py-1 rounded-lg border bg-amber-500/15 text-amber-300 border-amber-500/30">
                            Superbet: @{checkerSuperbetPrice.toFixed(2)}
                          </span>
                        )}

                        {isCheckerSuperSubSafe && (
                          <span
                            title={`Bezpieczniejszy zakład dzięki Super Zmianie w Superbet (śr. zejście ${selectedPlayerCtx?.avgStartMinutes}' w ${selectedPlayerCtx?.subbedOffCount}/${selectedPlayerCtx?.startsCount} startach).`}
                            className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border bg-cyan-500/15 text-cyan-300 border-cyan-400/40"
                          >
                            <ArrowLeftRight className="w-3 h-3" />
                            Super Zmiana
                          </span>
                        )}
                      </div>
                    </div>

                    {lineBreakdown.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Brak występów z min. {minMinutes} min dla tej statystyki
                        (pominięto {excludedShortForLine} krótszych wejść).
                        Przełącz próg na{" "}
                        <button
                          type="button"
                          onClick={() => setMinMinutes(0)}
                          className="text-indigo-300 underline underline-offset-2 hover:text-indigo-200"
                        >
                          Wszystkie
                        </button>
                        , aby je uwzględnić.
                      </p>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {lineBreakdown.map((item) => {
                            const isHit =
                              lineDir === "over"
                                ? item.value > lineValue
                                : item.value < lineValue;
                            return (
                              <div
                                key={item.id}
                                title={
                                  item.minutes !== null
                                    ? `${item.isHome ? "(D)" : "(W)"} ${
                                        item.opponent
                                      }: ${item.value} (${item.minutes}'${
                                        item.wasSubbedOff ? ", zmieniony" : ""
                                      })`
                                    : undefined
                                }
                                className={`px-2 py-1 rounded-md border text-[11px] flex items-center gap-1.5 ${
                                  isHit
                                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                                    : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                                }`}
                              >
                                <span className="text-slate-400">
                                  {item.isHome ? "(D)" : "(W)"} {item.opponent}
                                </span>
                                <span className="font-mono font-bold">
                                  {item.value}
                                </span>
                                {item.minutes !== null && (
                                  <span className="text-[10px] font-mono text-slate-400/90">
                                    {item.minutes}&apos;
                                    {item.wasSubbedOff ? "⇄" : ""}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {excludedShortForLine > 0 && (
                          <p className="text-[11px] text-slate-500">
                            Pominięto {excludedShortForLine}{" "}
                            {excludedShortForLine === 1
                              ? "występ"
                              : "występy"}{" "}
                            poniżej {minMinutes} min (Hit Rate liczony wyłącznie
                            z meczów {minMinutes}&apos;+).
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}

              {/* Widok zakładki Bet Suggestions */}
              {isSuggestionsTab ? (
                <div className="space-y-4">
                  {/* Flashscore Bet Suggestion */}
                  {flashscoreTipCard}

                  {/* Kafelki zawodników z aktywną linią w Superbet */}
                  {betSuggestions.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-400 bg-slate-950/40 border border-slate-800 rounded-xl px-4">
                      {superbetOdds.length === 0
                        ? "Brak aktywnej oferty Superbet dla tego meczu."
                        : minMinutes > 0
                        ? `Brak propozycji (80%+ w min. 3 meczach ${minMinutes}'+, ${effectiveVenueLabel.toLowerCase()}) z dostępną linią w Superbet dla tego zawodnika.`
                        : `Brak propozycji (80%+ w min. 3 meczach, ${effectiveVenueLabel.toLowerCase()}) z dostępną linią w Superbet dla tego zawodnika.`}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {betSuggestions.map((s) => {
                        const isPerfect = s.pct === 100;
                        const impliedPct = Math.round(100 / s.sbPrice);
                        const valueDiff = s.pct - impliedPct;

                        return (
                          <div
                            key={s.statKey}
                            onClick={() => {
                              setLineStatKey(s.statKey);
                              setLineValue(s.line);
                              setLineDir("over");
                            }}
                            className={`p-4 rounded-xl border transition cursor-pointer space-y-2.5 ${
                              isPerfect
                                ? "bg-emerald-500/10 border-emerald-500/40 hover:border-emerald-400"
                                : "bg-sky-500/10 border-sky-500/35 hover:border-sky-400"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                                  {s.categoryLabel}
                                </span>
                                <p className="text-sm font-bold text-slate-100 mt-0.5">
                                  {s.label}
                                </p>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-lg border shrink-0 ${
                                  isPerfect
                                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/40"
                                    : "bg-sky-500/20 text-sky-300 border-sky-400/40"
                                }`}
                              >
                                {isPerfect && <Flame className="w-3.5 h-3.5" />}
                                {s.hits}/{s.total} ({s.pct}%)
                              </span>
                            </div>

                            <div className="flex items-baseline justify-between text-xs">
                              <span
                                className={`font-semibold ${
                                  isPerfect ? "text-emerald-300" : "text-sky-300"
                                }`}
                              >
                                Powyżej {s.line}
                              </span>
                              <span className="text-slate-400">
                                Śr.{" "}
                                <strong className="text-slate-200">
                                  {s.avg}
                                </strong>{" "}
                                / mecz{minMinutes > 0 ? ` (${minMinutes}'+)` : ""}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70 text-[11px]">
                              <span className="font-semibold text-amber-300">
                                Superbet: @{s.sbPrice.toFixed(2)}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {s.isSuperSubProtected && (
                                  <span
                                    title={`Bezpieczniejszy zakład dzięki Super Zmianie: ${selectedPlayer.name} schodzi średnio w ${selectedPlayerCtx?.avgStartMinutes}. min (${selectedPlayerCtx?.subbedOffCount}/${selectedPlayerCtx?.startsCount} startów), więc zakład przechodzi na zmiennika (~90 min gry dwójki graczy).`}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-400/40 font-bold"
                                  >
                                    <ArrowLeftRight className="w-3 h-3" />
                                    Super Zmiana
                                  </span>
                                )}
                                {valueDiff > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                                    +{valueDiff}% VALUE
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {s.matches.map((m) => (
                                <span
                                  key={m.id}
                                  title={`${m.isHome ? "(D)" : "(W)"} ${
                                    m.opponent
                                  }: ${m.value}${
                                    m.minutes !== null
                                      ? ` (${m.minutes}'${
                                          m.wasSubbedOff ? ", zmieniony" : ""
                                        })`
                                      : ""
                                  }`}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                                    m.isHit
                                      ? "bg-emerald-500/20 border-emerald-500/30 text-emerald-300"
                                      : "bg-rose-500/20 border-rose-500/30 text-rose-300"
                                  }`}
                                >
                                  {m.value}
                                  {m.minutes !== null && (
                                    <span className="ml-1 text-[9px] opacity-70 font-normal">
                                      {m.minutes}&apos;
                                    </span>
                                  )}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                /* Standardowa siatka kafelków wybranej kategorii */
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {currentCategory.stats.map((stat) => {
                    const val = getDisplayValue(stat.key, stat.decimals ?? 2);
                    const isActiveLine = activeLineStat?.key === stat.key;

                    const breakdown = [...eligibleMatchesForSelected]
                      .reverse()
                      .map((m) => ({
                        id: m.id,
                        opponent: m.opponent,
                        isHome: m.isHome,
                        value: selectedPlayer.matchStats?.[m.id]?.[stat.key],
                        minutes: getPlayerMinutes(selectedPlayer, m.id),
                      }))
                      .filter((item) => item.value !== undefined);

                    return (
                      <div
                        key={stat.key}
                        onClick={() => setLineStatKey(stat.key)}
                        className={`group relative p-3.5 rounded-xl border transition cursor-pointer ${
                          isActiveLine
                            ? "bg-blue-600/15 border-blue-500"
                            : "bg-slate-950/50 border-slate-800 hover:border-slate-600"
                        } ${val === null ? "opacity-50" : ""}`}
                      >
                        <p className="text-[11px] text-slate-400 leading-snug">
                          {stat.label}
                        </p>
                        <p className="text-xl font-bold mt-1.5 text-slate-100">
                          {val === null ? "—" : `${val}${stat.unit ?? ""}`}
                        </p>

                        {breakdown.length > 0 && (
                          <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute z-30 left-1/2 -translate-x-1/2 bottom-full mb-2 w-60 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-3">
                            <p className="text-[11px] font-semibold text-slate-200 border-b border-slate-800 pb-1.5 mb-2">
                              {stat.label} — mecze
                            </p>
                            <div className="space-y-1 max-h-48 overflow-y-auto">
                              {breakdown.map((item) => (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <span className="text-slate-300 truncate">
                                    <span className="text-[10px] text-slate-500 mr-1">
                                      {item.isHome ? "(D)" : "(W)"}
                                    </span>
                                    {item.opponent}
                                  </span>
                                  <span className="font-mono font-semibold text-blue-400 shrink-0">
                                    {item.value}
                                    {stat.unit ?? ""}
                                    {item.minutes !== null && (
                                      <span className="ml-1 text-[10px] text-slate-500 font-normal">
                                        ({item.minutes}&apos;)
                                      </span>
                                    )}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}