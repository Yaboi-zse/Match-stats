"use client";

import Link from "next/link";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Legend,
} from "recharts";
import {
  Activity,
  ArrowLeft,
  Calendar,
  Loader2,
  Scale,
  Shield,
  Target,
  TrendingUp,
  X,
} from "lucide-react";
import {
  MatchStat,
  TeamData,
  UpcomingMatch,
  StatKey,
  StatCategoryKey,
  STAT_CATEGORIES,
  STAT_LABELS,
  calculateAverages,
  CompetitionType,
} from "@/data/mockStats";
import TeamSearch from "@/components/TeamSearch";
import LeagueTeamPicker from "@/components/LeagueTeamPicker";
import type { TeamSearchResult } from "@/app/api/teams/search/route";
import { useState, useMemo, useEffect } from "react";
import LineupsAndPlayers from "@/components/LineupsAndPlayers";

interface Props {
  initialTeams: TeamData[];
  initialComparedTeam?: TeamData | null;
  initialComparedFixture?: UpcomingMatch | null;
}

const RESULT_META: Record<
  "W" | "D" | "L",
  { color: string; short: string; label: string; badgeClass: string }
> = {
  W: {
    color: "#10b981",
    short: "W",
    label: "Wygrana",
    badgeClass: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  },
  D: {
    color: "#f59e0b",
    short: "R",
    label: "Remis",
    badgeClass: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  },
  L: {
    color: "#f43f5e",
    short: "P",
    label: "Porażka",
    badgeClass: "bg-rose-500/20 text-rose-400 border-rose-500/30",
  },
};

function ResultDot(props: any) {
  const { cx, cy, payload } = props;
  if (cx === undefined || cy === undefined || !payload) return null;
  const meta = RESULT_META[payload.result as "W" | "D" | "L"];
  if (!meta) return null;

  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={5}
        fill={meta.color}
        stroke="#0f172a"
        strokeWidth={2}
      />
      <text
        x={cx}
        y={cy - 11}
        textAnchor="middle"
        fill={meta.color}
        fontSize={10}
        fontWeight={700}
      >
        {meta.short}
      </text>
    </g>
  );
}

function TrendTooltip({ active, payload, selectedStat }: any) {
  if (!active || !payload?.length) return null;
  const match = payload[0].payload;
  const value = payload[0].value;
  const meta = RESULT_META[match.result as "W" | "D" | "L"];
  const statInfo = STAT_LABELS[selectedStat as StatKey];

  return (
    <div className="bg-slate-950 border border-slate-700 rounded-xl p-3 shadow-xl text-xs space-y-2 min-w-[170px]">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-slate-100">{match.opponent}</span>
        <span className="text-slate-400">{match.date}</span>
      </div>

      {meta && (
        <div
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-semibold ${meta.badgeClass}`}
        >
          <span>{meta.label}</span>
          <span>•</span>
          <span>{match.score}</span>
        </div>
      )}

      <div className="pt-1 border-t border-slate-800 flex items-center justify-between gap-4">
        <span className="text-slate-400">{statInfo.label}:</span>
        <span className="font-bold text-slate-100 text-sm">
          {value}
          {statInfo.unit ?? ""}
        </span>
      </div>
    </div>
  );
}

function isValidFlashscoreMatchId(id?: string | null): id is string {
  return Boolean(id && !id.includes("-"));
}

interface GoalAverages {
  scored: number | null;
  conceded: number | null;
  total: number | null;
  count: number;
}

function parseMatchGoals(m: MatchStat): { scored: number; conceded: number } {
  const parts = String(m.score || "")
    .split(/[:\-]/)
    .map((s) => parseInt(s.trim(), 10));
  if (parts.length >= 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
    return { scored: parts[0], conceded: parts[1] };
  }
  return { scored: typeof m.goals === "number" ? m.goals : 0, conceded: 0 };
}

function calculateGoalAverages(matches: MatchStat[]): GoalAverages {
  if (matches.length === 0) {
    return { scored: null, conceded: null, total: null, count: 0 };
  }
  let scoredSum = 0;
  let concededSum = 0;
  for (const m of matches) {
    const g = parseMatchGoals(m);
    scoredSum += g.scored;
    concededSum += g.conceded;
  }
  const n = matches.length;
  return {
    scored: Number((scoredSum / n).toFixed(2)),
    conceded: Number((concededSum / n).toFixed(2)),
    total: Number(((scoredSum + concededSum) / n).toFixed(2)),
    count: n,
  };
}

function formatStat(value: number | null, unit?: string): string {
  if (value === null || value === undefined) return "—";
  return `${value}${unit ?? ""}`;
}

const RADAR_METRICS: { key: StatKey; label: string; refMax: number }[] = [
  { key: "xg", label: "xG", refMax: 3 },
  { key: "possession", label: "Posiadanie", refMax: 100 },
  { key: "shots", label: "Strzały", refMax: 20 },
  { key: "shotsOnTarget", label: "Celne", refMax: 10 },
  { key: "bigChances", label: "Duże szanse", refMax: 5 },
  { key: "corners", label: "Rożne", refMax: 10 },
];

function RadarTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;

  return (
    <div className="bg-slate-950 border border-slate-700 rounded-xl p-3 shadow-xl text-xs space-y-1.5 min-w-[160px]">
      <p className="font-semibold text-slate-200 border-b border-slate-800 pb-1">
        {row.fullLabel}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="text-blue-400 font-medium">{row.leftName}:</span>
        <span className="font-bold text-slate-100">
          {formatStat(row.leftRaw, row.unit)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-amber-400 font-medium">{row.rightName}:</span>
        <span className="font-bold text-slate-100">
          {formatStat(row.rightRaw, row.unit)}
        </span>
      </div>
    </div>
  );
}

export default function StatsDashboard({
  initialTeams,
  initialComparedTeam = null,
  initialComparedFixture = null,
}: Props) {
  const [teams, setTeams] = useState<TeamData[]>(initialTeams);
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    initialTeams[0]?.id ?? ""
  );
  const [activeCategory, setActiveCategory] = useState<StatCategoryKey>("top");
  const [selectedStat, setSelectedStat] = useState<StatKey>("xg");
  const [venueFilter, setVenueFilter] = useState<"all" | "home" | "away">(
    initialComparedFixture
      ? initialComparedFixture.isHome
        ? "home"
        : "away"
      : "all"
  );
  const [compFilter, setCompFilter] = useState<"all" | CompetitionType>(
    initialComparedFixture?.competitionType ?? "all"
  );
  const [matchLimit, setMatchLimit] = useState<5 | 10 | 15>(10);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [urlMatchId, setUrlMatchId] = useState<string | undefined>(undefined);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id =
      params.get("matchId") ??
      params.get("mid") ??
      params.get("fixtureId") ??
      undefined;
    setUrlMatchId(id);
  }, []);

  const [apiError, setApiError] = useState<string | null>(null);

  const [comparedTeam, setComparedTeam] = useState<TeamData | null>(
    initialComparedTeam
  );
  const [comparedFixture, setComparedFixture] = useState<UpcomingMatch | null>(
    initialComparedFixture
  );
  const [isLoadingCompare, setIsLoadingCompare] = useState(false);

  const activeTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) ?? teams[0],
    [teams, selectedTeamId]
  );

  const resolvedFixtureId = useMemo(() => {
    const raw = comparedFixture as
      | (UpcomingMatch & { eventId?: string; matchId?: string })
      | null;

    if (isValidFlashscoreMatchId(raw?.id)) return raw.id;
    if (isValidFlashscoreMatchId(raw?.eventId)) return raw.eventId;
    if (isValidFlashscoreMatchId(raw?.matchId)) return raw.matchId;

    if (comparedTeam && activeTeam) {
      const fromActive =
        activeTeam.fixtures?.find(
          (f) =>
            (f.opponentId === comparedTeam.id ||
              f.opponent === comparedTeam.name) &&
            (!comparedFixture?.date || f.date === comparedFixture.date)
        ) ??
        activeTeam.fixtures?.find(
          (f) =>
            f.opponentId === comparedTeam.id ||
            f.opponent === comparedTeam.name
        );
      if (isValidFlashscoreMatchId(fromActive?.id)) return fromActive.id;

      const fromCompared =
        comparedTeam.fixtures?.find(
          (f) =>
            (f.opponentId === activeTeam.id ||
              f.opponent === activeTeam.name) &&
            (!comparedFixture?.date || f.date === comparedFixture.date)
        ) ??
        comparedTeam.fixtures?.find(
          (f) =>
            f.opponentId === activeTeam.id || f.opponent === activeTeam.name
        );
      if (isValidFlashscoreMatchId(fromCompared?.id)) return fromCompared.id;
    }

    if (
      (comparedFixture || comparedTeam) &&
      isValidFlashscoreMatchId(urlMatchId)
    ) {
      return urlMatchId;
    }

    return undefined;
  }, [comparedFixture, comparedTeam, activeTeam, urlMatchId]);
useEffect(() => {
    if (activeTeam && comparedTeam) {
      const comp = comparedFixture?.competition
        ? ` (${comparedFixture.competition})`
        : "";
      document.title = `${activeTeam.name} vs ${comparedTeam.name}${comp} — Statystyki`;
    } else if (activeTeam) {
      document.title = `${activeTeam.name} — Statystyki meczowe`;
    } else {
      document.title = "Dashboard — Statystyki meczowe";
    }
  }, [activeTeam, comparedTeam, comparedFixture]);
  const analyzedMatches = useMemo(() => {
    if (!activeTeam) return [];
    const filtered = activeTeam.matches.filter((m) => {
      if (venueFilter === "home" && m.isHome !== true) return false;
      if (venueFilter === "away" && m.isHome !== false) return false;
      if (compFilter !== "all" && m.competitionType !== compFilter) return false;
      return true;
    });
    return filtered.slice(-matchLimit);
  }, [activeTeam, venueFilter, compFilter, matchLimit]);

  const averages = useMemo(
    () => calculateAverages(analyzedMatches),
    [analyzedMatches]
  );

  const activeGoalAverages = useMemo(
    () => calculateGoalAverages(analyzedMatches),
    [analyzedMatches]
  );

  const comparedMatches = useMemo(() => {
    if (!comparedTeam) return [];
    const filtered = comparedTeam.matches.filter((m) => {
      if (venueFilter === "home" && m.isHome !== false) return false;
      if (venueFilter === "away" && m.isHome !== true) return false;
      if (compFilter !== "all" && m.competitionType !== compFilter) return false;
      return true;
    });
    return filtered.slice(-matchLimit);
  }, [comparedTeam, venueFilter, compFilter, matchLimit]);

  const comparedAverages = useMemo(
    () => (comparedTeam ? calculateAverages(comparedMatches) : null),
    [comparedTeam, comparedMatches]
  );

  const comparedGoalAverages = useMemo(
    () => (comparedTeam ? calculateGoalAverages(comparedMatches) : null),
    [comparedTeam, comparedMatches]
  );

  const combinedMatchGoalsAvg = useMemo(() => {
    if (
      activeGoalAverages.total === null ||
      !comparedGoalAverages ||
      comparedGoalAverages.total === null
    ) {
      return null;
    }
    return Number(
      ((activeGoalAverages.total + comparedGoalAverages.total) / 2).toFixed(2)
    );
  }, [activeGoalAverages, comparedGoalAverages]);
const radarData = useMemo(() => {
    if (!activeTeam || !comparedTeam || !comparedAverages) return [];

    return RADAR_METRICS.filter(
      (m) => averages[m.key] !== null || comparedAverages[m.key] !== null
    ).map((m) => {
      const leftRaw = averages[m.key];
      const rightRaw = comparedAverages[m.key];
      const leftVal = typeof leftRaw === "number" ? Math.max(0, leftRaw) : 0;
      const rightVal = typeof rightRaw === "number" ? Math.max(0, rightRaw) : 0;

      // Skala dopasowana do większej z wartości, żeby wykres zawsze był czytelny
      const maxScale = Math.max(m.refMax, leftVal, rightVal);

      return {
        metric: m.label,
        fullLabel: STAT_LABELS[m.key].label,
        unit: STAT_LABELS[m.key].unit ?? "",
        leftName: activeTeam.name,
        rightName: comparedTeam.name,
        leftRaw,
        rightRaw,
        leftNorm: maxScale > 0 ? Math.round((leftVal / maxScale) * 100) : 0,
        rightNorm: maxScale > 0 ? Math.round((rightVal / maxScale) * 100) : 0,
      };
    });
  }, [activeTeam, comparedTeam, averages, comparedAverages]);
  const categoryKeys = STAT_CATEGORIES[activeCategory].keys;

  const handleCategoryChange = (cat: StatCategoryKey) => {
    setActiveCategory(cat);
    const firstAvailable =
      STAT_CATEGORIES[cat].keys.find((k) => averages[k] !== null) ??
      STAT_CATEGORIES[cat].keys[0];
    setSelectedStat(firstAvailable);
  };

  const handleSelectSearchedTeam = async (
    searched: TeamSearchResult & { color?: string }
  ) => {
    setComparedTeam(null);
    setComparedFixture(null);

    if (teams.some((t) => t.id === searched.id)) {
      setSelectedTeamId(searched.id);
      return;
    }

    setIsLoadingStats(true);
    setApiError(null);
    try {
      const res = await fetch(
        `/api/team-stats?teamId=${searched.id}&slug=${encodeURIComponent(
          searched.slug || ""
        )}`
      );
      const data = await res.json();

      if (!res.ok || !data.matches?.length) {
        throw new Error(
          data.error || "Brak statystyk w Flashscore dla tej drużyny."
        );
      }

      const newTeam: TeamData = {
        id: searched.id,
        name: searched.name,
        league: searched.country || "Flashscore",
        color: searched.color || "#10b981",
        matches: data.matches,
        fixtures: data.fixtures || [],
      };

      setTeams((prev) => [...prev, newTeam]);
      setSelectedTeamId(newTeam.id);
    } catch (err: any) {
      setApiError(err.message);
    } finally {
      setIsLoadingStats(false);
    }
  };

  const handleCompareFixture = async (fixture: UpcomingMatch) => {
    if (!fixture.opponentId) {
      setApiError("Brak ID rywala w terminarzu Flashscore.");
      return;
    }

    setComparedFixture(fixture);
    setVenueFilter(fixture.isHome ? "home" : "away");
    setCompFilter(fixture.competitionType ?? "all");
    setApiError(null);

    const existing = teams.find((t) => t.id === fixture.opponentId);
    if (existing) {
      setComparedTeam(existing);
      return;
    }

    setIsLoadingCompare(true);
    try {
      const res = await fetch(
        `/api/team-stats?teamId=${fixture.opponentId}&slug=${encodeURIComponent(
          fixture.opponentSlug || ""
        )}`
      );
      const data = await res.json();

      if (!res.ok || !data.matches?.length) {
        throw new Error(
          data.error || `Brak statystyk w Flashscore dla: ${fixture.opponent}`
        );
      }

      const oppTeam: TeamData = {
        id: fixture.opponentId,
        name: fixture.opponent,
        league: fixture.competition || "Flashscore",
        color: "#f59e0b",
        matches: data.matches,
        fixtures: data.fixtures || [],
      };

      setTeams((prev) => [...prev, oppTeam]);
      setComparedTeam(oppTeam);
    } catch (err: any) {
      setApiError(err.message);
      setComparedTeam(null);
    } finally {
      setIsLoadingCompare(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <div className="mb-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-blue-400 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Wróć do terminarza
              </Link>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2">
              <Activity className="text-blue-500" />
              Statystyki Meczowe — Średnia z {matchLimit} spotkań
            </h1>
            {activeTeam && (
              <p className="text-slate-400 text-sm mt-1">
                {activeTeam.name} • {activeTeam.league}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <TeamSearch
              onSelectTeam={handleSelectSearchedTeam}
              isLoadingStats={isLoadingStats}
            />

            <select
              value={selectedTeamId}
              onChange={(e) => {
                setSelectedTeamId(e.target.value);
                setComparedTeam(null);
                setComparedFixture(null);
              }}
              className="bg-slate-900 border border-slate-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </div>
        </header>

        <LeagueTeamPicker
          selectedTeamId={selectedTeamId}
          isLoadingStats={isLoadingStats}
          onSelectTeam={handleSelectSearchedTeam}
        />

        {activeTeam?.fixtures && activeTeam.fixtures.length > 0 && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-400" />
                Najbliższe mecze — {activeTeam.name}
              </h2>
              <span className="text-xs text-slate-500">
                Kliknij mecz, aby porównać statystyki rywali
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {activeTeam.fixtures.map((f) => {
                const isCompared = comparedFixture?.id === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={isLoadingCompare}
                    onClick={() => handleCompareFixture(f)}
                    className={`text-left rounded-xl p-3.5 flex flex-col justify-between gap-2 border transition disabled:opacity-60 ${
                      isCompared
                        ? "bg-blue-950/60 border-blue-500 ring-1 ring-blue-500"
                        : "bg-slate-950/70 border-slate-800 hover:border-blue-500/60 hover:bg-slate-900"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400 w-full">
                      <span>
                        {f.date} • {f.time}
                      </span>
                      <span
                        className={`font-bold px-1.5 py-0.5 rounded ${
                          f.isHome
                            ? "bg-blue-500/20 text-blue-400"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {f.isHome ? "DOM" : "WYJ"}
                      </span>
                    </div>
                    <p
                      className="font-semibold text-sm truncate w-full"
                      title={f.opponent}
                    >
                      vs {f.opponent}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate w-full">
                      {f.competition || activeTeam.league}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {isLoadingStats && (
          <div className="bg-blue-950/50 border border-blue-800 text-blue-200 px-4 py-3 rounded-xl text-sm">
            Pobieranie statystyk z ostatnich meczów...
          </div>
        )}
        {apiError && (
          <div className="bg-rose-950/50 border border-rose-800 text-rose-200 px-4 py-3 rounded-xl text-sm">
            {apiError}
          </div>
        )}

        {/* Filtry: Dom / Wyjazd, liczba meczów oraz rozgrywki */}
        <div className="sticky top-0 z-20 bg-slate-950/90 backdrop-blur py-3 flex items-center justify-between flex-wrap gap-3 border-b border-slate-800/60">
          <div className="flex flex-wrap items-center gap-3">
            {/* 1. Dom / Wyjazd */}
            <div className="inline-flex bg-slate-900 border border-slate-800 rounded-xl p-1">
              {(
                [
                  { key: "all", label: "Wszystko" },
                  { key: "home", label: "Dom" },
                  { key: "away", label: "Wyjazd" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setVenueFilter(tab.key)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium transition ${
                    venueFilter === tab.key
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 2. Liczba meczów */}
            <div className="inline-flex items-center bg-slate-900 border border-slate-800 rounded-xl p-1">
              <span className="text-xs text-slate-400 px-2.5">Ostatnie:</span>
              {([5, 10, 15] as const).map((limit) => (
                <button
                  key={limit}
                  onClick={() => setMatchLimit(limit)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                    matchLimit === limit
                      ? "bg-emerald-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {limit}
                </button>
              ))}
            </div>

            {/* 3. Rozgrywki */}
            <div className="inline-flex flex-wrap bg-slate-900 border border-slate-800 rounded-xl p-1">
              {(
                [
                  { key: "all", label: "Wszystkie" },
                  { key: "league", label: "Liga" },
                  { key: "domestic_cup", label: "Puchary lokalne" },
                  { key: "international_cup", label: "Puchary międzynar." },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setCompFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                    compFilter === tab.key
                      ? "bg-purple-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <span className="text-xs text-slate-400">
            Wyświetlono średnią z {analyzedMatches.length} ostatnich meczów
          </span>
        </div>

        {/* Zakładki 6 kategorii statystyk */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-4">
          {(Object.keys(STAT_CATEGORIES) as StatCategoryKey[]).map((catKey) => {
            const isActive = activeCategory === catKey;
            return (
              <button
                key={catKey}
                onClick={() => handleCategoryChange(catKey)}
                className={`px-4 py-2 rounded-xl text-sm font-medium border transition ${
                  isActive
                    ? "bg-blue-600/20 border-blue-500 text-white"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                }`}
              >
                {STAT_CATEGORIES[catKey].label}
              </button>
            );
          })}
        </div>

        {isLoadingCompare && (
          <div className="bg-blue-950/50 border border-blue-800 text-blue-200 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Pobieranie statystyk rywala ({comparedFixture?.opponent})...
          </div>
        )}

        {comparedTeam && comparedAverages && (
          <section className="bg-slate-900 border border-blue-500/40 rounded-2xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-lg font-semibold flex items-center gap-2 flex-wrap">
                  <Scale className="w-5 h-5 text-blue-400" />
                  <span>
                    {activeTeam.name}{" "}
                    <span className="text-xs font-normal text-blue-400">
                      (
                      {venueFilter === "home"
                        ? "DOM"
                        : venueFilter === "away"
                        ? "WYJ"
                        : "WSZYSTKO"}
                      )
                    </span>
                  </span>
                  <span className="text-slate-500">vs</span>
                  <span>
                    {comparedTeam.name}{" "}
                    <span className="text-xs font-normal text-amber-400">
                      (
                      {venueFilter === "home"
                        ? "WYJ"
                        : venueFilter === "away"
                        ? "DOM"
                        : "WSZYSTKO"}
                      )
                    </span>
                  </span>
                </h2>
                <p className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-2">
                  <span>Kategoria: {STAT_CATEGORIES[activeCategory].label}</span>
                  <span>•</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium">
                    Zakres: ostatnie {matchLimit} ({analyzedMatches.length} vs{" "}
                    {comparedMatches.length})
                  </span>
                  {comparedFixture && (
                    <>
                      <span>•</span>
                      <span>
                        Mecz: {comparedFixture.date} {comparedFixture.time}
                      </span>
                    </>
                    
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setComparedTeam(null);
                  setComparedFixture(null);
                }}
                className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg transition"
              >
                <X className="w-3.5 h-3.5" />
                Zamknij porównanie
              </button>
            </div>

            {/* Średnia liczba goli (zależna od wybranej liczby spotkań i filtrów) */}
            {comparedGoalAverages && (
              <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Średnia goli / mecz (ostatnie {matchLimit})
                  </span>
                  {combinedMatchGoalsAvg !== null && (
                    <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Śr. dla pary: {combinedMatchGoalsAvg} gola/mecz
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {(
                    [
                      {
                        label: "Gole strzelone",
                        left: activeGoalAverages.scored,
                        right: comparedGoalAverages.scored,
                        lowerIsBetter: false,
                      },
                      {
                        label: "Gole stracone",
                        left: activeGoalAverages.conceded,
                        right: comparedGoalAverages.conceded,
                        lowerIsBetter: true,
                      },
                      {
                        label: "Łącznie w meczach",
                        left: activeGoalAverages.total,
                        right: comparedGoalAverages.total,
                        lowerIsBetter: false,
                      },
                    ] as const
                  ).map((row) => {
                    const leftNum =
                      typeof row.left === "number" ? Math.max(0, row.left) : 0;
                    const rightNum =
                      typeof row.right === "number"
                        ? Math.max(0, row.right)
                        : 0;
                    const sum = leftNum + rightNum;
                    const leftPct = sum > 0 ? (leftNum / sum) * 100 : 50;
                    const rightPct = sum > 0 ? (rightNum / sum) * 100 : 50;

                    const leftBetter =
                      typeof row.left === "number" &&
                      typeof row.right === "number" &&
                      (row.lowerIsBetter
                        ? row.left < row.right
                        : row.left > row.right);
                    const rightBetter =
                      typeof row.left === "number" &&
                      typeof row.right === "number" &&
                      (row.lowerIsBetter
                        ? row.right < row.left
                        : row.right > row.left);

                    return (
                      <div
                        key={row.label}
                        className="bg-slate-900/70 border border-slate-800/80 rounded-lg p-3 space-y-2"
                      >
                        <div className="grid grid-cols-3 items-center text-sm">
                          <span
                            className={`font-bold ${
                              leftBetter ? "text-emerald-400" : "text-slate-200"
                            }`}
                          >
                            {formatStat(row.left)}
                          </span>
                          <span className="text-center text-[11px] text-slate-400">
                            {row.label}
                          </span>
                          <span
                            className={`text-right font-bold ${
                              rightBetter ? "text-amber-400" : "text-slate-200"
                            }`}
                          >
                            {formatStat(row.right)}
                          </span>
                        </div>
                        <div className="flex h-1.5 rounded-full overflow-hidden bg-slate-800 gap-0.5">
                          <div
                            className="bg-blue-500 transition-all duration-300"
                            style={{ width: `${leftPct}%` }}
                          />
                          <div
                            className="bg-amber-500 transition-all duration-300"
                            style={{ width: `${rightPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-center">
              {/* Lewa kolumna: stare paski porównania */}
              <div className="lg:col-span-3 space-y-4">
                {categoryKeys.map((key) => {
                  const left = averages[key];
                  const right = comparedAverages[key];
                  const unit = STAT_LABELS[key].unit ?? "";

                  const leftNum =
                    typeof left === "number" ? Math.max(0, left) : 0;
                  const rightNum =
                    typeof right === "number" ? Math.max(0, right) : 0;
                  const total = leftNum + rightNum;
                  const leftPct = total > 0 ? (leftNum / total) * 100 : 50;
                  const rightPct = total > 0 ? (rightNum / total) * 100 : 50;

                  const leftWins =
                    typeof left === "number" &&
                    typeof right === "number" &&
                    left > right;
                  const rightWins =
                    typeof left === "number" &&
                    typeof right === "number" &&
                    right > left;

                  return (
                    <div key={key} className="space-y-1.5">
                      <div className="grid grid-cols-3 items-center text-sm">
                        <span
                          className={`font-bold ${
                            leftWins ? "text-emerald-400" : "text-slate-200"
                          }`}
                        >
                          {formatStat(left, unit)}
                        </span>
                        <span className="text-center text-xs text-slate-400">
                          {STAT_LABELS[key].label}
                        </span>
                        <span
                          className={`text-right font-bold ${
                            rightWins ? "text-amber-400" : "text-slate-200"
                          }`}
                        >
                          {formatStat(right, unit)}
                        </span>
                      </div>

                      <div className="flex h-2 rounded-full overflow-hidden bg-slate-800 gap-0.5">
                        <div
                          className="bg-blue-500 transition-all duration-300"
                          style={{ width: `${leftPct}%` }}
                        />
                        <div
                          className="bg-amber-500 transition-all duration-300"
                          style={{ width: `${rightPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Prawa kolumna: wykres radarowy */}
              {radarData.length >= 3 && (
                <div className="lg:col-span-2 bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider text-center mb-2">
                    Profil obu drużyn
                  </p>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart data={radarData} outerRadius="72%">
                        <PolarGrid stroke="#334155" />
                        <PolarAngleAxis
                          dataKey="metric"
                          tick={{ fill: "#94a3b8", fontSize: 11 }}
                        />
                        <PolarRadiusAxis
                          domain={[0, 100]}
                          tick={false}
                          axisLine={false}
                        />
                        <Radar
                          name={activeTeam.name}
                          dataKey="leftNorm"
                          stroke="#3b82f6"
                          fill="#3b82f6"
                          fillOpacity={0.3}
                          strokeWidth={2}
                        />
                        <Radar
                          name={comparedTeam.name}
                          dataKey="rightNorm"
                          stroke="#f59e0b"
                          fill="#f59e0b"
                          fillOpacity={0.25}
                          strokeWidth={2}
                        />
                        <Tooltip content={<RadarTooltip />} />
                        <Legend
                          wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }}
                        />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
            {/* ⬆️ KONIEC ZMIANY (zaraz pod tym jest </section> i )}) ⬆️ */}
          </section>
        )}

        {analyzedMatches.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-slate-400">
            Brak pobranych meczów dla wybranego filtra lub drużyny.
          </div>
        ) : (
          <>
            {/* Karty wybranej kategorii */}
            <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {categoryKeys.map((key) => {
                const isSelected = selectedStat === key;
                const avgVal = averages[key];
                const isMissing = avgVal === null;

                return (
                  <button
                    key={key}
                    onClick={() => setSelectedStat(key)}
                    className={`text-left p-4 rounded-xl border transition ${
                      isSelected
                        ? "bg-blue-950/50 border-blue-500 ring-1 ring-blue-500"
                        : "bg-slate-900 border-slate-800 hover:border-slate-700"
                    } ${isMissing ? "opacity-60" : ""}`}
                  >
                    <p className="text-xs text-slate-400 uppercase tracking-wider leading-snug">
                      {STAT_LABELS[key].label}
                    </p>
                    <p className="text-2xl font-bold mt-2">
                      {formatStat(avgVal, STAT_LABELS[key].unit)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {isMissing
                        ? "Brak danych"
                        : `śr. / mecz (ost. ${analyzedMatches.length})`}
                    </p>
                  </button>
                );
              })}
            </section>

            {/* Wykres trendu z kolorami i dopiskami W/R/P */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
                <div>
                  <h2 className="text-lg font-semibold flex items-center gap-2">
                    <TrendingUp className="w-5 h-5 text-blue-400" />
                    Trend: {STAT_LABELS[selectedStat].label}
                  </h2>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-1">
                    <span>
                      Średnia:{" "}
                      {formatStat(
                        averages[selectedStat],
                        STAT_LABELS[selectedStat].unit
                      )}
                    </span>
                    <span className="text-slate-700">•</span>
                    <span className="flex items-center gap-1 text-emerald-400">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" /> W
                      – Wygrana
                    </span>
                    <span className="flex items-center gap-1 text-amber-400">
                      <span className="w-2 h-2 rounded-full bg-amber-500" /> R –
                      Remis
                    </span>
                    <span className="flex items-center gap-1 text-rose-400">
                      <span className="w-2 h-2 rounded-full bg-rose-500" /> P –
                      Porażka
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {analyzedMatches.map((m) => (
                    <span
                      key={m.id}
                      title={`${RESULT_META[m.result].label} vs ${m.opponent} (${m.score})`}
                      className={`w-6 h-6 rounded text-xs font-bold flex items-center justify-center ${
                        m.result === "W"
                          ? "bg-emerald-500/20 text-emerald-400"
                          : m.result === "D"
                          ? "bg-amber-500/20 text-amber-400"
                          : "bg-rose-500/20 text-rose-400"
                      }`}
                    >
                      {RESULT_META[m.result].short}
                    </span>
                  ))}
                </div>
              </div>

              {averages[selectedStat] === null ? (
                <div className="h-48 flex items-center justify-center text-sm text-slate-400">
                  Brak danych dla tej statystyki w wybranych meczach.
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={analyzedMatches}
                      margin={{ top: 24, right: 12, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient
                          id="resultStrokeGradient"
                          x1="0"
                          y1="0"
                          x2="1"
                          y2="0"
                        >
                          {analyzedMatches.map((m, idx) => {
                            const offset =
                              analyzedMatches.length > 1
                                ? `${(idx / (analyzedMatches.length - 1)) * 100}%`
                                : "0%";
                            return (
                              <stop
                                key={`stroke-${m.id}`}
                                offset={offset}
                                stopColor={RESULT_META[m.result].color}
                              />
                            );
                          })}
                        </linearGradient>

                        <linearGradient
                          id="resultFillGradient"
                          x1="0"
                          y1="0"
                          x2="1"
                          y2="0"
                        >
                          {analyzedMatches.map((m, idx) => {
                            const offset =
                              analyzedMatches.length > 1
                                ? `${(idx / (analyzedMatches.length - 1)) * 100}%`
                                : "0%";
                            return (
                              <stop
                                key={`fill-${m.id}`}
                                offset={offset}
                                stopColor={RESULT_META[m.result].color}
                                stopOpacity={0.25}
                              />
                            );
                          })}
                        </linearGradient>
                      </defs>

                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="opponent" stroke="#94a3b8" fontSize={12} />
                      <YAxis stroke="#94a3b8" fontSize={12} />
                      <Tooltip
                        content={<TrendTooltip selectedStat={selectedStat} />}
                      />
                      <ReferenceLine
                        y={averages[selectedStat] ?? 0}
                        stroke="#94a3b8"
                        strokeDasharray="4 4"
                      />
                      <Area
                        type="monotone"
                        dataKey={selectedStat}
                        stroke="url(#resultStrokeGradient)"
                        strokeWidth={2.5}
                        fill="url(#resultFillGradient)"
                        dot={<ResultDot />}
                        activeDot={{ r: 6, stroke: "#fff", strokeWidth: 2 }}
                        connectNulls
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Tabela meczów dopasowana do aktywnej kategorii */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-5 border-b border-slate-800 flex items-center justify-between">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Shield className="w-5 h-5 text-emerald-400" />
                  {STAT_CATEGORIES[activeCategory].label} — ostatnie{" "}
                  {analyzedMatches.length} meczów
                </h2>
                <span className="text-xs text-slate-400 flex items-center gap-1">
                  <Target className="w-4 h-4" /> Kliknij kartę powyżej, aby
                  zmienić wykres
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-950/60 text-slate-400 text-xs uppercase">
                    <tr>
                      <th className="px-4 py-3">Data</th>
                      <th className="px-4 py-3">Rywal</th>
                      <th className="px-4 py-3">Wynik</th>
                      {categoryKeys.map((key) => (
                        <th
                          key={key}
                          className="px-4 py-3 text-right whitespace-nowrap"
                        >
                          {STAT_LABELS[key].label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {[...analyzedMatches].reverse().map((m) => (
                      <tr
                        key={m.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                          {m.date}
                        </td>
                        <td className="px-4 py-3 font-medium flex items-center gap-2 whitespace-nowrap">
                          {m.isHome !== undefined && (
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                m.isHome
                                  ? "bg-blue-500/20 text-blue-400"
                                  : "bg-slate-700 text-slate-300"
                              }`}
                            >
                              {m.isHome ? "DOM" : "WYJ"}
                            </span>
                          )}
                          {m.opponent}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {m.score}
                        </td>
                        {categoryKeys.map((key) => (
                          <td
                            key={key}
                            className={`px-4 py-3 text-right whitespace-nowrap ${
                              key === selectedStat
                                ? "font-semibold text-blue-400"
                                : ""
                            }`}
                          >
                            {formatStat(m[key], STAT_LABELS[key].unit)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {activeTeam && (
              <LineupsAndPlayers
                teamName={activeTeam.name}
                opponentName={comparedTeam?.name}
                matchDate={comparedFixture?.date}
                fixtureId={resolvedFixtureId}
                venueFilter={venueFilter}
                onVenueFilterChange={setVenueFilter}
                matches={activeTeam.matches}
                opponentMatches={comparedTeam?.matches}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}