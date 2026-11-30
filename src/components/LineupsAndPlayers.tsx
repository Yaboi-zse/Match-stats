"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Flame, Loader2, Sparkles, Target, Users } from "lucide-react";
import type { MatchStat } from "@/data/mockStats";
import {
  PLAYER_STAT_CATEGORIES,
  type PlayerAverageProfile,
  type PlayerCategoryKey,
  type PlayerPositionGroup,
} from "@/data/playerStats";

interface Props {
  teamName: string;
  opponentName?: string;
  matchDate?: string;
  matches: MatchStat[];
  opponentMatches?: MatchStat[];
}

type ActiveTabKey = PlayerCategoryKey | "suggestions";

interface SuperbetOddItem {
  playerName: string;
  normalizedName: string;
  statKey: string;
  line: number;
  price: number;
}

const OUTFIELD_TABS: PlayerCategoryKey[] = [
  "defense",
  "progression",
  "playmaking",
  "attack",
];

const SAMPLE_OPTIONS = [5, 10, 15] as const;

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
  matches: {
    id: string;
    opponent: string;
    isHome: boolean;
    value: number;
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
  matches,
  opponentMatches,
}: Props) {
  const [sampleSize, setSampleSize] = useState<5 | 10 | 15>(5);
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

  // Kursy z Superbet
  const [superbetOdds, setSuperbetOdds] = useState<SuperbetOddItem[]>([]);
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
  const recentMatches = useMemo(
    () =>
      [...displayedMatches]
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-sampleSize),
    [displayedMatches, sampleSize]
  );

  const matchIdsKey = recentMatches.map((m) => m.id).join(",");
  const sidesKey = recentMatches
    .map((m) => (m.isHome ? "home" : "away"))
    .join(",");

  // Pobieranie składów i statystyk zawodników z Flashscore
  useEffect(() => {
    if (!matchIdsKey) {
      setPlayers([]);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    fetch(
      `/api/player-stats?matchIds=${encodeURIComponent(
        matchIdsKey
      )}&sides=${encodeURIComponent(sidesKey)}`
    )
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
  }, [matchIdsKey, sidesKey]);

  // Pobieranie kursów Superbet dla aktualnego meczu
  useEffect(() => {
    if (!teamName || !opponentName) {
      setSuperbetOdds([]);
      return;
    }

    let cancelled = false;
    const params = new URLSearchParams({
      homeName: teamName,
      awayName: opponentName,
    });
    if (matchDate) params.set("date", matchDate);

    fetch(`/api/superbet-odds?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data.odds)) {
          setSuperbetOdds(data.odds);
        }
      })
      .catch(() => {
        if (!cancelled) setSuperbetOdds([]);
      });

    return () => {
      cancelled = true;
    };
  }, [teamName, opponentName, matchDate]);

  const findSuperbetPrice = useCallback(
    (playerName: string, statKey: string, line: number): number | null => {
      if (superbetOdds.length === 0) return null;
      const norm = playerName
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/ł/g, "l")
        .replace(/ß/g, "ss")
        .replace(/[^a-z\s]/g, " ")
        .trim();

      const surname = norm
        .split(/\s+/)
        .sort((a, b) => b.length - a.length)[0];
      if (!surname || surname.length < 3) return null;

      const match = superbetOdds.find(
        (o) =>
          o.statKey === statKey &&
          Math.abs(o.line - line) < 0.01 &&
          o.normalizedName.includes(surname)
      );
      return match ? match.price : null;
    },
    [superbetOdds]
  );

  // Wylicz Bet Suggestions (TYLKO z aktywną linią w Superbet) dla każdego zawodnika
  const suggestionsByPlayer = useMemo(() => {
    const map = new Map<string, BetSuggestion[]>();
    if (players.length === 0 || superbetOdds.length === 0) return map;

    const gkStats = getStatsForPlayerRole(true);
    const outfieldStats = getStatsForPlayerRole(false);

    for (const player of players) {
      const statsList = player.isGoalkeeper ? gkStats : outfieldStats;
      const results: BetSuggestion[] = [];

      for (const stat of statsList) {
        if (SKIP_SUGGESTION_KEYS.has(stat.key)) continue;

        const entries = [...recentMatches]
          .reverse()
          .map((m) => ({
            id: m.id,
            opponent: m.opponent,
            isHome: m.isHome,
            value: player.matchStats?.[m.id]?.[stat.key],
          }))
          .filter(
            (
              item
            ): item is {
              id: string;
              opponent: string;
              isHome: boolean;
              value: number;
            } => typeof item.value === "number"
          );

        if (entries.length < 3) continue;

        const sortedDesc = [...entries.map((e) => e.value)].sort(
          (a, b) => b - a
        );
        const minRequiredHits = Math.ceil(entries.length * 0.8);
        const thresholdVal = sortedDesc[minRequiredHits - 1];

        if (thresholdVal < 1) continue;

        const line = Math.floor(thresholdVal) - 0.5;
        if (line < 0.5) continue;

        const hits = entries.filter((e) => e.value > line).length;
        const pct = Math.round((hits / entries.length) * 100);
        if (pct < 80) continue;

        // Odfiltruj wszystkie kafelki bez aktywnej linii w Superbet
        const sbPrice = findSuperbetPrice(player.name, stat.key, line);
        if (sbPrice === null) continue;

        const avg = Number(
          (
            entries.reduce((acc, e) => acc + e.value, 0) / entries.length
          ).toFixed(2)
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
          matches: entries.map((e) => ({
            ...e,
            isHit: e.value > line,
          })),
        });
      }

      results.sort(
        (a, b) => b.pct - a.pct || b.hits - a.hits || b.sbPrice - a.sbPrice
      );
      map.set(player.id, results);
    }

    return map;
  }, [players, recentMatches, superbetOdds, findSuperbetPrice]);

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

  // Wylicz sumę i średnią minut dla wybranego zawodnika
  const playerMinutes = selectedPlayer
    ? recentMatches
        .map((m) => selectedPlayer.matchStats?.[m.id]?.MATCH_MINUTES_PLAYED)
        .filter((v): v is number => typeof v === "number" && v > 0)
    : [];

  const totalMinutes = playerMinutes.reduce((acc, v) => acc + v, 0);
  const avgMinutes =
    playerMinutes.length > 0
      ? Math.round(totalMinutes / playerMinutes.length)
      : null;

  const getDisplayValue = (statKey: string, decimals = 2): number | null => {
    if (!selectedPlayer) return null;
    if (rateMode === "perMatch") {
      return selectedPlayer.averages[statKey] ?? null;
    }
    if (totalMinutes <= 0) return null;

    let sum = 0;
    let hasAny = false;
    for (const m of recentMatches) {
      const v = selectedPlayer.matchStats?.[m.id]?.[statKey];
      if (typeof v === "number") {
        sum += v;
        hasAny = true;
      }
    }
    if (!hasAny) return null;
    return Number(((sum / totalMinutes) * 90).toFixed(decimals));
  };

  // Dane do sprawdzarki Over/Under
  const lineBreakdown =
    selectedPlayer && activeLineStat
      ? [...recentMatches]
          .reverse()
          .map((m) => ({
            id: m.id,
            opponent: m.opponent,
            isHome: m.isHome,
            value: selectedPlayer.matchStats?.[m.id]?.[activeLineStat.key],
          }))
          .filter(
            (
              item
            ): item is {
              id: string;
              opponent: string;
              isHome: boolean;
              value: number;
            } => typeof item.value === "number"
          )
      : [];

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

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-400" />
            Skład i średnie statystyki zawodników — {displayedTeamName}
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
            Skład z ostatniego meczu • Średnie z ostatnich {recentMatches.length} spotkań
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
        <div className="py-8 text-center text-sm text-slate-400">
          Brak danych o składzie dla tej drużyny w ostatnich meczach.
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
                        {hasLines && (
                          <span
                            title={`Dostępne linie w Superbet (80%+): ${sbLineCount}`}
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
                  <div className="flex items-center gap-2">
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
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Dane z {selectedPlayer.matchesPlayed} z ostatnich{" "}
                    {recentMatches.length} meczów
                    {avgMinutes !== null && ` • Śr. ${avgMinutes} min/mecz`}
                  </p>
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
              {activeLineStat && lineBreakdown.length > 0 && (
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                      <Target className="w-4 h-4 text-blue-400" />
                      <span>Sprawdzarka linii:</span>
                      <span className="text-blue-400">
                        {activeLineStat.label}
                      </span>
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

                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${hitRateColor}`}
                      >
                        {hits}/{lineBreakdown.length} ({hitRatePct}%)
                      </span>

                      {checkerSuperbetPrice && (
                        <span className="text-xs font-bold px-2.5 py-1 rounded-lg border bg-amber-500/15 text-amber-300 border-amber-500/30">
                          Superbet: @{checkerSuperbetPrice.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {lineBreakdown.map((item) => {
                      const isHit =
                        lineDir === "over"
                          ? item.value > lineValue
                          : item.value < lineValue;
                      return (
                        <div
                          key={item.id}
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
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Widok zakładki Bet Suggestions (wyłącznie linie z Superbet) */}
              {isSuggestionsTab ? (
                betSuggestions.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400 bg-slate-950/40 border border-slate-800 rounded-xl">
                    {superbetOdds.length === 0
                      ? "Brak aktywnej oferty Superbet dla tego meczu."
                      : "Brak propozycji (80%+ w min. 3 meczach) z dostępną linią w Superbet dla tego zawodnika."}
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
                              / mecz
                            </span>
                          </div>

                          {/* Kurs Superbet + Value */}
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70 text-[11px]">
                            <span className="font-semibold text-amber-300">
                              Superbet: @{s.sbPrice.toFixed(2)}
                            </span>
                            {valueDiff > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                                +{valueDiff}% VALUE
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {s.matches.map((m) => (
                              <span
                                key={m.id}
                                title={`${m.isHome ? "(D)" : "(W)"} ${
                                  m.opponent
                                }: ${m.value}`}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                                  m.isHit
                                    ? "bg-emerald-500/20 border-emerald-500/30 text-emerald-300"
                                    : "bg-rose-500/20 border-rose-500/30 text-rose-300"
                                }`}
                              >
                                {m.value}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                /* Standardowa siatka kafelków wybranej kategorii */
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {currentCategory.stats.map((stat) => {
                    const val = getDisplayValue(stat.key, stat.decimals ?? 2);
                    const isActiveLine = activeLineStat?.key === stat.key;

                    const breakdown = [...recentMatches]
                      .reverse()
                      .map((m) => ({
                        id: m.id,
                        opponent: m.opponent,
                        isHome: m.isHome,
                        value: selectedPlayer.matchStats?.[m.id]?.[stat.key],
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